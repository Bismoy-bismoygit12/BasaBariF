import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, ApiError, errorMessage, getApiBaseUrl, isWeb, setApiBaseUrl } from '@/lib/api';
import { homePathForRole, useSession, type SessionUser } from '@/lib/session';
import { Banner, Button, Card, Chips, Field, T, Tabs, colors } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

type LoginRole = 'HOMEOWNER' | 'TENANT';
type Mode = 'LOGIN' | 'REGISTER' | 'RECOVERY';

interface AuthResponse {
  user: SessionUser;
  token?: string;
}

export default function LoginScreen() {
  const params = useLocalSearchParams<{ role?: string; mode?: string; reset?: string }>();
  const { signIn } = useSession();

  const [role, setRole] = useState<LoginRole>(params.role === 'TENANT' ? 'TENANT' : 'HOMEOWNER');
  const [mode, setMode] = useState<Mode>(
    params.reset || params.mode === 'recovery' ? 'RECOVERY' : params.mode === 'register' ? 'REGISTER' : 'LOGIN',
  );

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [recoveryId, setRecoveryId] = useState('');
  const [resetToken, setResetToken] = useState(params.reset || '');
  const [newPassword, setNewPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    params.reset ? 'Choose a new password to finish resetting your account.' : null,
  );
  const [mismatchRole, setMismatchRole] = useState<LoginRole | null>(null);
  const [isAdminAccount, setIsAdminAccount] = useState(false);

  const [serverUrl, setServerUrl] = useState('');
  const [showServer, setShowServer] = useState(false);

  useEffect(() => {
    if (!isWeb) getApiBaseUrl().then(setServerUrl);
  }, []);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
    setMismatchRole(null);
  }

  async function finishAuth(res: AuthResponse) {
    await signIn(res.user, res.token);
    router.replace(homePathForRole(res.user.role));
  }

  async function handleLogin(roleToUse: LoginRole = role) {
    setBusy(true);
    setError(null);
    setMismatchRole(null);
    setIsAdminAccount(false);
    try {
      const res = await api.post<AuthResponse>('/auth/login', {
        identifier: identifier.trim(),
        password,
        selectedRole: roleToUse,
      });
      await finishAuth(res);
    } catch (err) {
      // An administrator signing in here (with an email) goes straight to the admin panel. The server only
      // says ADMIN_LOGIN_SEPARATE after the password matched; the admin endpoint then checks it again.
      if (err instanceof ApiError && err.code === 'ADMIN_LOGIN_SEPARATE' && identifier.includes('@')) {
        try {
          const admin = await api.post<{ user: SessionUser; token?: string }>('/auth/admin/login', { email: identifier.trim(), password });
          await signIn(admin.user, admin.token);
          router.replace('/admin');
          return;
        } catch (adminErr) {
          setError(errorMessage(adminErr, 'Administrator sign in failed.'));
          setIsAdminAccount(true);
          return;
        }
      }
      setError(errorMessage(err, 'Sign in failed.'));
      if (err instanceof ApiError && err.code === 'ADMIN_LOGIN_SEPARATE') setIsAdminAccount(true);
      if (err instanceof ApiError && err.code === 'ROLE_MISMATCH') {
        const actual = (err.details as { actualRole?: LoginRole } | undefined)?.actualRole;
        setMismatchRole(actual || (roleToUse === 'HOMEOWNER' ? 'TENANT' : 'HOMEOWNER'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<AuthResponse>('/auth/register/homeowner', {
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password: regPassword,
        language: 'EN',
      });
      await signIn(res.user, res.token);
      router.replace(res.user.emailVerificationRequired ? '/verify-email' : '/homeowner/properties');
    } catch (err) {
      setError(errorMessage(err, 'Registration failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRecoveryRequest() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ sent: boolean; devResetToken?: string }>('/auth/recovery/request', {
        identifier: recoveryId.trim(),
      });
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setNotice(`Development mode: reset code filled in below (${res.devResetToken.slice(0, 8)}…).`);
      } else {
        setNotice('If an account matches that email or phone, a reset link has been sent to it.');
      }
    } catch (err) {
      setError(errorMessage(err, 'Recovery request failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/recovery/reset', { token: resetToken.trim(), newPassword });
      setMode('LOGIN');
      setPassword('');
      setNotice('Password updated. You can sign in now.');
    } catch (err) {
      setError(errorMessage(err, 'Password reset failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveServer() {
    await setApiBaseUrl(serverUrl);
    setServerUrl(await getApiBaseUrl());
    setNotice('Server address saved.');
    setShowServer(false);
  }

  return (
    <AuthLayout
      title={mode === 'REGISTER' ? 'Create your homeowner account' : mode === 'RECOVERY' ? 'Reset your password' : 'Welcome back'}
      subtitle={
        mode === 'REGISTER'
          ? 'Add your properties, invite tenants and start collecting rent in minutes.'
          : mode === 'RECOVERY'
            ? 'Use the email or Bangladesh phone number on your account.'
            : 'Sign in to manage rent, invoices and payments.'
      }
      icon={mode === 'RECOVERY' ? 'key' : mode === 'REGISTER' ? 'building' : undefined}
    >
      <Banner tone="error" text={error}>
        {isAdminAccount ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/admin-login')}>
            <Text style={{ color: colors.brandDark, fontWeight: '700', marginTop: 6, textDecorationLine: 'underline' }}>Go to administrator sign in</Text>
          </Pressable>
        ) : null}
        {mismatchRole ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setRole(mismatchRole);
              handleLogin(mismatchRole);
            }}
          >
            <Text style={{ color: colors.brand, fontWeight: '700', marginTop: 6 }}>
              Sign in as {mismatchRole === 'HOMEOWNER' ? 'Homeowner' : 'Tenant'} instead
            </Text>
          </Pressable>
        ) : null}
      </Banner>
      <Banner tone="success" text={notice} />

      {mode === 'LOGIN' && (
        <Card>
          <Tabs
            tabs={[
              { value: 'HOMEOWNER', label: 'Homeowner', icon: 'building' },
              { value: 'TENANT', label: 'Tenant', icon: 'user' },
            ]}
            value={role}
            onChange={(r) => {
              setRole(r);
              setError(null);
              setMismatchRole(null);
            }}
          />
          <Field
            label="Email or phone"
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            autoComplete="username"
            keyboardType="email-address"
            placeholder="01711223344 or you@example.com"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="current-password"
            placeholder="Your password"
            onSubmitEditing={() => handleLogin()}
          />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: showPassword }}
            onPress={() => setShowPassword((v) => !v)}
            style={{ alignSelf: 'flex-start', paddingVertical: 2 }}
          >
            <Text style={{ color: colors.brand, fontSize: 13, fontWeight: '600' }}>{showPassword ? 'Hide password' : 'Show password'}</Text>
          </Pressable>
          <Button
            label={role === 'HOMEOWNER' ? 'Sign in as Homeowner' : 'Sign in as Tenant'}
            loading={busy}
            disabled={!identifier.trim() || password.length < 6}
            onPress={() => handleLogin()}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <Button label="Forgot password?" variant="ghost" small onPress={() => switchMode('RECOVERY')} />
            <Button label="New homeowner? Register" variant="ghost" small onPress={() => switchMode('REGISTER')} />
          </View>
          <T variant="small">Tenants join through the invitation link their homeowner sends.</T>
        </Card>
      )}

      {mode === 'REGISTER' && (
        <Card title="Homeowner registration">
          <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" />
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Field
            label="Bangladesh mobile number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="01712345678"
            autoComplete="tel"
          />
          <Field
            label="Password"
            value={regPassword}
            onChangeText={setRegPassword}
            secureTextEntry
            autoComplete="new-password"
            hint="At least 8 characters."
          />
          <Button
            label="Create account"
            loading={busy}
            disabled={!fullName.trim() || !email.trim() || !phone.trim() || regPassword.length < 8}
            onPress={handleRegister}
          />
          <Button label="I already have an account" variant="ghost" small onPress={() => switchMode('LOGIN')} />
        </Card>
      )}

      {mode === 'RECOVERY' && (
        <>
          <Card title="1. Request a reset link">
            <Field
              label="Email or phone"
              value={recoveryId}
              onChangeText={setRecoveryId}
              autoCapitalize="none"
              placeholder="01711223344 or you@example.com"
            />
            <Button
              label="Send reset link"
              variant="secondary"
              loading={busy}
              disabled={recoveryId.trim().length < 3}
              onPress={handleRecoveryRequest}
            />
          </Card>
          <Card title="2. Choose a new password">
            <Field
              label="Reset code"
              value={resetToken}
              onChangeText={setResetToken}
              autoCapitalize="none"
              hint="Filled in automatically when you open the link from your SMS or email."
            />
            <Field
              label="New password"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              autoComplete="new-password"
              hint="At least 8 characters."
            />
            <Button
              label="Update password"
              loading={busy}
              disabled={resetToken.trim().length < 16 || newPassword.length < 8}
              onPress={handleReset}
            />
          </Card>
          <Button label="Back to sign in" variant="ghost" small onPress={() => switchMode('LOGIN')} />
        </>
      )}

      {!isWeb && (
        <View style={{ gap: 8 }}>
          <Button
            label={showServer ? 'Hide server address' : 'Server address'}
            variant="ghost"
            small
            icon="server-outline"
            onPress={() => setShowServer((v) => !v)}
          />
          {showServer && (
            <Card>
              <Field
                label="BashaBari server address"
                value={serverUrl}
                onChangeText={setServerUrl}
                autoCapitalize="none"
                keyboardType="url"
                hint="Android emulator: http://10.0.2.2:4000 · Phone on Wi-Fi: http://<computer LAN IP>:4000"
              />
              <Button label="Save" variant="secondary" onPress={saveServer} />
            </Card>
          )}
        </View>
      )}
    </AuthLayout>
  );
}
