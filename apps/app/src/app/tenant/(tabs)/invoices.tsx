import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { checkoutReturnUrl, openCheckout } from '@/lib/checkout';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, formatPeriod, humanize, isIsoDate, parseBdt, todayIso, formatPlanSummary } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  SuccessBurst,
  Card,
  Divider,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  Grid,
  KeyValue,
  Loading,
  ModeBadge,
  PageHeader,
  Pagination,
  ProgressBar,
  Row,
  Screen,
  StatusBadge,
  Stepper,
  T,
  palette,
  useToast,
} from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import { font } from '@/components/theme';

interface TenantInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  status: string;
  isOverdue: boolean;
  totalAmountPaisa: number;
  paidAmountPaisa: number;
  remainingAmountPaisa: number;
  dueAt: string;
  homeId: string;
  activePtpSummary: string | null;
  pendingProofsCount: number;
  lines: Array<{ description: string; lineType: string; amountPaisa: number; paidPaisa: number }>;
}

type Method = 'BKASH' | 'NAGAD' | 'ROCKET' | 'CARD' | 'BANK';
type ProofMethod = 'BKASH' | 'NAGAD' | 'ROCKET' | 'BANK' | 'CASH';
type Result = { tone: 'success' | 'error' | 'info'; title: string; text: string };

const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const METHODS: Array<{ value: Method; label: string; hint: string; icon: IconName; color: string }> = [
  { value: 'BKASH', label: 'bKash', hint: 'Pay from your bKash wallet', icon: 'phone-portrait-outline', color: '#D12053' },
  { value: 'NAGAD', label: 'Nagad', hint: 'Pay from your Nagad wallet', icon: 'phone-portrait-outline', color: '#EC6A1E' },
  { value: 'ROCKET', label: 'Rocket', hint: 'Dutch-Bangla Rocket', icon: 'phone-portrait-outline', color: '#8C3494' },
  { value: 'CARD', label: 'Card', hint: 'Visa, Mastercard, Amex', icon: 'card', color: '#2563EB' },
  { value: 'BANK', label: 'Bank or already paid', hint: 'Send proof of a transfer or cash', icon: 'landmark', color: '#0F766E' },
];
const STEPS = ['Amount', 'Method', 'Review', 'Pay', 'Result'];
const payableOf = (inv: TenantInvoice) => inv.status !== 'PAID' && inv.remainingAmountPaisa > 0;

export default function TenantInvoices() {
  const [items, setItems] = useState<TenantInvoice[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [active, setActive] = useState<TenantInvoice | null>(null);
  const [details, setDetails] = useState<TenantInvoice | null>(null);
  const [step, setStep] = useState(0);
  const [method, setMethod] = useState<Method>('BKASH');
  const [proofMethod, setProofMethod] = useState<ProofMethod>('BANK');
  const [amount, setAmount] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [paidDate, setPaidDate] = useState(todayIso());
  const [result, setResult] = useState<Result | null>(null);
  const action = useAction();
  const toast = useToast();
  const caps = useApi(() => api.get<{ mode: string }>('/payments/capabilities'), []);
  const mode = caps.data?.mode;
  const live = (mode || '').toUpperCase() === 'LIVE';

  const page = useApi(async () => {
    const res = await api.get<{ items: TenantInvoice[]; nextCursor: string | null }>('/tenant/invoices?limit=25');
    setItems(res.items);
    setCursor(res.nextCursor);
    return res;
  }, []);

  const loadMore = () =>
    action.run(async () => {
      if (!cursor) return;
      const res = await api.get<{ items: TenantInvoice[]; nextCursor: string | null }>(`/tenant/invoices?limit=25&cursor=${encodeURIComponent(cursor)}`);
      setItems((prev) => [...prev, ...res.items]);
      setCursor(res.nextCursor);
    });

  function startPay(inv: TenantInvoice) {
    setActive(inv);
    setStep(0);
    setResult(null);
    setAmount(String(inv.remainingAmountPaisa / 100));
    setExternalRef('');
    setPaidDate(todayIso());
    action.setError(null);
    action.setNotice(null);
  }

  const amountPaisa = Math.round(parseBdt(amount) * 100);
  const amountValid = active ? amountPaisa > 0 && amountPaisa <= active.remainingAmountPaisa : false;
  const isProof = method === 'BANK';
  const proofValid = externalRef.trim().length >= 2 && isIsoDate(paidDate);

  const payOnline = () =>
    action.run(async () => {
      if (!active) return;
      const res = await api.post<{ attemptId: string; checkoutUrl: string | null; status: string }>('/tenant/payments/checkout', {
        invoiceId: active.id,
        method,
        amountBdt: parseBdt(amount),
        idempotencyKey: `app-${active.id.slice(-8)}-${Date.now()}`,
        returnUrl: checkoutReturnUrl(),
      });
      if (!res.checkoutUrl) {
        setResult({ tone: 'info', title: 'Payment started', text: `Status: ${humanize(res.status)}. Your balance changes once the gateway confirms.` });
        setStep(4);
        return;
      }
      const opened = await openCheckout(res.checkoutUrl);
      if (opened === 'navigated') return;
      // Back from the in-app browser: ask the server what actually happened, never assume success.
      const status = await api.get<{ status: string; failureReason: string | null }>(`/payments/${encodeURIComponent(res.attemptId)}/status`);
      page.reload();
      if (status.status === 'CONFIRMED') {
        setResult({
          tone: 'success',
          title: live ? 'Payment received' : 'Test payment recorded',
          text: live ? 'Your receipt is in the Receipts tab.' : 'This was a test payment in the simulator. No real money moved.',
        });
        toast(live ? 'Payment received.' : 'Test payment recorded.');
      } else if (status.status === 'FAILED') {
        setResult({ tone: 'error', title: 'Payment did not go through', text: status.failureReason || 'No money was taken. You can try again.' });
      } else {
        setResult({ tone: 'info', title: 'Waiting for the gateway', text: 'The payment has not been confirmed yet. Pull down to refresh in a minute.' });
      }
      setStep(4);
    });

  const submitProof = () =>
    action.run(async () => {
      if (!active) return;
      await api.post('/tenant/payments/offline-proof', {
        invoiceId: active.id,
        method: proofMethod,
        amountBdt: parseBdt(amount),
        externalRef: externalRef.trim(),
        paidDate,
      });
      page.reload();
      setResult({ tone: 'info', title: 'Proof sent', text: 'Your balance updates once your homeowner confirms the money arrived.' });
      setStep(4);
      toast('Proof sent to your homeowner.');
    });

  const totalDue = items.filter(payableOf).reduce((n, i) => n + i.remainingAmountPaisa, 0);
  const open = items.filter(payableOf);
  const closed = items.filter((i) => !payableOf(i));

  if (page.loading && !page.data) return <Loading variant="cards" />;
  if (page.error && !page.data) {
    return (
      <Screen>
        <ErrorState text={page.error} onRetry={page.reload} />
      </Screen>
    );
  }

  const invoiceCard = (inv: TenantInvoice) => {
    const payable = payableOf(inv);
    return (
      <Card
        key={inv.id}
        title={`${formatPeriod(inv.billingPeriod)} rent`}
        subtitle={`${inv.invoiceNumber} · due ${formatDate(inv.dueAt)}`}
        right={<StatusBadge status={inv.isOverdue && payable ? 'OVERDUE' : inv.status} />}
      >
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <T variant="small">{payable ? 'Still due' : 'Paid'}</T>
            <Text style={{ fontSize: 24, color: palette.ink, ...font('700') }}>{taka(payable ? inv.remainingAmountPaisa : inv.paidAmountPaisa)}</Text>
          </View>
          <T variant="small">of {taka(inv.totalAmountPaisa)}</T>
        </Row>
        <ProgressBar ratio={inv.totalAmountPaisa ? inv.paidAmountPaisa / inv.totalAmountPaisa : 0} />
        {inv.activePtpSummary ? <Banner tone="info" text={`Payment plan: ${formatPlanSummary(inv.activePtpSummary)}`} /> : null}
        {inv.pendingProofsCount > 0 ? (
          <Banner tone="warning" text={`${inv.pendingProofsCount} payment proof${inv.pendingProofsCount === 1 ? '' : 's'} waiting for your homeowner to confirm.`} />
        ) : null}
        <Row style={{ gap: 8 }}>
          {payable ? <Button icon="card" label="Pay now" onPress={() => startPay(inv)} /> : null}
          <Button variant="outline" label="Details" onPress={() => setDetails(inv)} />
          <Button
            variant="ghost"
            icon="download"
            label="PDF"
            onPress={() => action.run(() => downloadFile(`/files/invoice/${inv.id}/pdf`, `${inv.invoiceNumber}.pdf`))}
          />
        </Row>
      </Card>
    );
  };

  return (
    <Screen refreshing={page.refreshing} onRefresh={page.refresh}>
      <PageHeader title="Pay rent" subtitle={totalDue > 0 ? `${taka(totalDue)} to pay across ${open.length} invoice(s)` : 'You are all paid up.'} right={<ModeBadge mode={mode} />} />
      <Feedback notice={active ? null : action.notice} error={active ? null : action.error} />

      {items.length === 0 ? (
        <Card>
          <EmptyState icon="receipt" title="No invoices yet" text="Your monthly rent invoices appear here." />
        </Card>
      ) : (
        <>
          {open.length ? (
            <Grid columns={2} tabletColumns={1}>
              {open.map(invoiceCard)}
            </Grid>
          ) : (
            <Banner tone="success" title="You are all paid up." text="Thank you! New invoices appear here each month." />
          )}
          {closed.length ? (
            <>
              <T variant="overline">Paid invoices</T>
              <Grid columns={2} tabletColumns={1}>
                {closed.map(invoiceCard)}
              </Grid>
            </>
          ) : null}
          <Pagination onLoadMore={cursor ? loadMore : undefined} loading={action.busy} summary={`${items.length} invoice(s)`} />
        </>
      )}
      <T variant="small" style={{ textAlign: 'center' }}>
        Online payments are confirmed by the gateway before your balance changes.
      </T>

      <Drawer
        visible={Boolean(details)}
        onClose={() => setDetails(null)}
        title={details ? `${formatPeriod(details.billingPeriod)} rent` : ''}
        subtitle={details?.invoiceNumber}
      >
        {details ? (
          <Card title="Invoice lines">
            {details.lines.map((l, i) => (
              <KeyValue key={i} label={l.description} value={taka(l.amountPaisa)} />
            ))}
            <Divider />
            <KeyValue label="Total" value={taka(details.totalAmountPaisa)} strong />
            <KeyValue label="Paid" value={taka(details.paidAmountPaisa)} />
            <KeyValue label="Still due" value={taka(details.remainingAmountPaisa)} strong />
          </Card>
        ) : null}
      </Drawer>

      <Drawer
        visible={Boolean(active)}
        onClose={() => setActive(null)}
        title={active ? `Pay ${formatPeriod(active.billingPeriod)} rent` : ''}
        subtitle={active ? `${active.invoiceNumber} · ${taka(active.remainingAmountPaisa)} due` : undefined}
        footer={
          active ? (
            step === 4 ? (
              <Button label="Done" onPress={() => setActive(null)} />
            ) : (
              <Row wrap={false} style={{ gap: 8 }}>
                {step > 0 ? <Button variant="outline" label="Back" style={{ flex: 1 }} onPress={() => setStep((s) => s - 1)} /> : null}
                {step === 0 ? <Button label="Continue" style={{ flex: 1 }} disabled={!amountValid} onPress={() => setStep(1)} /> : null}
                {step === 1 ? <Button label="Continue" style={{ flex: 1 }} onPress={() => setStep(2)} /> : null}
                {step === 2 ? (
                  <Button label={isProof ? 'Continue' : 'Confirm and pay'} style={{ flex: 1 }} disabled={isProof && !proofValid} onPress={() => setStep(3)} />
                ) : null}
                {step === 3 ? (
                  isProof ? (
                    <Button label="Send proof to homeowner" style={{ flex: 1 }} loading={action.busy} onPress={submitProof} />
                  ) : (
                    <Button label={`Pay ${taka(amountPaisa)} with ${METHODS.find((m) => m.value === method)?.label}`} style={{ flex: 1 }} loading={action.busy} onPress={payOnline} />
                  )
                ) : null}
              </Row>
            )
          ) : undefined
        }
      >
        {active ? (
          <>
            <Stepper steps={STEPS} current={step} />
            <Row style={{ justifyContent: 'flex-end' }}>
              <ModeBadge mode={mode} />
            </Row>
            <Feedback error={action.error} />

            {step === 0 ? (
              <>
                <Field
                  label="Amount (BDT)"
                  required
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  hint="You can pay part of the invoice."
                  error={amount && !amountValid ? `Enter between ৳1 and ${taka(active.remainingAmountPaisa)}` : undefined}
                />
                <Row style={{ gap: 8 }}>
                  <Button small variant="secondary" label="Full amount" onPress={() => setAmount(String(active.remainingAmountPaisa / 100))} />
                  <Button small variant="outline" label="Half" onPress={() => setAmount(String(Math.round(active.remainingAmountPaisa / 2) / 100))} />
                </Row>
              </>
            ) : null}

            {step === 1 ? (
              <View style={{ gap: 8 }} accessibilityRole="radiogroup">
                {METHODS.map((m) => {
                  const on = method === m.value;
                  return (
                    <Pressable
                      key={m.value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      onPress={() => setMethod(m.value)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        padding: 14,
                        borderRadius: 14,
                        borderWidth: on ? 2 : 1,
                        borderColor: on ? palette.primary : palette.border,
                        backgroundColor: on ? palette.mintSoft : palette.surface,
                      }}
                    >
                      <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: `${m.color}18`, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={m.icon} size={18} color={m.color} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <T variant="strong">{m.label}</T>
                        <T variant="small">{m.hint}</T>
                      </View>
                      <Icon name={on ? 'check-circle' : 'chevron-forward'} size={18} color={on ? palette.primary : palette.faint} />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {step === 2 ? (
              <>
                <Card title="Review">
                  <KeyValue label="Invoice" value={active.invoiceNumber} />
                  <KeyValue label="Month" value={formatPeriod(active.billingPeriod)} />
                  <KeyValue label="Method" value={METHODS.find((m) => m.value === method)?.label || method} />
                  <KeyValue label="Amount" value={taka(amountPaisa)} strong />
                  <KeyValue label="Left after this" value={taka(active.remainingAmountPaisa - amountPaisa)} />
                </Card>
                {isProof ? (
                  <>
                    <T variant="strong">How did you pay?</T>
                    <Row style={{ gap: 6 }}>
                      {(['BANK', 'CASH', 'BKASH', 'NAGAD', 'ROCKET'] as ProofMethod[]).map((pm) => (
                        <Button key={pm} small variant={proofMethod === pm ? 'primary' : 'outline'} label={humanize(pm)} onPress={() => setProofMethod(pm)} />
                      ))}
                    </Row>
                    <Field
                      label={proofMethod === 'CASH' ? 'Receipt or note' : 'Transaction ID'}
                      required
                      value={externalRef}
                      onChangeText={setExternalRef}
                      autoCapitalize="characters"
                    />
                    <Field label="Date paid" required value={paidDate} onChangeText={setPaidDate} hint="YYYY-MM-DD" error={paidDate && !isIsoDate(paidDate) ? 'Use YYYY-MM-DD' : undefined} />
                  </>
                ) : !live ? (
                  <Banner tone="warning" text="Payments are in test mode. You will go through a simulator and no real money will move." />
                ) : null}
              </>
            ) : null}

            {step === 3 ? (
              isProof ? (
                <Banner tone="info" text="Your homeowner checks their account and confirms the payment. Until then your balance stays the same." />
              ) : (
                <Banner
                  tone="info"
                  text={`You will be taken to ${METHODS.find((m) => m.value === method)?.label} to approve ${taka(amountPaisa)}. Your balance only changes after the gateway confirms.`}
                />
              )
            ) : null}

            {step === 4 && result && result.tone === 'success' ? <SuccessBurst title={result.title} subtitle={result.text} /> : null}
            {step === 4 && result && result.tone !== 'success' ? (
              <View style={{ alignItems: 'center', gap: 10, paddingVertical: 16 }}>
                <View
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 32,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: result.tone === 'error' ? palette.dangerSoft : palette.infoSoft,
                  }}
                >
                  <Icon
                    name={result.tone === 'error' ? 'alert-circle' : 'hourglass'}
                    size={30}
                    color={result.tone === 'error' ? palette.danger : palette.info}
                  />
                </View>
                <T variant="title" style={{ textAlign: 'center' }}>
                  {result.title}
                </T>
                <T variant="muted" style={{ textAlign: 'center' }}>
                  {result.text}
                </T>
                {result.tone === 'error' ? <Button variant="outline" label="Try again" onPress={() => setStep(1)} /> : null}
              </View>
            ) : null}
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
