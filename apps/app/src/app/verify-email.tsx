import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { api } from '@/lib/api';
import { homePathForRole, useSession } from '@/lib/session';
import { useAction } from '@/lib/useApi';
import { Button, Card, Feedback, Field, Loading, T, colors } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

/** Homeowners confirm their email with the 6-digit code sent through the admin's email gateway. */
export default function VerifyEmailScreen() {
  const { user, booting, refresh, signOut } = useSession();
  const [code, setCode] = useState('');
  const action = useAction();

  if (booting) return <Loading />;
  if (!user) return <Redirect href="/login" />;
  if (!user.emailVerificationRequired) return <Redirect href={homePathForRole(user.role)} />;

  const resend = () =>
    action.run(async () => {
      const res = await api.post<{ sentTo: string; alreadyVerified: boolean }>('/auth/verify-email/send', {});
      if (res.alreadyVerified) {
        await refresh();
        return 'Your email is already verified.';
      }
      return `A new code was sent to ${res.sentTo}.`;
    });

  const confirm = () =>
    action.run(async () => {
      await api.post('/auth/verify-email/confirm', { code });
      await refresh();
      router.replace(homePathForRole(user.role));
      return 'Email verified. Welcome to BashaBari!';
    });

  return (
    <AuthLayout
      icon="mail-unread"
      title="Check your email"
      subtitle={`One last step. We sent a 6-digit code to ${user.email}. Enter it below to finish setting up your account.`}
    >
      <Feedback notice={action.notice} error={action.error} />
      <Card>
        <Field
          label="Verification code"
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          placeholder="123456"
          autoComplete="one-time-code"
          maxLength={6}
          onSubmitEditing={() => code.length === 6 && confirm()}
          hint="Did not get it? Look in Spam or Promotions, or send a new code."
        />
        <Button label="Verify email" icon="checkmark-circle-outline" loading={action.busy} disabled={code.length !== 6} onPress={confirm} />
        <Button label="Send a new code" variant="secondary" icon="refresh-outline" disabled={action.busy} onPress={resend} />
      </Card>
      <View style={{ alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            await signOut();
            router.replace('/');
          }}
        >
          <Text style={{ color: colors.brandDark, fontWeight: '700', padding: 8 }}>Use a different account</Text>
        </Pressable>
        <T variant="small">The code expires 15 minutes after it is sent.</T>
      </View>
    </AuthLayout>
  );
}
