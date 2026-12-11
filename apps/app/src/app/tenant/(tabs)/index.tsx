import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSession } from '@/lib/session';
import { api } from '@/lib/api';
import { formatDate, formatMoney, formatPeriod, formatPlanSummary } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  CountUpMoney,
  FloatingSummary,
  RingingBell,
  Card,
  EmptyState,
  ErrorState,
  Grid,
  HeroCard,
  KeyValue,
  ListItem,
  Loading,
  QuickAction,
  QuickActions,
  Row,
  Screen,
  Section,
  StatusBadge,
  T,
  palette,
} from '@/components/ui';
import { font } from '@/components/theme';

interface TenantDashboard {
  tenancy: {
    id: string;
    status: string;
    homeId: string;
    propertyName: string;
    unitCode: string;
    homeownerName: string;
    monthlyRentPaisa: number;
    fixedServiceChargePaisa: number;
    securityDepositPaisa: number;
    advanceRentPaisa: number;
    dueDay: number;
    autopay: Array<{
      id: string;
      provider: string;
      status: string;
      authorizedMaxPaisa: number;
      scheduleDay: number;
      nextAttemptAt: string | null;
      lastFailureReason: string | null;
    }>;
  } | null;
  pendingInvoices: Array<{
    id: string;
    invoiceNumber: string;
    billingPeriod: string;
    status: string;
    remainingAmountPaisa: number;
    dueAt: string;
    activePtpSummary: string | null;
  }>;
  openMaintenanceCount: number;
}

const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export default function TenantHome() {
  const dash = useApi(() => api.get<TenantDashboard>('/tenant/dashboard'), []);
  const { user } = useSession();
  const firstName = (user?.fullName || '').split(' ')[0];
  if (dash.loading && !dash.data) return <Loading variant="dashboard" />;
  if (dash.error && !dash.data) {
    return (
      <Screen>
        <ErrorState text={dash.error} onRetry={dash.reload} />
      </Screen>
    );
  }
  const d = dash.data;
  const t = d?.tenancy;
  const stoppedAutoPay = t?.autopay.find((m) => m.status === 'EXHAUSTED' || m.status === 'REQUIRES_REAUTHORIZATION');
  const retryingAutoPay = t?.autopay.find((m) => m.status === 'RETRYING');
  const activeAutoPay = t?.autopay.find((m) => m.status === 'ACTIVE');
  const pending = d?.pendingInvoices || [];
  const totalDue = pending.reduce((sum, i) => sum + i.remainingAmountPaisa, 0);
  const nextDue = [...pending].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  const overdue = nextDue ? new Date(nextDue.dueAt) < new Date() : false;

  return (
    <Screen refreshing={dash.refreshing} onRefresh={dash.refresh}>
      <HeroCard
        overlap
        eyebrow={`${greeting()}${firstName ? `, ${firstName}` : ''}`}
        title={totalDue > 0 ? <CountUpMoney paisa={totalDue} /> : 'You are all paid up.'}
        subtitle={totalDue > 0 ? (nextDue ? `${overdue ? 'Was due' : 'Due'} ${formatDate(nextDue.dueAt)}` : 'to pay now') : 'Thank you! Nothing is due right now.'}
        chip={totalDue > 0 ? `${pending.length} open bill${pending.length === 1 ? '' : 's'}` : undefined}
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="Messages" onPress={() => router.push('/tenant/notifications')}>
            <RingingBell count={pending.length} />
          </Pressable>
        }
      >
        <Row style={{ gap: 8 }}>
          {totalDue > 0 ? <Button label="Pay rent" icon="card" variant="light" onPress={() => router.push('/tenant/invoices')} /> : null}
          <Button label="Receipts" icon="receipt" variant="glass" onPress={() => router.push('/tenant/payments')} />
        </Row>
      </HeroCard>
      {t ? (
        <FloatingSummary
          items={[
            { label: 'Monthly rent', value: taka(t.monthlyRentPaisa + t.fixedServiceChargePaisa) },
            { label: 'Still due', value: taka(totalDue), tone: totalDue > 0 ? 'bad' : 'good' },
            { label: 'Auto-Pay', value: activeAutoPay ? 'On' : 'Off', tone: activeAutoPay ? 'good' : undefined },
          ]}
        />
      ) : null}

      <QuickActions>
        <QuickAction icon="card" label="Pay rent" onPress={() => router.push('/tenant/invoices')} />
        <QuickAction icon="receipt" label="Receipts" onPress={() => router.push('/tenant/payments')} />
        <QuickAction icon="wrench" label="Repairs" onPress={() => router.push('/tenant/maintenance')} />
        <QuickAction icon="calendar-clock" label="More time" onPress={() => router.push('/tenant/payment-plans')} />
        <QuickAction icon="bell" label="Messages" onPress={() => router.push('/tenant/notifications')} />
      </QuickActions>

      {!t ? (
        <Card>
          <EmptyState icon="home" title="No active home yet" text="When your homeowner invites you, open the link in the email to join your home." />
        </Card>
      ) : (
        <>
          {stoppedAutoPay ? (
            <Banner
              tone="error"
              title={`Auto-Pay stopped (${stoppedAutoPay.provider.toUpperCase()})`}
              text={`${stoppedAutoPay.lastFailureReason || 'Automatic payments stopped after several failed tries.'} Please pay manually or propose a date.`}
            >
              <Row style={{ marginTop: 8, gap: 8 }}>
                <Button small label="Pay now" onPress={() => router.push('/tenant/invoices')} />
                <Button small variant="secondary" label="Propose a date" onPress={() => router.push('/tenant/payment-plans')} />
              </Row>
            </Banner>
          ) : retryingAutoPay ? (
            <Banner
              tone="warning"
              title="Auto-Pay will try again"
              text={`${retryingAutoPay.lastFailureReason || 'The last automatic payment failed.'}${retryingAutoPay.nextAttemptAt ? ` Next try ${formatDate(retryingAutoPay.nextAttemptAt)}.` : ''}`}
            />
          ) : null}

          <Grid columns={2} tabletColumns={1}>
            <Card icon="home" title={`${t.propertyName} · Unit ${t.unitCode}`} subtitle={`HomeID ${t.homeId} · Homeowner ${t.homeownerName}`}>
              <Row style={{ gap: 24 }}>
                <View>
                  <T variant="small">Monthly rent</T>
                  <Text style={{ fontSize: 20, color: palette.ink, ...font('700') }}>{taka(t.monthlyRentPaisa)}</Text>
                </View>
                <View>
                  <T variant="small">Service charge</T>
                  <Text style={{ fontSize: 20, color: palette.ink, ...font('700') }}>{taka(t.fixedServiceChargePaisa)}</Text>
                </View>
              </Row>
              <KeyValue label="Due every month on day" value={String(t.dueDay)} />
              <KeyValue label="Security deposit" value={taka(t.securityDepositPaisa)} />
              <KeyValue
                label="Auto-Pay"
                value={activeAutoPay ? `${activeAutoPay.provider.toUpperCase()} on day ${activeAutoPay.scheduleDay}` : 'Off'}
              />
            </Card>
            <Card icon="bell" title="For you">
              <ListItem
                icon="receipt"
                title="Open invoices"
                subtitle={pending.length ? `${taka(totalDue)} to pay` : 'Nothing due'}
                right={<StatusBadge status={pending.length ? (overdue ? 'OVERDUE' : 'DUE') : 'PAID'} label={pending.length ? `${pending.length} open` : 'Paid up'} />}
                onPress={() => router.push('/tenant/invoices')}
              />
              <ListItem
                icon="wrench"
                title="Repair requests"
                subtitle={d!.openMaintenanceCount ? 'Being looked at' : 'No open requests'}
                right={<StatusBadge status={d!.openMaintenanceCount ? 'IN_PROGRESS' : 'RESOLVED'} label={d!.openMaintenanceCount ? `${d!.openMaintenanceCount} open` : 'None'} />}
                onPress={() => router.push('/tenant/maintenance')}
              />
              <ListItem icon="settings" title="Auto-Pay & settings" subtitle="Language, bKash Auto-Pay, motion" onPress={() => router.push('/tenant/settings')} />
            </Card>
          </Grid>

          {pending.length > 0 ? (
            <Section title="Open invoices">
              <Card padded={false}>
                {pending.map((inv) => (
                  <ListItem
                    key={inv.id}
                    icon="receipt"
                    title={`${formatPeriod(inv.billingPeriod)} · ${taka(inv.remainingAmountPaisa)}`}
                    subtitle={`${inv.invoiceNumber} · due ${formatDate(inv.dueAt)}${inv.activePtpSummary ? ` · plan: ${formatPlanSummary(inv.activePtpSummary)}` : ''}`}
                    right={<StatusBadge status={new Date(inv.dueAt) < new Date() ? 'OVERDUE' : inv.status} />}
                    onPress={() => router.push('/tenant/invoices')}
                  />
                ))}
              </Card>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
