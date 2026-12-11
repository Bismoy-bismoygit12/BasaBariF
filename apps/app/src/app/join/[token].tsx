import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, ApiError, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { useSession, type SessionUser } from '@/lib/session';
import { useApi } from '@/lib/useApi';
import { Banner, Button, Card, Chips, EmptyState, Field, KeyValue, Loading, T, colors } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

interface JoinInvite {
  id: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  inviteeName: string;
  emailMasked: string;
  accountExists: boolean;
  blockedAccount: boolean;
  joinsExistingTenancy: boolean;
  monthlyRentPaisa: number;
  fixedServicePaisa: number;
  securityDepositPaisa: number;
  moveInDate: string;
  dueDay: number;
  expiresAt: string;
}

/** Opened from the invite email: set a password (new tenant) or sign in (existing tenant) to join the home. */
export default function JoinWithEmailLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { user, signIn } = useSession();
  const invite = useApi(async () => {
    const res = await api.get<{ invitation: JoinInvite }>(`/auth/join/${encodeURIComponent(String(token || ''))}`);
    setFullName((prev) => prev || res.invitation.inviteeName);
    return res.invitation;
  }, [token]);

  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [language, setLanguage] = useState<'EN' | 'BN'>('EN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forceExisting, setForceExisting] = useState(false);

  if (invite.loading) return <Loading />;
  const inv = invite.data;

  if (!inv) {
    return (
      <AuthLayout icon="link" title="This link can't be used" subtitle="Invitation links work once and expire after 48 hours.">
        <Card>
          <EmptyState icon="alert-circle-outline" title="Invite not available" text={invite.error || 'This invite link is not valid.'} />
          <Button label="Go to sign in" variant="secondary" onPress={() => router.replace('/login?role=TENANT')} />
        </Card>
      </AuthLayout>
    );
  }

  const existing = inv.accountExists || forceExisting;
  const passwordOk = existing ? password.length > 0 : password.length >= 8 && password === confirm && fullName.trim().length >= 2;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const body = existing ? { mode: 'EXISTING', password } : { mode: 'NEW', fullName: fullName.trim(), password, language };
      const res = await api.post<{ user: SessionUser; token?: string; joinedExistingTenancy: boolean }>(
        `/auth/join/${encodeURIComponent(String(token))}/accept`,
        body,
      );
      await signIn(res.user, res.token);
      router.replace('/tenant');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_EXISTS') {
        setForceExisting(true);
        setPassword('');
      }
      setError(errorMessage(err, 'Could not join this home.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      icon="home"
      wide
      title={inv.joinsExistingTenancy ? `Join ${inv.propertyName}` : `Welcome to ${inv.propertyName}`}
      subtitle={`Invited by ${inv.homeownerName} · Unit ${inv.unitCode} · HomeID ${inv.homeId}`}
    >

      {user ? (
        <Banner
          tone="warning"
          title={`You are signed in as ${user.fullName}`}
          text={`This invite is for ${inv.emailMasked}. Continuing signs you in to that account instead.`}
        />
      ) : null}

      <Card title="Your home">
        <KeyValue label="Monthly rent" value={formatMoney(inv.monthlyRentPaisa)} />
        <KeyValue label="Service charge" value={formatMoney(inv.fixedServicePaisa)} />
        <KeyValue label="Rent due every month on day" value={String(inv.dueDay)} />
        {!inv.joinsExistingTenancy && inv.securityDepositPaisa > 0 ? (
          <KeyValue label="Security deposit" value={formatMoney(inv.securityDepositPaisa)} />
        ) : null}
        <KeyValue label="Move-in" value={formatDate(inv.moveInDate)} />
        {inv.joinsExistingTenancy ? (
          <T variant="small">You are joining as a roommate. You will see the same rent and invoices as the others in this home.</T>
        ) : null}
      </Card>

      {inv.blockedAccount ? (
        <Banner tone="error" text="This email belongs to a homeowner or administrator account, so it cannot join as a tenant. Ask your homeowner to invite a different email." />
      ) : (
        <Card
          title={existing ? 'Sign in to add this home' : 'Create your password'}
          subtitle={
            existing
              ? `You already have a BashaBari account (${inv.emailMasked}). Enter its password to add this home. Your password stays the same.`
              : `Your email ${inv.emailMasked} is confirmed by this link. Choose a password to finish.`
          }
        >
          <Banner tone="error" text={error} />
          {!existing ? <Field label="Your full name" value={fullName} onChangeText={setFullName} autoComplete="name" /> : null}
          <Field
            label={existing ? 'Your current password' : 'New password'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete={existing ? 'current-password' : 'new-password'}
            hint={existing ? undefined : 'At least 8 characters.'}
            onSubmitEditing={() => existing && passwordOk && submit()}
          />
          {!existing ? (
            <Field
              label="Type the password again"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry={!showPassword}
              autoComplete="new-password"
              error={confirm && confirm !== password ? 'The two passwords are different.' : null}
            />
          ) : null}
          <Pressable accessibilityRole="button" onPress={() => setShowPassword((v) => !v)}>
            <Text style={{ color: colors.brandDark, fontWeight: '700', paddingVertical: 4 }}>{showPassword ? 'Hide password' : 'Show password'}</Text>
          </Pressable>
          {!existing ? (
            <Chips
              label="Language"
              options={[
                { value: 'EN', label: 'English' },
                { value: 'BN', label: 'বাংলা' },
              ]}
              value={language}
              onChange={setLanguage}
            />
          ) : null}
          <Button
            label={existing ? 'Sign in and add home' : 'Create account and join'}
            icon={existing ? 'log-in-outline' : 'checkmark-circle-outline'}
            loading={busy}
            disabled={!passwordOk}
            onPress={submit}
          />
          {existing ? (
            <Pressable accessibilityRole="button" onPress={() => router.push('/login?mode=recovery')}>
              <Text style={{ color: colors.brandDark, fontWeight: '700', paddingVertical: 4 }}>Forgot your password?</Text>
            </Pressable>
          ) : null}
        </Card>
      )}

      <View style={{ alignItems: 'center' }}>
        <T variant="small">This link works once and expires on {formatDate(inv.expiresAt)}.</T>
      </View>
    </AuthLayout>
  );
}
