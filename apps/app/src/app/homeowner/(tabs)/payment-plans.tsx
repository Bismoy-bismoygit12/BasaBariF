import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { formatDate, formatMoney, formatPeriod } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  Grid,
  KeyValue,
  Loading,
  PageHeader,
  Row,
  Screen,
  StatusBadge,
  T,
  Tabs,
  palette,
  useConfirm,
  useToast,
} from '@/components/ui';

interface PlanRow {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  invoiceRemainingPaisa: number;
  homeId: string;
  tenantName: string;
  status: string;
  coveredAmountPaisa: number;
  notes: string | null;
  homeownerNote: string | null;
  installments: Array<{ id: string; installmentNo: number; dueDate: string; amountPaisa: number; paidPaisa: number; status: string }>;
}

type Decision = 'APPROVE' | 'DECLINE' | 'REQUEST_REVISION';
type Filter = 'PROPOSED' | 'APPROVED' | 'ALL';
const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');

export default function HomeownerPaymentPlans() {
  const [filter, setFilter] = useState<Filter>('PROPOSED');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const list = useApi(() => api.get<{ plans: PlanRow[] }>('/homeowner/payment-plans'), []);
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();

  const decide = async (p: PlanRow, decision: Decision) => {
    const copy = {
      APPROVE: { title: `Approve ${p.tenantName}'s plan?`, message: 'Reminders for this invoice pause and follow the agreed dates instead.', confirmLabel: 'Approve plan' },
      REQUEST_REVISION: { title: 'Ask for new dates?', message: `${p.tenantName} will be asked to propose different dates. Your note goes with it.`, confirmLabel: 'Ask for new dates' },
      DECLINE: { title: 'Decline this plan?', message: 'The full balance stays due and normal reminders continue.', confirmLabel: 'Decline plan', tone: 'danger' as const },
    }[decision];
    const ok = await confirm(copy);
    if (!ok) return;
    action.run(async () => {
      const defaultNote =
        decision === 'APPROVE' ? 'Approved. Reminders will follow the agreed dates.' : decision === 'REQUEST_REVISION' ? 'Please propose different dates.' : 'Declined.';
      await api.post(`/homeowner/payment-plans/${p.id}/decide`, { decision, homeownerNote: notes[p.id]?.trim() || defaultNote });
      list.reload();
      const msg = decision === 'APPROVE' ? 'Plan approved.' : decision === 'DECLINE' ? 'Plan declined.' : 'Asked the tenant for new dates.';
      toast(msg);
      return msg;
    });
  };

  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }
  const allPlans = list.data?.plans || [];
  const count = (s: Filter) => (s === 'ALL' ? allPlans.length : allPlans.filter((p) => p.status === s).length);
  const plans = allPlans.filter((p) => filter === 'ALL' || p.status === filter);

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader title="Payment plans" subtitle="Promise-to-Pay requests from tenants who need more time. You approve, decline or ask for new dates." />
      <Tabs
        value={filter}
        onChange={setFilter}
        tabs={[
          { value: 'PROPOSED', label: 'Waiting for you', count: count('PROPOSED') },
          { value: 'APPROVED', label: 'Approved', count: count('APPROVED') },
          { value: 'ALL', label: 'All', count: count('ALL') },
        ]}
      />
      <Feedback error={action.error} />
      {plans.length === 0 ? (
        <Card>
          <EmptyState icon="calendar-clock" title="No payment plans here" text="Tenants can propose dates when they need more time to pay." />
        </Card>
      ) : (
        <Grid columns={2} tabletColumns={1}>
          {plans.map((p) => {
            const paid = p.installments.reduce((n, i) => n + i.paidPaisa, 0);
            return (
              <Card key={p.id} title={p.tenantName} subtitle={`${p.invoiceNumber} · ${formatPeriod(p.billingPeriod)} · ${p.homeId}`} right={<StatusBadge status={p.status} />}>
                <Row style={{ gap: 24 }}>
                  <View>
                    <T variant="small">Plan covers</T>
                    <T variant="strong">{taka(p.coveredAmountPaisa)}</T>
                  </View>
                  <View>
                    <T variant="small">Invoice still due</T>
                    <T variant="strong">{taka(p.invoiceRemainingPaisa)}</T>
                  </View>
                  <View>
                    <T variant="small">Paid so far</T>
                    <T variant="strong">{taka(paid)}</T>
                  </View>
                </Row>
                {p.notes ? <Banner tone="info" text={`Tenant: ${p.notes}`} /> : null}
                <View style={{ borderWidth: 1, borderColor: palette.border, borderRadius: 12, overflow: 'hidden' }}>
                  {p.installments.map((i, idx) => (
                    <Row
                      key={i.id}
                      wrap={false}
                      style={{ justifyContent: 'space-between', padding: 12, borderTopWidth: idx ? 1 : 0, borderTopColor: palette.border, alignItems: 'center' }}
                    >
                      <T>
                        Instalment {i.installmentNo} · {formatDate(i.dueDate)}
                      </T>
                      <Row wrap={false} style={{ gap: 8, alignItems: 'center' }}>
                        <T variant="strong">{taka(i.amountPaisa)}</T>
                        <StatusBadge status={i.status} />
                      </Row>
                    </Row>
                  ))}
                </View>
                {p.homeownerNote ? <KeyValue label="Your note" value={p.homeownerNote} /> : null}
                {p.status === 'PROPOSED' ? (
                  <>
                    <Field label="Note to tenant (optional)" value={notes[p.id] || ''} onChangeText={(v) => setNotes((prev) => ({ ...prev, [p.id]: v }))} />
                    <Row style={{ gap: 8 }}>
                      <Button small label="Approve" icon="checkmark" loading={action.busy} onPress={() => decide(p, 'APPROVE')} />
                      <Button small variant="secondary" label="Ask for new dates" onPress={() => decide(p, 'REQUEST_REVISION')} />
                      <Button small variant="outline" label="Decline" onPress={() => decide(p, 'DECLINE')} />
                    </Row>
                  </>
                ) : null}
              </Card>
            );
          })}
        </Grid>
      )}
    </Screen>
  );
}
