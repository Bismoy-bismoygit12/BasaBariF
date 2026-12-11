import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { formatDateTime, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Button,
  Card,
  Cell,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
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
  useBreakpoint,
  useConfirm,
  useToast,
} from '@/components/ui';

interface AuditLogRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  metadataJson: Record<string, unknown> | null;
  createdAt: string;
  actor: { fullName: string; email: string | null } | null;
}

interface WorkerJobRow {
  id: string;
  jobType: string;
  occurrenceKey: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  nextRunAt: string;
  completedAt: string | null;
}

export default function AdminAudit() {
  const [tab, setTab] = useState<'jobs' | 'audit'>('jobs');
  const [jobStatus, setJobStatus] = useState<string>('');
  const [jobType, setJobType] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [query, setQuery] = useState('');
  const [log, setLog] = useState<AuditLogRow | null>(null);
  const data = useApi(
    () => Promise.all([api.get<{ logs: AuditLogRow[] }>('/admin/audit-logs'), api.get<{ jobs: WorkerJobRow[] }>('/admin/worker-jobs')]),
    [],
  );
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const { isPhone } = useBreakpoint();

  const [auditRes, jobRes] = data.data || [null, null];
  const logs = auditRes?.logs || [];
  const jobs = jobRes?.jobs || [];

  const jobTypes = useMemo(() => [...new Set(jobs.map((j) => j.jobType))].sort(), [jobs]);
  const jobStatuses = useMemo(() => [...new Set(jobs.map((j) => j.status))].sort(), [jobs]);
  const actions = useMemo(() => [...new Set(logs.map((l) => l.action))].sort(), [logs]);

  const shownJobs = jobs.filter((j) => (!jobStatus || j.status === jobStatus) && (!jobType || j.jobType === jobType));
  const q = query.trim().toLowerCase();
  const shownLogs = logs.filter(
    (l) =>
      (!actionFilter || l.action === actionFilter) &&
      (!q || `${l.action} ${l.targetType} ${l.targetId} ${l.reason || ''} ${l.actor?.fullName || ''}`.toLowerCase().includes(q)),
  );

  const runBatch = async () => {
    const ok = await confirm({
      title: 'Run due background jobs now?',
      message: 'Jobs that are due (invoice runs, late fees, reminders, Auto-Pay) run straight away instead of waiting for the scheduler.',
      confirmLabel: 'Run now',
    });
    if (!ok) return;
    action.run(async () => {
      const res = await api.post<{ claimed: number; completed: number; failed: number }>('/admin/worker-jobs/run-batch', {});
      data.reload();
      const msg = `Ran ${res.claimed} job(s): ${res.completed} done, ${res.failed} failed.`;
      toast(msg, res.failed ? 'error' : 'success');
      return msg;
    });
  };

  const replay = async (j: WorkerJobRow) => {
    const ok = await confirm({ title: `Run "${humanize(j.jobType)}" again?`, message: `Occurrence ${j.occurrenceKey} is queued to run again.`, confirmLabel: 'Replay job' });
    if (!ok) return;
    action.run(async () => {
      await api.post(`/admin/worker-jobs/${j.id}/replay`, {});
      data.reload();
      toast('Job queued to run again.');
      return 'Job queued to run again.';
    });
  };

  if (data.loading && !data.data) return <Loading variant="table" />;
  if (data.error && !data.data) {
    return (
      <Screen>
        <ErrorState text={data.error} onRetry={data.reload} />
      </Screen>
    );
  }

  const failed = jobs.filter((j) => j.status === 'FAILED' || j.status === 'AMBIGUOUS_RECONCILE').length;

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <PageHeader
        title="Audit & jobs"
        subtitle="Background jobs with replay, and the audit trail of every sensitive action."
        right={tab === 'jobs' ? <Button icon="play-outline" label="Run due jobs" loading={action.busy} onPress={runBatch} /> : undefined}
      />
      <Feedback error={action.error} />
      <StatGrid>
        <Stat label="Jobs" value={jobs.length} icon="server-outline" />
        <Stat label="Failed jobs" value={failed} tone={failed ? 'bad' : 'good'} icon="alert-circle" onPress={() => (setTab('jobs'), setJobStatus('FAILED'))} />
        <Stat label="Audit entries" value={logs.length} icon="shield" onPress={() => setTab('audit')} />
        <Stat label="Action types" value={actions.length} icon="activity" />
      </StatGrid>

      <Card padded={false}>
        <View style={{ padding: 16, gap: 12 }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'jobs', label: 'Background jobs', icon: 'server-outline', count: jobs.length },
              { value: 'audit', label: 'Audit log', icon: 'shield', count: logs.length },
            ]}
          />
          {tab === 'jobs' ? (
            <Row style={{ gap: 10 }}>
              <View style={{ width: isPhone ? '48%' : 220 }}>
                <SelectField compact label="Status" value={jobStatus} options={[{ value: '', label: 'Any status' }, ...jobStatuses.map((s) => ({ value: s, label: humanize(s) }))]} onChange={setJobStatus} />
              </View>
              <View style={{ width: isPhone ? '48%' : 260 }}>
                <SelectField compact label="Job type" value={jobType} options={[{ value: '', label: 'Any job type' }, ...jobTypes.map((s) => ({ value: s, label: humanize(s) }))]} onChange={setJobType} />
              </View>
            </Row>
          ) : (
            <Row style={{ gap: 10, alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 220 }}>
                <SearchInput value={query} onChangeText={setQuery} placeholder="Search actor, target or reason" />
              </View>
              <View style={{ width: isPhone ? '100%' : 260 }}>
                <SelectField compact label="Action" value={actionFilter} options={[{ value: '', label: 'Any action' }, ...actions.map((s) => ({ value: s, label: humanize(s) }))]} onChange={setActionFilter} />
              </View>
            </Row>
          )}
        </View>

        {tab === 'jobs' ? (
          <DataTable
            rows={shownJobs}
            keyExtractor={(j) => j.id}
            empty={<EmptyState icon="activity" title="No jobs match" />}
            columns={[
              { key: 'type', title: 'Job', flex: 2, render: (j) => <Cell title={humanize(j.jobType)} sub={j.occurrenceKey} />, sortValue: (j) => j.jobType },
              { key: 'status', title: 'Status', flex: 1.2, render: (j) => <StatusBadge status={j.status} />, sortValue: (j) => j.status },
              { key: 'attempts', title: 'Attempts', flex: 0.8, hideOnPhone: true, render: (j) => <T variant="small">{`${j.attempts} / ${j.maxAttempts}`}</T> },
              {
                key: 'when',
                title: 'Completed / next run',
                flex: 1.5,
                render: (j) => <T variant="small">{formatDateTime(j.completedAt || j.nextRunAt)}</T>,
                sortValue: (j) => j.completedAt || j.nextRunAt,
              },
              {
                key: 'err',
                title: 'Last error',
                flex: 2,
                hideOnPhone: true,
                render: (j) => (
                  <T variant="small" numberOfLines={2}>
                    {j.lastError || '—'}
                  </T>
                ),
              },
              {
                key: 'act',
                title: '',
                flex: 1,
                align: 'right',
                render: (j) =>
                  j.status === 'FAILED' || j.status === 'AMBIGUOUS_RECONCILE' ? <Button small variant="secondary" icon="refresh" label="Replay" onPress={() => replay(j)} /> : null,
              },
            ]}
          />
        ) : (
          <DataTable
            rows={shownLogs}
            keyExtractor={(l) => l.id}
            onRowPress={setLog}
            empty={<EmptyState icon="shield" title="No audit entries match" />}
            columns={[
              { key: 'when', title: 'When', flex: 1.4, render: (l) => <T variant="small">{formatDateTime(l.createdAt)}</T>, sortValue: (l) => l.createdAt },
              { key: 'action', title: 'Action', flex: 1.8, render: (l) => <Cell title={humanize(l.action)} sub={humanize(l.targetType)} />, sortValue: (l) => l.action },
              { key: 'actor', title: 'By', flex: 1.4, render: (l) => <T variant="small">{l.actor?.fullName || 'System'}</T>, sortValue: (l) => l.actor?.fullName || '' },
              {
                key: 'reason',
                title: 'Reason',
                flex: 2,
                hideOnPhone: true,
                render: (l) => (
                  <T variant="small" numberOfLines={1}>
                    {l.reason || '—'}
                  </T>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Drawer visible={Boolean(log)} onClose={() => setLog(null)} title={log ? humanize(log.action) : ''} subtitle={log ? formatDateTime(log.createdAt) : undefined}>
        {log ? (
          <>
            <Card>
              <KeyValue label="By" value={log.actor?.fullName || 'System'} />
              <KeyValue label="Target" value={humanize(log.targetType)} />
              <KeyValue label="Target ID" value={log.targetId} />
              {log.reason ? <KeyValue label="Reason" value={log.reason} /> : null}
            </Card>
            {log.metadataJson && Object.keys(log.metadataJson).length > 0 ? (
              <Card title="Details">
                <T variant="mono" selectable>
                  {JSON.stringify(log.metadataJson, null, 2)}
                </T>
              </Card>
            ) : null}
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
