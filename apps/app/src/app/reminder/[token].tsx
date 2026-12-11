import React, { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { api, errorMessage } from '@/lib/api';
import { checkoutReturnUrl, openCheckout } from '@/lib/checkout';
import { formatDate, formatMoney, formatPeriod, isIsoDate, parseBdt } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { Banner, Button, Card, Chips, Divider, Field, KeyValue, Loading, ModeBadge, StatusBadge, T } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';

interface ReminderMeta {
  expired: boolean;
  expiresAt: string;
  invoiceNumber: string;
  homeId: string;
  propertyName: string;
  maskedPhone: string;
}

interface VerifiedInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  status: string;
  totalAmountPaisa: number;
  paidAmountPaisa: number;
  remainingAmountPaisa: number;
  dueAt: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  tenantName: string;
  homeownerName: string;
  lines: Array<{ description: string; lineType: string; amountPaisa: number }>;
}

type OnlineMethod = 'BKASH' | 'NAGAD' | 'ROCKET' | 'CARD';

/** Opened from an SMS/WhatsApp reminder link. Works without signing in: the tenant confirms their phone number. */
export default function ReminderAction() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const meta = useApi(() => api.get<ReminderMeta>(`/reminder/${encodeURIComponent(token)}`), [token]);

  const [phone, setPhone] = useState('');
  const [invoice, setInvoice] = useState<VerifiedInvoice | null>(null);
  const [method, setMethod] = useState<OnlineMethod>('BKASH');
  const [ptpDate, setPtpDate] = useState('');
  const [ptpAmount, setPtpAmount] = useState('');
  const [issueText, setIssueText] = useState('');
  const [issueRef, setIssueRef] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const path = `/reminder/${encodeURIComponent(token)}`;

  const verify = () =>
    act('verify', async () => {
      const res = await api.post<{ invoice: VerifiedInvoice }>(`${path}/verify`, { phone: phone.trim() });
      setInvoice(res.invoice);
      setPtpAmount(String(res.invoice.remainingAmountPaisa / 100));
    });

  const payNow = () =>
    act('pay', async () => {
      if (!invoice) return;
      const res = await api.post<{ checkoutUrl: string | null }>(`${path}/checkout`, {
        phone: phone.trim(),
        invoiceId: invoice.id,
        method,
        amountBdt: invoice.remainingAmountPaisa / 100,
        idempotencyKey: `rem-${invoice.id}-${Date.now()}`,
        returnUrl: checkoutReturnUrl(),
      });
      if (res.checkoutUrl) {
        const result = await openCheckout(res.checkoutUrl);
        if (result === 'returned') {
          const refreshed = await api.post<{ invoice: VerifiedInvoice }>(`${path}/verify`, { phone: phone.trim() });
          setInvoice(refreshed.invoice);
          setNotice(
            refreshed.invoice.remainingAmountPaisa < invoice.remainingAmountPaisa
              ? 'Payment received. Thank you!'
              : 'We have not received a confirmation yet. If money was taken, report it below.',
          );
        }
      }
    });

  const proposePtp = () =>
    act('ptp', async () => {
      if (!invoice) return;
      await api.post(`${path}/ptp`, {
        phone: phone.trim(),
        invoiceId: invoice.id,
        installments: [{ dueDate: ptpDate, amountBdt: parseBdt(ptpAmount) }],
      });
      setNotice('Your payment date was sent to your homeowner for approval.');
    });

  const reportProblem = () =>
    act('report', async () => {
      await api.post(`${path}/report-problem`, {
        phone: phone.trim(),
        issueSummary: issueText.trim(),
        transactionRef: issueRef.trim() || undefined,
      });
      setIssueText('');
      setIssueRef('');
      setNotice('Your problem was reported to your homeowner with this invoice attached.');
    });

  const caps = useApi(() => api.get<{ mode: string }>('/payments/capabilities'), []);
  if (meta.loading) return <Loading label="Opening reminder…" />;
  const m = meta.data;

  return (
    <AuthLayout icon="bell" wide title="Rent reminder" subtitle={m ? `${m.propertyName} · ${m.homeId} · ${m.invoiceNumber}` : 'Pay or propose a date without signing in.'}>
      <ModeBadge mode={caps.data?.mode} />
      <Banner tone="error" text={meta.error || error} />
      <Banner tone="success" text={notice} />
      {m?.expired ? <Banner tone="warning" text="This reminder link has expired. Sign in to the app to pay or ask your homeowner for a new link." /> : null}

      {m && !m.expired && !invoice ? (
        <Card title="Confirm it is you">
          <T variant="muted">Enter the phone number registered for this home{m.maskedPhone ? ` (${m.maskedPhone})` : ''}.</T>
          <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="01711223344" />
          <Button label="Continue" loading={busy === 'verify'} disabled={phone.trim().length < 10} onPress={verify} />
        </Card>
      ) : null}

      {invoice ? (
        <>
          <Card
            title={`${formatPeriod(invoice.billingPeriod)} rent`}
            subtitle={`${invoice.propertyName} · Unit ${invoice.unitCode} · Due ${formatDate(invoice.dueAt)}`}
            right={<StatusBadge status={invoice.status} />}
          >
            {invoice.lines.map((l, i) => (
              <KeyValue key={i} label={l.description} value={formatMoney(l.amountPaisa)} />
            ))}
            <Divider />
            <KeyValue label="Paid" value={formatMoney(invoice.paidAmountPaisa)} />
            <KeyValue label="Still due" value={formatMoney(invoice.remainingAmountPaisa)} strong />
          </Card>

          {invoice.remainingAmountPaisa > 0 ? (
            <>
              <Card title="Pay now">
                <Chips
                  options={[
                    { value: 'BKASH', label: 'bKash' },
                    { value: 'NAGAD', label: 'Nagad' },
                    { value: 'ROCKET', label: 'Rocket' },
                    { value: 'CARD', label: 'Card' },
                  ]}
                  value={method}
                  onChange={setMethod}
                />
                <Button label={`Pay ${formatMoney(invoice.remainingAmountPaisa)}`} loading={busy === 'pay'} onPress={payNow} />
              </Card>

              <Card title="Need more time?" subtitle="Propose a date. Your homeowner approves or suggests another.">
                <Field label="Payment date (YYYY-MM-DD)" value={ptpDate} onChangeText={setPtpDate} placeholder="2026-12-20" />
                <Field label="Amount (BDT)" value={ptpAmount} onChangeText={setPtpAmount} keyboardType="decimal-pad" />
                <Button
                  label="Send proposed date"
                  variant="secondary"
                  loading={busy === 'ptp'}
                  disabled={!isIsoDate(ptpDate) || !(parseBdt(ptpAmount) > 0)}
                  onPress={proposePtp}
                />
              </Card>
            </>
          ) : null}

          <Card title="Report a payment problem" subtitle="For example: money was taken but the invoice still shows due.">
            <Field label="What happened?" value={issueText} onChangeText={setIssueText} multiline />
            <Field label="Transaction ID (optional)" value={issueRef} onChangeText={setIssueRef} autoCapitalize="characters" />
            <Button
              label="Report to homeowner"
              variant="secondary"
              loading={busy === 'report'}
              disabled={issueText.trim().length < 5}
              onPress={reportProblem}
            />
          </Card>
        </>
      ) : null}
    </AuthLayout>
  );
}
