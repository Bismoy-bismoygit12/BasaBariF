import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { useSession, type SessionUser } from '@/lib/session';
import { useApi } from '@/lib/useApi';
import { Banner, Button, Card, Chips, Field, KeyValue, Loading, T } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

interface InviteDetail {
  id: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  inviteeName: string;
  inviteePhoneMasked: string;
  monthlyRentPaisa: number;
  fixedServicePaisa: number;
  securityDepositPaisa: number;
  advanceRentPaisa: number;
  openingArrearsPaisa: number;
  moveInDate: string;
  expiresAt: string;
  existingAccount?: boolean;
}

export default function AcceptInvite() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { signIn } = useSession();
  const invite = useApi(async () => {
    const res = await api.get<{ invitation: InviteDetail }>(`/auth/invite/${encodeURIComponent(token)}`);
    setFullName((prev) => prev || res.invitation.inviteeName);
    return res.invitation;
  }, [token]);

  const [otpCode, setOtpCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState<'EN' | 'BN'>('EN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ user: SessionUser; token?: string }>(`/auth/invite/${encodeURIComponent(token)}/accept`, {
        otpCode: otpCode.trim(),
        fullName: fullName.trim(),
        email: email.trim() || undefined,
        password,
        language,
      });
      await signIn(res.user, res.token);
      router.replace('/tenant');
    } catch (err) {
      setError(errorMessage(err, 'Verification failed.'));
    } finally {
      setBusy(false);
    }
  }

  if (invite.loading) return <Loading label="Opening invitation…" />;

  const inv = invite.data;
  return (
    <AuthLayout icon="home" wide title="Join your new home" subtitle="Check the details from your homeowner, then verify with the code sent to your phone.">
      <Banner tone="error" text={invite.error || error} />
      {inv ? (
        <>
          <Card title={`${inv.propertyName} · Unit ${inv.unitCode}`} subtitle={`HomeID ${inv.homeId} · Homeowner ${inv.homeownerName}`}>
            <KeyValue label="Monthly rent" value={formatMoney(inv.monthlyRentPaisa)} strong />
            <KeyValue label="Fixed service charge" value={formatMoney(inv.fixedServicePaisa)} />
            <KeyValue label="Security deposit" value={formatMoney(inv.securityDepositPaisa)} />
            {inv.advanceRentPaisa > 0 ? <KeyValue label="Advance rent" value={formatMoney(inv.advanceRentPaisa)} /> : null}
            {inv.openingArrearsPaisa > 0 ? <KeyValue label="Opening arrears" value={formatMoney(inv.openingArrearsPaisa)} /> : null}
            <KeyValue label="Move-in date" value={formatDate(inv.moveInDate)} />
            <KeyValue label="Invitation expires" value={formatDate(inv.expiresAt)} />
          </Card>
          <Card title="Verify and set up your account">
            <T variant="muted">We sent a 6-digit code to {inv.inviteePhoneMasked}.</T>
            <Field label="Verification code" value={otpCode} onChangeText={setOtpCode} keyboardType="number-pad" maxLength={6} />
            <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" />
            <Field
              label="Email (optional)"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              hint="New to BashaBari? Choose a password (8+ characters). Already have a tenant account on this phone? Enter your existing password."
            />
            <Chips
              label="Reminder language"
              options={[
                { value: 'EN', label: 'English' },
                { value: 'BN', label: 'বাংলা' },
              ]}
              value={language}
              onChange={setLanguage}
            />
            <Button
              label="Verify and join"
              loading={busy}
              disabled={otpCode.trim().length < 4 || !fullName.trim() || password.length < 8}
              onPress={accept}
            />
          </Card>
        </>
      ) : null}
    </AuthLayout>
  );
}
