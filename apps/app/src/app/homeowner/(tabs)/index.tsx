import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { getDhakaBillingPeriod } from '@bashabari/shared/constants';
import { api, qs } from '@/lib/api';
import { formatDate, formatMoney, formatPeriod, shiftPeriod, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import {
  Banner,
  BarChart,
  Button,
  Card,
  Cell,
  ChartContainer,
  DataTable,
  EmptyState,
  ErrorState,
  Feedback,
  Grid,
  KeyValue,
  ListItem,
  Loading,
  PageHeader,
  HeroCard,
  CountUpMoney,
  FloatingSummary,
  RingingBell,
  ProgressBar,
  QuickAction,
  QuickActions,
  Row,
  Screen,
  Section,
  SelectField,
  ShareBars,
  Stat,
  StatGrid,
  StatusBadge,
  T,
  palette,
  useBreakpoint,
  useConfirm,
  useToast,
} from '@/components/ui';
import { MonthPicker } from '@/components/MonthPicker';

interface Summary {
  invoiceCount: number;
  expectedTotalPaisa: number;
  confirmedForPeriodPaisa: number;
  outstandingBalancePaisa: number;
  collectedByPaymentDatePaisa: number;
  expectedRentPaisa: number;
  expectedServiceChargePaisa: number;
  openingArrearsPaisa: number;
  pendingProofsCount: number;
  pendingPtpCount: number;
}

interface DashboardData {
  billingPeriod: string;
  summary: Summary;
  overdueList: Array<{
    invoiceId: string;
    invoiceNumber: string;
    billingPeriod: string;
    homeId: string;
    propertyName: string;
    unitCode: string;
    tenantName: string;
    remainingAmountPaisa: number;
    dueAt: string;
    lastReminderAt: string | null;
    activePtpSummary: string | null;
  }>;
}

interface PropertyOption {
  id: string;
  name: string;
  units: Array<{ id: string }>;
}

interface PaymentRow {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  homeId: string;
  tenantName: string;
  method: string;
  amountPaisa: number;
  paidDate: string;
}

const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const HISTORY = 6;
const waiting = (n: number) => (n > 0 ? `${n} waiting` : 'None');

export default function HomeownerDashboard() {
  const [month, setMonth] = useState(getDhakaBillingPeriod());
  const [propertyId, setPropertyId] = useState<string>('');
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const { user } = useSession();
  const { isPhone, isDesktop } = useBreakpoint();
  const firstName = (user?.fullName || '').split(' ')[0];

  const dash = useApi(
    () =>
      Promise.all([
        api.get<DashboardData>(`/homeowner/dashboard${qs({ month, propertyId })}`),
        api.get<{ properties: PropertyOption[] }>('/homeowner/properties'),
        api.get<{ items: PaymentRow[] }>('/homeowner/payments'),
      ]),
    [month, propertyId],
  );

  // Collection trend: one real dashboard call per month, because the API has no multi-month endpoint.
  const history = useApi(
    () =>
      Promise.all(
        Array.from({ length: HISTORY }, (_, i) => shiftPeriod(month, i - (HISTORY - 1))).map((m) =>
          api
            .get<DashboardData>(`/homeowner/dashboard${qs({ month: m, propertyId })}`)
            .then((d) => ({ month: m, expected: d.summary.expectedTotalPaisa, collected: d.summary.confirmedForPeriodPaisa })),
        ),
      ),
    [month, propertyId],
  );

  if (dash.loading && !dash.data) return <Loading variant="dashboard" />;
  if (dash.error && !dash.data) {
    return (
      <Screen>
        <ErrorState text={dash.error} onRetry={dash.reload} />
      </Screen>
    );
  }
  const [data, props, pays] = dash.data || [null, null, null];
  const s = data?.summary;
  const properties = props?.properties || [];
  const scoped = propertyId ? properties.filter((p) => p.id === propertyId) : properties;
  const unitCount = scoped.reduce((n, p) => n + p.units.length, 0);
  const ratio = s && s.expectedTotalPaisa > 0 ? s.confirmedForPeriodPaisa / s.expectedTotalPaisa : 0;
  const recent = (pays?.items || []).slice(0, 6);
  const overdue = data?.overdueList || [];

  const sendReminder = async (invoiceId: string, tenant: string) => {
    const ok = await confirm({
      title: 'Send a WhatsApp reminder?',
      message: `${tenant} will get a reminder with a secure pay link for the unpaid balance.`,
      confirmLabel: 'Send reminder',
    });
    if (!ok) return;
    action.run(async () => {
      const res = await api.post<{ skipped: boolean; deliveryStatus?: string }>('/homeowner/reminders/send', {
        invoiceId,
        channel: 'WHATSAPP',
      });
      dash.reload();
      const msg = res.skipped ? 'Already paid, so no reminder was sent.' : `Reminder ${humanize(res.deliveryStatus || 'queued').toLowerCase()}.`;
      toast(msg, res.skipped ? 'info' : 'success');
      return msg;
    });
  };

  const filters = (
    <Row style={{ gap: 10, alignItems: 'center' }}>
      <MonthPicker value={month} onChange={setMonth} compact />
      {properties.length > 1 ? (
        <View style={{ minWidth: 200 }}>
          <SelectField
            compact
            label="Property"
            value={propertyId}
            options={[{ value: '', label: 'All properties' }, ...properties.map((p) => ({ value: p.id, label: p.name }))]}
            onChange={setPropertyId}
          />
        </View>
      ) : null}
    </Row>
  );

  return (
    <Screen
      refreshing={dash.refreshing}
      onRefresh={() => {
        dash.refresh();
        history.reload();
      }}
    >
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : 'Overview'}
        subtitle={`Rent collection for ${formatPeriod(data?.billingPeriod || month)}`}
        right={isPhone ? undefined : filters}
      />
      {isPhone ? filters : null}

      <Feedback error={action.error || (dash.data ? dash.error : null)} />

      {properties.length === 0 ? (
        <Card>
          <EmptyState
            icon="building"
            title="Add your first property"
            text="Create a property and its units, then invite tenants by email. Every unit gets a permanent HomeID."
            action={<Button label="Add property" icon="add" onPress={() => router.push('/homeowner/properties')} />}
          />
        </Card>
      ) : null}

      {s ? (
        <>
          <HeroCard
            overlap
            eyebrow={`Collected in ${formatPeriod(data?.billingPeriod || month)}`}
            title={<CountUpMoney paisa={s.confirmedForPeriodPaisa} />}
            subtitle={`of ${taka(s.expectedTotalPaisa)} expected · ${taka(s.collectedByPaymentDatePaisa)} received by payment date`}
            chip={`${Math.round(ratio * 100)}% collected`}
            right={<RingingBell count={overdue.length} />}
          />
          <FloatingSummary
            ratio={ratio}
            items={[
              { label: 'Invoices', value: String(s.invoiceCount) },
              { label: 'Still due', value: taka(s.outstandingBalancePaisa), tone: s.outstandingBalancePaisa > 0 ? 'bad' : 'good' },
              { label: 'Overdue', value: String(overdue.length), tone: overdue.length ? 'bad' : 'good' },
            ]}
          />
          <StatGrid columns={3}>
            <Stat label="Expected rent" value={taka(s.expectedTotalPaisa)} hint={`${s.invoiceCount} invoice${s.invoiceCount === 1 ? '' : 's'} this month`} icon="receipt" />
            <Stat label="Collected" value={taka(s.confirmedForPeriodPaisa)} hint={`${Math.round(ratio * 100)}% of expected`} tone="good" icon="wallet" />
            <Stat
              label="Outstanding"
              value={taka(s.outstandingBalancePaisa)}
              hint={s.outstandingBalancePaisa > 0 ? 'Still to collect' : 'Nothing outstanding'}
              tone={s.outstandingBalancePaisa > 0 ? 'bad' : 'good'}
              icon="alert-circle"
              onPress={() => router.push('/homeowner/invoices')}
            />
            <Stat
              label="Opening arrears"
              value={taka(s.openingArrearsPaisa)}
              hint="Carried in from earlier months"
              tone={s.openingArrearsPaisa > 0 ? 'warn' : 'default'}
              icon="hourglass"
            />
            <Stat label="Properties" value={scoped.length} hint={propertyId ? 'Filtered' : 'All properties'} icon="building" onPress={() => router.push('/homeowner/properties')} />
            <Stat label="Units" value={unitCount} hint="Each with a permanent HomeID" icon="home" onPress={() => router.push('/homeowner/properties')} />
          </StatGrid>


          <Grid columns={2} tabletColumns={1}>
            <ChartContainer
              title="Monthly collection"
              subtitle={`Last ${HISTORY} months, from your invoices`}
              legend={[
                { label: 'Expected', color: palette.mintBorder },
                { label: 'Collected', color: palette.primary },
              ]}
            >
              {history.loading && !history.data ? (
                <Loading variant="cards" />
              ) : history.error ? (
                <ErrorState text={history.error} onRetry={history.reload} />
              ) : (
                <BarChart
                  height={170}
                  format={taka}
                  series={[
                    { label: 'Expected', color: palette.mintBorder },
                    { label: 'Collected', color: palette.primary },
                  ]}
                  data={(history.data || []).map((h) => ({ label: formatPeriod(h.month).slice(0, 3), values: [h.expected, h.collected] }))}
                />
              )}
            </ChartContainer>
            <ChartContainer title="Rent vs service charge" subtitle={formatPeriod(data!.billingPeriod)}>
              <ShareBars
                format={taka}
                items={[
                  { label: 'Rent', value: s.expectedRentPaisa, color: palette.primary },
                  { label: 'Service charge', value: s.expectedServiceChargePaisa, color: palette.info },
                  ...(s.openingArrearsPaisa > 0 ? [{ label: 'Opening arrears', value: s.openingArrearsPaisa, color: palette.warning }] : []),
                ]}
              />
              <KeyValue label="Total expected" value={taka(s.expectedTotalPaisa)} strong />
            </ChartContainer>
          </Grid>

          <Grid columns={isDesktop ? 2 : 1}>
            <Card title="Needs your attention" icon="bell">
              <ListItem
                icon="file"
                title="Payment proofs to verify"
                subtitle={s.pendingProofsCount ? 'Tenants uploaded bKash or bank proof' : 'Nothing waiting'}
                right={<StatusBadge status={s.pendingProofsCount ? 'PENDING' : 'CONFIRMED'} label={waiting(s.pendingProofsCount)} />}
                onPress={() => router.push('/homeowner/payments')}
              />
              <ListItem
                icon="calendar-clock"
                title="Payment plans to decide"
                subtitle={s.pendingPtpCount ? 'Promise-to-Pay requests' : 'Nothing waiting'}
                right={<StatusBadge status={s.pendingPtpCount ? 'PENDING' : 'CONFIRMED'} label={waiting(s.pendingPtpCount)} />}
                onPress={() => router.push('/homeowner/payment-plans')}
              />
              <ListItem
                icon="alert-circle"
                title="Overdue invoices"
                subtitle={overdue.length ? 'Past their due date' : 'Everyone is up to date'}
                right={<StatusBadge status={overdue.length ? 'OVERDUE' : 'PAID'} label={overdue.length ? `${overdue.length} overdue` : 'None'} />}
                onPress={() => router.push('/homeowner/invoices')}
              />
            </Card>
            <Card title="Quick actions" icon="zap">
              <QuickActions columns={isDesktop ? 2 : 3}>
                <QuickAction icon="building" label="Add property" onPress={() => router.push('/homeowner/properties')} />
                <QuickAction icon="receipt" label="Generate invoices" onPress={() => router.push('/homeowner/invoices')} />
                <QuickAction icon="logo-whatsapp" label="Send reminder" onPress={() => router.push('/homeowner/invoices')} />
                <QuickAction icon="check-circle" label="Verify payment" onPress={() => router.push('/homeowner/payments')} />
                <QuickAction icon="users" label="Invite tenant" onPress={() => router.push('/homeowner/properties')} />
                <QuickAction icon="chart" label="View reports" onPress={() => router.push('/homeowner/reports')} />
              </QuickActions>
            </Card>
          </Grid>

          <Section
            title="Recent transactions"
            right={<Button small variant="ghost" label="All payments" iconRight="chevron-forward" onPress={() => router.push('/homeowner/payments')} />}
          >
            <Card padded={false}>
              <DataTable
                rows={recent}
                keyExtractor={(r) => r.id}
                empty={<EmptyState icon="wallet" title="No payments yet" text="Confirmed payments will appear here." />}
                columns={[
                  { key: 'tenant', title: 'Tenant', flex: 2, render: (r) => <Cell title={r.tenantName} sub={r.homeId} />, sortValue: (r) => r.tenantName },
                  { key: 'invoice', title: 'Invoice', flex: 2.4, hideOnPhone: true, render: (r) => <Cell title={r.invoiceNumber} sub={formatPeriod(r.billingPeriod)} /> },
                  { key: 'method', title: 'Method', flex: 1, render: (r) => <T variant="small">{humanize(r.method)}</T> },
                  { key: 'date', title: 'Date', flex: 1, render: (r) => <T variant="small">{formatDate(r.paidDate)}</T>, sortValue: (r) => r.paidDate },
                  { key: 'amount', title: 'Amount', flex: 1, align: 'right', render: (r) => <Cell strong title={taka(r.amountPaisa)} />, sortValue: (r) => r.amountPaisa },
                ]}
              />
            </Card>
          </Section>

          <Section title={`Overdue (${overdue.length})`}>
            {overdue.length === 0 ? (
              <Banner tone="success" text="No overdue invoices. Everyone is up to date." />
            ) : (
              <Card padded={false}>
                <DataTable
                  rows={overdue}
                  keyExtractor={(o) => o.invoiceId}
                  columns={[
                    {
                      key: 'tenant',
                      title: 'Tenant',
                      flex: 2,
                      render: (o) => <Cell title={o.tenantName} sub={`${o.propertyName} · Unit ${o.unitCode} · ${o.homeId}`} />,
                      sortValue: (o) => o.tenantName,
                    },
                    {
                      key: 'due',
                      title: 'Due',
                      flex: 1.4,
                      render: (o) => (
                        <View style={{ gap: 4, alignItems: 'flex-start' }}>
                          <T variant="small">{formatDate(o.dueAt)}</T>
                          {o.activePtpSummary ? <StatusBadge status="APPROVED" label="On a plan" /> : <StatusBadge status="OVERDUE" />}
                        </View>
                      ),
                      sortValue: (o) => o.dueAt,
                    },
                    {
                      key: 'reminded',
                      title: 'Last reminder',
                      flex: 1.2,
                      hideOnPhone: true,
                      render: (o) => <T variant="small">{o.lastReminderAt ? formatDate(o.lastReminderAt) : 'Never'}</T>,
                    },
                    {
                      key: 'amount',
                      title: 'Remaining',
                      flex: 1,
                      align: 'right',
                      render: (o) => <Cell strong title={taka(o.remainingAmountPaisa)} />,
                      sortValue: (o) => o.remainingAmountPaisa,
                    },
                    {
                      key: 'act',
                      title: '',
                      flex: 1.2,
                      align: 'right',
                      render: (o) => (
                        <Button small variant="secondary" icon="logo-whatsapp" label="Remind" loading={action.busy} onPress={() => sendReminder(o.invoiceId, o.tenantName)} />
                      ),
                    },
                  ]}
                />
              </Card>
            )}
          </Section>
          <Text style={{ color: palette.faint, fontSize: 12, textAlign: 'center' }}>
            Figures come from your invoices and confirmed payments. Dates are Asia/Dhaka.
          </Text>
        </>
      ) : null}
    </Screen>
  );
}
