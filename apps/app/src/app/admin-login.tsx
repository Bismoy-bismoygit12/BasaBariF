import React, { useEffect, useState } from 'react';
import { Redirect, router } from 'expo-router';
import { api, errorMessage } from '@/lib/api';
import { useSession, type SessionUser } from '@/lib/session';
import { Banner, Button, Card, Field } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

export default function AdminLogin() {
  const { signIn, user } = useSession();
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [fullName, setFullName] = useState('Platform Administrator');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ needsFirstRunBootstrap: boolean }>('/auth/admin/bootstrap-status')
      .then((res) => setNeedsBootstrap(res.needsFirstRunBootstrap))
      .catch(() => undefined);
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = needsBootstrap
        ? await api.post<{ user: SessionUser; token?: string }>('/auth/admin/bootstrap', { fullName, email: email.trim(), password })
        : await api.post<{ user: SessionUser; token?: string }>('/auth/admin/login', { email: email.trim(), password });
      await signIn(res.user, res.token);
      router.replace('/admin');
    } catch (err) {
      setError(errorMessage(err, 'Administrator sign in failed.'));
    } finally {
      setBusy(false);
    }
  }

  if (user?.role === 'ADMIN') return <Redirect href="/admin" />;
  const roleLabel = user?.role === 'HOMEOWNER' ? 'homeowner' : 'tenant';

  return (
    <AuthLayout
      icon="shield"
      title={needsBootstrap ? 'Create the first administrator' : 'Administrator sign in'}
      subtitle={
        needsBootstrap
          ? 'No administrator exists yet. The account you create here manages users, website content and background jobs.'
          : 'For BashaBari platform staff only. Every admin action is written to the audit log.'
      }
    >
      {user ? (
        <Banner
          tone="info"
          title={`You are signed in as ${user.fullName} (${roleLabel})`}
          text="Sign in below with your administrator email to switch to the admin panel."
        />
      ) : null}
      <Banner tone="error" text={error} />
      <Card>
        {needsBootstrap ? <Field label="Full name" value={fullName} onChangeText={setFullName} /> : null}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
          hint={needsBootstrap ? 'At least 10 characters.' : undefined}
          onSubmitEditing={submit}
        />
        <Button
          label={needsBootstrap ? 'Create administrator' : 'Sign in'}
          loading={busy}
          disabled={!email.trim() || password.length < 8}
          onPress={submit}
        />
      </Card>
      <Button label="Back to homeowner & tenant sign in" variant="ghost" small icon="arrow-back" onPress={() => router.replace('/login')} style={{ alignSelf: 'center' }} />
    </AuthLayout>
  );
}
