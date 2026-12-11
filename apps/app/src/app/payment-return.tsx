import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/useApi';
import { formatMoney, humanize } from '@/lib/format';
import { Banner, Button, Card, KeyValue, Loading, ModeBadge, StatusBadge } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

interface AttemptStatus {
  status: string;
  amountPaisa: number;
  invoiceRemainingPaisa: number;
  invoiceStatus: string;
  failureReason: string | null;
  provider?: string;
  providerTxnId?: string | null;
}

/** Landing screen after the payment gateway sends the person back (web, and deep links on phones). */
export default function PaymentReturn() {
  const { attemptId, outcome } = useLocalSearchParams<{ attemptId?: string; outcome?: string }>();
  const { user, booting } = useSession();
  const status = useApi(
    () =>
      attemptId && user
        ? api.get<AttemptStatus>(`/payments/${encodeURIComponent(attemptId)}/status`)
        : Promise.resolve<AttemptStatus | null>(null),
    [attemptId, user?.id],
  );
  const caps = useApi(() => api.get<{ mode: string }>('/payments/capabilities'), []);

  if (booting || status.loading) return <Loading label="Checking your payment…" />;
  const s = status.data;
  const state = s?.status || (outcome === 'FAILED' ? 'FAILED' : outcome === 'SUCCESS' ? 'CONFIRMED' : 'PENDING');
  const ok = state === 'CONFIRMED';
  const simulated = caps.data?.mode && caps.data.mode !== 'live';
  return (
    <AuthLayout
      icon={ok ? 'check-circle' : state === 'FAILED' ? 'alert-circle' : 'hourglass'}
      title={ok ? (simulated ? 'Test payment recorded' : 'Payment received') : state === 'FAILED' ? 'Payment did not go through' : 'Waiting for confirmation'}
      subtitle={
        simulated
          ? 'This payment ran in the payment simulator. No real money moved.'
          : 'We check the payment with the gateway before your balance changes.'
      }
    >
      <ModeBadge mode={caps.data?.mode} />
      <Banner tone="error" text={status.error} />
      <Card>
        <Banner
          tone={ok ? 'success' : state === 'FAILED' ? 'error' : 'warning'}
          text={
            ok
              ? 'Your payment is confirmed and the invoice is updated. A receipt is available in the app.'
              : state === 'FAILED'
                ? s?.failureReason || 'The payment did not go through. No money was taken.'
                : 'The gateway has not confirmed this payment yet. Pull down to check again in a minute.'
          }
        />
        <KeyValue label="Status" value={<StatusBadge status={state} />} />
        {s?.provider ? <KeyValue label="Method" value={humanize(s.provider)} /> : null}
        {s?.providerTxnId ? <KeyValue label="Transaction ID" value={s.providerTxnId} /> : null}
        {s ? <KeyValue label="Amount" value={formatMoney(s.amountPaisa)} /> : null}
        {s ? <KeyValue label="Still due on invoice" value={formatMoney(s.invoiceRemainingPaisa)} /> : null}
      </Card>
      {!ok && state !== 'FAILED' ? <Button label="Check again" variant="outline" icon="refresh" onPress={status.refresh} /> : null}
      <Button
        label={user?.role === 'TENANT' ? 'Back to my invoices' : 'Back to BashaBari'}
        onPress={() => router.replace(user?.role === 'TENANT' ? '/tenant/invoices' : '/')}
      />
    </AuthLayout>
  );
}
