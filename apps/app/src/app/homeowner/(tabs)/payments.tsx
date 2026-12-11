import React, { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, formatPeriod, humanize, isIsoDate, parseBdt, todayIso } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Modal,
  SuccessBurst,
  Button,
  Card,
  Cell,
  Chips,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  KeyValue,
  Loading,
  PageHeader,
  Row,
  Screen,
  SearchInput,
  SelectField,
  Stat,
  StatGrid,
  StatusBadge,
  T,
  Tabs,
  useConfirm,
  useToast,
} from '@/components/ui';

interface ProofRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  homeId: string;
  tenantName: string;
  method: string;
  amountPaisa: number;
  externalRef: string;
  paidDate: string;
  notes: string | null;
  status: string;
}

interface PaymentRow {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  homeId: string;
  tenantName: string;
  method: string;
  referenceKey: string;
  amountPaisa: number;
  paidDate: string;
  reconciliationFlag: boolean;
  receiptId: string | null;
  receiptNumber: string | null;
}

interface OpenInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  remainingAmountPaisa: number;
  tenantName: string;
  homeId: string;
}

type Method = 'CASH' | 'BANK' | 'BKASH' | 'NAGAD' | 'ROCKET';
type View_ = 'ALL' | 'PENDING' | 'MANUAL';
const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const MANUAL = new Set(['CASH', 'BANK']);

export default function HomeownerPayments() {
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = useState<View_>('ALL');
  const [query, setQuery] = useState('');
  const [showRecord, setShowRecord] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [amount, setAmount] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [paidDate, setPaidDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [selected, setSelected] = useState<PaymentRow | null>(null);
  const [success, setSuccess] = useState<{ amount: string; receipt: string } | null>(null);
  const params = useLocalSearchParams<{ record?: string }>();

  const data = useApi(
    () =>
      Promise.all([
        api.get<{ proofs: ProofRow[] }>('/homeowner/offline-proofs'),
        api.get<{ items: PaymentRow[] }>('/homeowner/payments'),
        api.get<{ items: OpenInvoice[] }>('/homeowner/invoices?status=UNPAID&limit=100'),
        api.get<{ items: OpenInvoice[] }>('/homeowner/invoices?status=PARTIALLY_PAID&limit=100'),
      ]),
    [],
  );

  const [proofRes, payRes, unpaidRes, partialRes] = data.data || [null, null, null, null];
  const proofs = (proofRes?.proofs || []).filter((p) => p.status === 'PENDING_CONFIRMATION');
  const payments = payRes?.items || [];
  const openInvoices = [...(unpaidRes?.items || []), ...(partialRes?.items || [])];

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments
      .filter((p) => (tab === 'MANUAL' ? MANUAL.has(p.method) : true))
      .filter((p) => !q || `${p.tenantName} ${p.homeId} ${p.invoiceNumber} ${p.referenceKey}`.toLowerCase().includes(q));
  }, [payments, tab, query]);

  // "Mark collected" swipe on Invoices opens this form for that invoice.
  useEffect(() => {
    const id = typeof params.record === 'string' ? params.record : '';
    if (!id) return;
    const inv = openInvoices.find((i) => i.id === id);
    if (!inv) return;
    setInvoiceId(inv.id);
    setAmount(String(inv.remainingAmountPaisa / 100));
    setShowRecord(true);
    router.setParams({ record: undefined } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.record, openInvoices.length]);

  if (data.loading && !data.data) return <Loading variant="table" />;
  if (data.error && !data.data) {
    return (
      <Screen>
        <ErrorState text={data.error} onRetry={data.reload} />
      </Screen>
    );
  }

  const review = async (p: ProofRow, decision: 'CONFIRM' | 'REJECT') => {
    const ok = await confirm(
      decision === 'CONFIRM'
        ? {
            title: `Confirm ${taka(p.amountPaisa)} from ${p.tenantName}?`,
            message: `Only confirm once you can see ${humanize(p.method)} reference ${p.externalRef} in your account. A receipt is issued straight away and this cannot be undone.`,
            confirmLabel: 'Confirm payment',
          }
        : {
            title: 'Reject this proof?',
            message: `The invoice balance stays the same and ${p.tenantName} can upload a new proof.`,
            confirmLabel: 'Reject proof',
            tone: 'danger',
          },
    );
    if (!ok) return;
    action.run(async () => {
      await api.post(`/homeowner/offline-proofs/${p.id}/review`, { decision });
      data.reload();
      const msg = decision === 'CONFIRM' ? 'Payment confirmed and a receipt was issued.' : 'Proof rejected. The invoice balance is unchanged.';
      toast(msg, decision === 'CONFIRM' ? 'success' : 'info');
      return msg;
    });
  };

  const openRecord = () => {
    if (!invoiceId && openInvoices[0]) {
      setInvoiceId(openInvoices[0].id);
      setAmount(String(openInvoices[0].remainingAmountPaisa / 100));
    }
    setShowRecord(true);
  };

  const record = async () => {
    const inv = openInvoices.find((i) => i.id === invoiceId);
    const ok = await confirm({
      title: `Record ${taka(parseBdt(amount) * 100)} as received?`,
      message: `${humanize(method)} payment for ${inv?.tenantName || 'this tenant'} (${inv?.invoiceNumber || ''}). It is confirmed immediately and a receipt is issued.`,
      confirmLabel: 'Record payment',
    });
    if (!ok) return;
    action.run(async () => {
      const res = await api.post<{ receiptNumber: string }>('/homeowner/payments/record', {
        invoiceId,
        method,
        amountBdt: parseBdt(amount),
        externalRef: externalRef.trim(),
        paidDate,
        notes: notes.trim() || undefined,
      });
      setExternalRef('');
      setNotes('');
      setShowRecord(false);
      data.reload();
      const msg = `Payment recorded. Receipt ${res.receiptNumber} issued.`;
      setSuccess({ amount: taka(parseBdt(amount) * 100), receipt: res.receiptNumber });
      toast(msg);
      return msg;
    });
  };

  const receipt = (p: PaymentRow) =>
    action.run(async () => {
      await downloadFile(`/files/receipt/${p.receiptId}/pdf`, `${p.receiptNumber || 'receipt'}.pdf`);
      toast('Receipt downloaded.');
    });

  const totalReceived = payments.reduce((n, p) => n + p.amountPaisa, 0);
  const flagged = payments.filter((p) => p.reconciliationFlag).length;
  const recordValid = Boolean(invoiceId) && parseBdt(amount) > 0 && externalRef.trim().length >= 2 && isIsoDate(paidDate);

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <PageHeader
        title="Payments"
        subtitle="Online payments, tenant proofs to verify, and cash or bank payments you record."
        right={<Button icon="cash-outline" label="Record payment" onPress={openRecord} />}
      />
      <Feedback error={action.error || (data.data ? data.error : null)} />

      <StatGrid>
        <Stat label="Received" value={taka(totalReceived)} hint={`${payments.length} payment(s)`} tone="good" icon="wallet" />
        <Stat label="Pending verification" value={proofs.length} tone={proofs.length ? 'warn' : 'default'} hint="Tenant proofs" icon="file" onPress={() => setTab('PENDING')} />
        <Stat label="Manual payments" value={payments.filter((p) => MANUAL.has(p.method)).length} hint="Cash or bank" icon="cash-outline" onPress={() => setTab('MANUAL')} />
        <Stat label="Flagged" value={flagged} tone={flagged ? 'warn' : 'default'} hint="Need reconciliation" icon="warning" />
      </StatGrid>

      <Card padded={false}>
        <View style={{ padding: 16, gap: 12 }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'ALL', label: 'All', count: payments.length },
              { value: 'PENDING', label: 'Pending verification', count: proofs.length },
              { value: 'MANUAL', label: 'Manual', count: payments.filter((p) => MANUAL.has(p.method)).length },
            ]}
          />
          {tab !== 'PENDING' ? <SearchInput value={query} onChangeText={setQuery} placeholder="Search tenant, HomeID, invoice or reference" /> : null}
        </View>

        {tab === 'PENDING' ? (
          proofs.length === 0 ? (
            <EmptyState icon="check-circle" title="Nothing to verify" text="When a tenant uploads bKash, Nagad or bank proof it will wait here for you." />
          ) : (
            <DataTable
              rows={proofs}
              keyExtractor={(p) => p.id}
              columns={[
                { key: 'tenant', title: 'Tenant', flex: 2, render: (p) => <Cell title={p.tenantName} sub={`${p.invoiceNumber} · ${p.homeId}`} /> },
                { key: 'method', title: 'Method', flex: 1.4, render: (p) => <Cell title={humanize(p.method)} sub={p.externalRef} /> },
                { key: 'date', title: 'Paid on', flex: 1, render: (p) => <T variant="small">{formatDate(p.paidDate)}</T> },
                { key: 'amount', title: 'Amount', flex: 1, align: 'right', render: (p) => <Cell strong title={taka(p.amountPaisa)} /> },
                {
                  key: 'act',
                  title: '',
                  flex: 2,
                  align: 'right',
                  render: (p) => (
                    <Row style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <Button small variant="outline" label="Reject" onPress={() => review(p, 'REJECT')} />
                      <Button small icon="checkmark" label="Confirm" loading={action.busy} onPress={() => review(p, 'CONFIRM')} />
                    </Row>
                  ),
                },
              ]}
            />
          )
        ) : (
          <DataTable
            rows={visible}
            keyExtractor={(p) => p.id}
            onRowPress={setSelected}
            empty={<EmptyState icon="wallet" title={query ? 'No payments match' : 'No payments yet'} text={query ? undefined : 'Confirmed payments will appear here.'} />}
            columns={[
              { key: 'tenant', title: 'Tenant', flex: 2, render: (p) => <Cell title={p.tenantName} sub={p.homeId} />, sortValue: (p) => p.tenantName },
              { key: 'invoice', title: 'Invoice', flex: 2.4, hideOnPhone: true, render: (p) => <Cell title={p.invoiceNumber} sub={formatPeriod(p.billingPeriod)} /> },
              { key: 'method', title: 'Method', flex: 1, render: (p) => <T variant="small">{humanize(p.method)}</T>, sortValue: (p) => p.method },
              { key: 'date', title: 'Date', flex: 1, render: (p) => <T variant="small">{formatDate(p.paidDate)}</T>, sortValue: (p) => p.paidDate },
              {
                key: 'status',
                title: 'Status',
                flex: 1,
                render: (p) => (p.reconciliationFlag ? <StatusBadge status="PENDING" label="Check" /> : <StatusBadge status="CONFIRMED" />),
              },
              { key: 'amount', title: 'Amount', flex: 1, align: 'right', render: (p) => <Cell strong title={taka(p.amountPaisa)} />, sortValue: (p) => p.amountPaisa },
            ]}
          />
        )}
      </Card>

      <Drawer
        visible={showRecord}
        onClose={() => setShowRecord(false)}
        title="Record a payment you received"
        subtitle="It is confirmed immediately and the tenant gets a receipt."
        footer={
          openInvoices.length ? <Button label="Record payment" loading={action.busy} disabled={!recordValid} onPress={record} /> : undefined
        }
      >
        {openInvoices.length === 0 ? (
          <Banner tone="info" text="There are no unpaid invoices." />
        ) : (
          <>
            <SelectField
              label="Invoice"
              value={invoiceId}
              options={openInvoices.map((i) => ({
                value: i.id,
                label: `${i.tenantName} · ${formatPeriod(i.billingPeriod)}`,
                description: `${i.invoiceNumber} · ${taka(i.remainingAmountPaisa)} due`,
              }))}
              onChange={(id) => {
                setInvoiceId(id);
                const inv = openInvoices.find((i) => i.id === id);
                if (inv) setAmount(String(inv.remainingAmountPaisa / 100));
              }}
            />
            <Chips
              label="Method"
              options={[
                { value: 'CASH', label: 'Cash' },
                { value: 'BANK', label: 'Bank' },
                { value: 'BKASH', label: 'bKash' },
                { value: 'NAGAD', label: 'Nagad' },
                { value: 'ROCKET', label: 'Rocket' },
              ]}
              value={method}
              onChange={setMethod}
            />
            <Field label="Amount (BDT)" required value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            <Field
              label="Reference"
              required
              value={externalRef}
              onChangeText={setExternalRef}
              placeholder={method === 'CASH' ? 'Cash receipt book no.' : 'Transaction ID'}
              error={externalRef && externalRef.trim().length < 2 ? 'At least 2 characters' : undefined}
            />
            <Field label="Date paid (YYYY-MM-DD)" required value={paidDate} onChangeText={setPaidDate} error={paidDate && !isIsoDate(paidDate) ? 'Use YYYY-MM-DD' : undefined} />
            <Field label="Note (optional)" value={notes} onChangeText={setNotes} />
          </>
        )}
      </Drawer>

      <Drawer
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? taka(selected.amountPaisa) : ''}
        subtitle={selected ? `${selected.tenantName} · ${selected.invoiceNumber}` : undefined}
        footer={
          selected?.receiptId ? <Button icon="download" label={`Download receipt ${selected.receiptNumber || ''}`} onPress={() => receipt(selected)} /> : undefined
        }
      >
        {selected ? (
          <>
            {selected.reconciliationFlag ? (
              <Banner tone="warning" text="Flagged for reconciliation: this payment did not match the invoice exactly." />
            ) : (
              <StatusBadge status="CONFIRMED" />
            )}
            <Card>
              <KeyValue label="Method" value={humanize(selected.method)} />
              <KeyValue label="Reference" value={selected.referenceKey} />
              <KeyValue label="Paid on" value={formatDate(selected.paidDate)} />
              <KeyValue label="Month" value={formatPeriod(selected.billingPeriod)} />
              <KeyValue label="HomeID" value={selected.homeId} />
              <KeyValue label="Receipt" value={selected.receiptNumber || 'Not issued'} />
            </Card>
          </>
        ) : null}
      </Drawer>
      <Modal visible={Boolean(success)} onClose={() => setSuccess(null)} title="Payment recorded" footer={<Button label="Done" onPress={() => setSuccess(null)} />}>
        {success ? <SuccessBurst title={`${success.amount} received`} subtitle={`Receipt ${success.receipt} was issued and the invoice balance is updated.`} /> : null}
      </Modal>
    </Screen>
  );
}
