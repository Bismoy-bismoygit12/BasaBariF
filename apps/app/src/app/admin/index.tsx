import React from 'react';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import {
  Banner,
  Card,
  ErrorState,
  Grid,
  ListItem,
  Loading,
  PageHeader,
  QuickAction,
  QuickActions,
  Screen,
  Section,
  Stat,
  StatGrid,
  StatusBadge,
} from '@/components/ui';

interface AdminSummary {
  homeownerCount: number;
  tenantCount: number;
  activeUsersCount: number;
  suspendedUsersCount: number;
  activeTenanciesCount: number;
  failedPaymentsCount: number;
  failedRemindersCount: number;
  failedJobsCount: number;
}

export default function AdminConsole() {
  const dash = useApi(() => api.get<{ summary: AdminSummary }>('/admin/dashboard'), []);
  const { user } = useSession();
  if (dash.loading && !dash.data) return <Loading variant="dashboard" />;
  if (dash.error && !dash.data) {
    return (
      <Screen>
        <ErrorState text={dash.error} onRetry={dash.reload} />
      </Screen>
    );
  }
  const s = dash.data?.summary;
  const problems = s ? s.failedPaymentsCount + s.failedRemindersCount + s.failedJobsCount : 0;

  return (
    <Screen refreshing={dash.refreshing} onRefresh={dash.refresh}>
      <PageHeader title="Platform console" subtitle={`Signed in as ${user?.fullName || 'administrator'}. Every admin action is written to the audit log.`} />
      {s ? (
        <>
          {problems === 0 ? (
            <Banner tone="success" text="Everything is healthy: no failed payments, reminders or background jobs." />
          ) : (
            <Banner tone="warning" title={`${problems} item(s) need attention`} text="Open Audit & jobs to replay failed jobs or check what went wrong." />
          )}

          <Section title="People">
            <StatGrid>
              <Stat label="Homeowners" value={s.homeownerCount} icon="building" onPress={() => router.push('/admin/users')} />
              <Stat label="Tenants" value={s.tenantCount} icon="user" onPress={() => router.push('/admin/users')} />
              <Stat label="Active tenancies" value={s.activeTenanciesCount} icon="home" />
              <Stat label="Suspended accounts" value={s.suspendedUsersCount} tone={s.suspendedUsersCount > 0 ? 'warn' : 'default'} icon="ban-outline" />
            </StatGrid>
          </Section>

          <Grid columns={2} tabletColumns={1}>
            <Card title="Needs attention" icon="bell" padded>
              <ListItem
                icon="card"
                title="Failed payments"
                subtitle="Gateway attempts that did not complete"
                right={<StatusBadge status={s.failedPaymentsCount ? 'FAILED' : 'SUCCEEDED'} label={s.failedPaymentsCount ? `${s.failedPaymentsCount} failed` : 'None'} />}
                onPress={() => router.push('/admin/audit')}
              />
              <ListItem
                icon="messages"
                title="Failed reminders"
                subtitle="SMS, WhatsApp or email that could not be sent"
                right={<StatusBadge status={s.failedRemindersCount ? 'FAILED' : 'SUCCEEDED'} label={s.failedRemindersCount ? `${s.failedRemindersCount} failed` : 'None'} />}
                onPress={() => router.push('/admin/audit')}
              />
              <ListItem
                icon="server-outline"
                title="Failed background jobs"
                subtitle="Invoice runs, late fees, Auto-Pay"
                right={<StatusBadge status={s.failedJobsCount ? 'FAILED' : 'SUCCEEDED'} label={s.failedJobsCount ? `${s.failedJobsCount} failed` : 'None'} />}
                onPress={() => router.push('/admin/audit')}
              />
            </Card>
            <Card title="Shortcuts" icon="zap">
              <QuickActions columns={2}>
                <QuickAction icon="users" label="Users" hint="Search, suspend" onPress={() => router.push('/admin/users')} />
                <QuickAction icon="edit" label="Content" hint="Draft, publish" onPress={() => router.push('/admin/cms')} />
                <QuickAction icon="mail" label="Email gateway" hint="Provider & test" onPress={() => router.push('/admin/email')} />
                <QuickAction icon="activity" label="Audit & jobs" hint="Logs, replay" onPress={() => router.push('/admin/audit')} />
              </QuickActions>
            </Card>
          </Grid>
        </>
      ) : null}
    </Screen>
  );
}
