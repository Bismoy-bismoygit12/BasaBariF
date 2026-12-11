import React, { useState } from 'react';
import { api } from '@/lib/api';
import { formatDate, formatMoney, formatPeriod, isIsoDate, parseBdt } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { Banner, Button, Card, Divider, EmptyState, Feedback, Field, Grid, Loading, PageHeader, Row, Screen, Section, SelectField, StatusBadge, T, useToast } from '@/components/ui';

interface PlanRow {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  invoiceRemainingPaisa: number;
  status: string;
  coveredAmountPaisa: number;
  notes: string | null;
  homeownerNote: string | null;
  installments: Array<{ id: string; installmentNo: number; dueDate: string; amountPaisa: number; paidPaisa: number; status: string }>;
}

interface OpenInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  remainingAmountPaisa: number;
  status: string;
}

export default function TenantPaymentPlans() {
  const action = useAction();
  const toast = useToast();
  const [invoiceId, setInvoiceId] = useState('');
  const [date1, setDate1] = useState('');
  const [amount1, setAmount1] = useState('');
  const [date2, setDate2] = useState('');
  const [amount2, setAmount2] = useState('');
  const [notes, setNotes] = useState('');

  const data = useApi(async () => {
    const [plans, invoices] = await Promise.all([
      api.get<{ plans: PlanRow[] }>('/tenant/payment-plans'),
      api.get<{ items: OpenInvoice[] }>('/tenant/invoices?limit=50'),
    ]);
    const open = invoices.items.filter((i) => i.status !== 'PAID' && i.remainingAmountPaisa > 0);
    if (open[0]) {
      setInvoiceId((prev) => prev || open[0].id);
      setAmount1((prev) => prev || String(open[0].remainingAmountPaisa / 100));
    }
    return { plans: plans.plans, open };
  }, []);

  const propose = () =>
    action.run(async () => {
      const installments = [{ dueDate: date1, amountBdt: parseBdt(amount1) }];
      if (date2 && parseBdt(amount2) > 0) installments.push({ dueDate: date2, amountBdt: parseBdt(amount2) });
      await api.post('/tenant/payment-plans', { invoiceId, notes: notes.trim() || undefined, installments });
      setDate1('');
      setDate2('');
      setAmount2('');
      setNotes('');
      data.reload();
      toast('Plan sent to your homeowner.');
      return 'Your plan was sent to your homeowner.';
    });

  if (data.loading && !data.data) return <Loading variant="cards" />;
  const plans = data.data?.plans || [];
  const open = data.data?.open || [];
  const second = date2 !== '' || amount2 !== '';

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <PageHeader title="Payment plans" subtitle="Need more time? Propose dates and your homeowner decides. Reminders pause while a plan is approved." />
      <Feedback notice={action.notice} error={action.error || data.error} />
      {open.length > 0 ? (
        <Card title="Ask for more time" subtitle="Propose one or two dates. Your homeowner approves, declines or asks for new dates.">
          <SelectField
            label="Invoice"
            value={invoiceId}
            options={open.map((i) => ({
              value: i.id,
              label: `${formatPeriod(i.billingPeriod)} · ${formatMoney(i.remainingAmountPaisa)} due`,
              description: i.invoiceNumber,
            }))}
            onChange={(id) => {
              setInvoiceId(id);
              const inv = open.find((i) => i.id === id);
              if (inv) setAmount1(String(inv.remainingAmountPaisa / 100));
            }}
          />
          <Row wrap={false}>
            <Field style={{ flex: 1 }} label="1st date (YYYY-MM-DD)" value={date1} onChangeText={setDate1} placeholder="2026-12-20" />
            <Field style={{ flex: 1 }} label="Amount (BDT)" value={amount1} onChangeText={setAmount1} keyboardType="decimal-pad" />
          </Row>
          <Row wrap={false}>
            <Field style={{ flex: 1 }} label="2nd date (optional)" value={date2} onChangeText={setDate2} placeholder="2026-12-28" />
            <Field style={{ flex: 1 }} label="Amount (BDT)" value={amount2} onChangeText={setAmount2} keyboardType="decimal-pad" />
          </Row>
          <Field label="Message to homeowner (optional)" value={notes} onChangeText={setNotes} multiline />
          {date1 && !isIsoDate(date1) ? <T variant="small">Dates use YYYY-MM-DD, for example 2026-12-20.</T> : null}
          <Button
            style={{ alignSelf: 'flex-start' }}
            label="Send plan"
            loading={action.busy}
            disabled={!invoiceId || !isIsoDate(date1) || !(parseBdt(amount1) > 0) || (second && (!isIsoDate(date2) || !(parseBdt(amount2) > 0)))}
            onPress={propose}
          />
        </Card>
      ) : (
        <Banner tone="success" text="You have no unpaid invoices." />
      )}

      <Section title="My plans">
        {plans.length === 0 ? (
          <Card>
            <EmptyState icon="calendar-outline" title="No payment plans" />
          </Card>
        ) : (
          <Grid columns={2} tabletColumns={1}>
          {plans.map((p) => (
            <Card
              key={p.id}
              title={`${formatPeriod(p.billingPeriod)} · ${formatMoney(p.coveredAmountPaisa)}`}
              subtitle={p.invoiceNumber}
              right={<StatusBadge status={p.status} />}
            >
              {p.installments.map((i) => (
                <Row key={i.id} style={{ justifyContent: 'space-between' }} wrap={false}>
                  <T>{formatDate(i.dueDate)}</T>
                  <Row wrap={false}>
                    <T variant="strong">{formatMoney(i.amountPaisa)}</T>
                    <StatusBadge status={i.status} />
                  </Row>
                </Row>
              ))}
              {p.homeownerNote ? (
                <>
                  <Divider />
                  <T variant="small">Homeowner: {p.homeownerNote}</T>
                </>
              ) : null}
            </Card>
          ))}
          </Grid>
        )}
      </Section>
    </Screen>
  );
}
