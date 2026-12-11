import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, qs } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Cell,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  KeyValue,
  Loading,
  PageHeader,
  Pagination,
  Row,
  Screen,
  SearchInput,
  SelectField,
  StatusBadge,
  T,
  Tabs,
  colors,
  useBreakpoint,
  useConfirm,
  useToast,
} from '@/components/ui';

interface AdminUserRow {
  id: string;
  fullName: string;
  emailMasked: string;
  phoneMasked: string;
  role: 'HOMEOWNER' | 'TENANT';
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  suspendedReason: string | null;
  createdAt: string;
}

interface AdminUserDetail {
  id: string;
  fullName: string;
  emailMasked: string;
  phoneMasked: string;
  role: string;
  status: string;
  suspendedReason: string | null;
  properties: Array<{ id: string; name: string; area: string; units: Array<{ homeId: string; unitCode: string; tenanciesCount: number }> }>;
  tenancies: Array<{ id: string; homeId: string; propertyName: string; unitCode: string; homeownerName: string; status: string; moveInDate: string; moveOutDate: string | null }>;
}

export default function AdminUsers() {
  const [role, setRole] = useState<'ALL' | 'HOMEOWNER' | 'TENANT'>('ALL');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [sortBy, setSortBy] = useState<'createdAt' | 'fullName'>('createdAt');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<AdminUserRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [reason, setReason] = useState('');
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const { isPhone } = useBreakpoint();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const params = { role, status, sortBy, sortDir: sortBy === 'fullName' ? 'asc' : 'desc', limit: 25, q: query || undefined };
  const list = useApi(async () => {
    const res = await api.get<{ items: AdminUserRow[]; nextCursor: string | null }>(`/admin/users${qs(params)}`);
    setItems(res.items);
    setCursor(res.nextCursor);
    return res;
  }, [role, status, sortBy, query]);

  const loadMore = () =>
    action.run(async () => {
      if (!cursor) return;
      const res = await api.get<{ items: AdminUserRow[]; nextCursor: string | null }>(`/admin/users${qs({ ...params, cursor })}`);
      setItems((prev) => [...prev, ...res.items]);
      setCursor(res.nextCursor);
    });

  const inspect = (id: string) =>
    action.run(async () => {
      const res = await api.get<{ user: AdminUserDetail }>(`/admin/users/${id}`);
      setDetail(res.user);
      setReason('');
    });

  const toggle = async (u: AdminUserDetail, kind: 'suspend' | 'reactivate') => {
    const ok = await confirm(
      kind === 'suspend'
        ? {
            title: `Suspend ${u.fullName}?`,
            message: `They are signed out everywhere and Auto-Pay is paused. Reason recorded in the audit log: "${reason.trim()}"`,
            confirmLabel: 'Suspend account',
            tone: 'danger',
          }
        : { title: `Reactivate ${u.fullName}?`, message: `They can sign in again. Reason recorded: "${reason.trim()}"`, confirmLabel: 'Reactivate' },
    );
    if (!ok) return;
    action.run(async () => {
      await api.post(`/admin/users/${u.id}/${kind}`, { reason: reason.trim() });
      setReason('');
      list.reload();
      const res = await api.get<{ user: AdminUserDetail }>(`/admin/users/${u.id}`);
      setDetail(res.user);
      const msg = kind === 'suspend' ? 'Account suspended. Their sessions were signed out and Auto-Pay was paused.' : 'Account reactivated.';
      toast(msg, kind === 'suspend' ? 'info' : 'success');
      return msg;
    });
  };

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader title="Users" subtitle="Find homeowners and tenants, see their homes, and suspend or reactivate accounts with a reason." />
      <Card padded={false}>
        <View style={{ padding: 16, gap: 12 }}>
          <Tabs
            value={role}
            onChange={setRole}
            tabs={[
              { value: 'ALL', label: 'Everyone' },
              { value: 'HOMEOWNER', label: 'Homeowners', icon: 'building' },
              { value: 'TENANT', label: 'Tenants', icon: 'user' },
            ]}
          />
          <Row style={{ gap: 10, alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 240 }}>
              <SearchInput value={q} onChangeText={setQ} placeholder="Name, email, phone or HomeID (BD-…)" />
            </View>
            <View style={{ width: isPhone ? '48%' : 170 }}>
              <SelectField
                compact
                label="Status"
                value={status}
                options={[
                  { value: 'ALL', label: 'Any status' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'SUSPENDED', label: 'Suspended' },
                ]}
                onChange={setStatus}
              />
            </View>
            <View style={{ width: isPhone ? '48%' : 150 }}>
              <SelectField
                compact
                label="Sort"
                value={sortBy}
                options={[
                  { value: 'createdAt', label: 'Newest first' },
                  { value: 'fullName', label: 'Name A–Z' },
                ]}
                onChange={setSortBy}
              />
            </View>
          </Row>
        </View>
        <Feedback error={detail ? null : action.error} />
        {list.loading && !items.length ? (
          <View style={{ padding: 16 }}>
            <Loading variant="table" />
          </View>
        ) : list.error ? (
          <ErrorState text={list.error} onRetry={list.reload} />
        ) : (
          <DataTable
            rows={items}
            keyExtractor={(u) => u.id}
            onRowPress={(u) => inspect(u.id)}
            empty={<EmptyState icon="users" title="No users match" text={query ? 'Try a different name, phone or HomeID.' : undefined} />}
            columns={[
              { key: 'name', title: 'Name', flex: 2, render: (u) => <Cell title={u.fullName} sub={u.emailMasked || u.phoneMasked} /> },
              { key: 'role', title: 'Role', flex: 1, render: (u) => <T variant="small">{u.role === 'HOMEOWNER' ? 'Homeowner' : 'Tenant'}</T> },
              { key: 'phone', title: 'Phone', flex: 1.3, hideOnPhone: true, render: (u) => <T variant="small">{u.phoneMasked || '—'}</T> },
              { key: 'joined', title: 'Joined', flex: 1, render: (u) => <T variant="small">{formatDate(u.createdAt)}</T> },
              { key: 'status', title: 'Status', flex: 1.2, render: (u) => <StatusBadge status={u.status} /> },
            ]}
          />
        )}
        {items.length ? (
          <View style={{ padding: 12 }}>
            <Pagination summary={`${items.length} user(s) shown`} onLoadMore={cursor ? loadMore : undefined} loading={action.busy} />
          </View>
        ) : null}
      </Card>
      <T variant="small" style={{ color: colors.faint, textAlign: 'center' }}>
        Contact details are masked for privacy.
      </T>

      <Drawer
        visible={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.fullName || ''}
        subtitle={detail ? `${detail.role === 'HOMEOWNER' ? 'Homeowner' : 'Tenant'} · ${[detail.emailMasked, detail.phoneMasked].filter(Boolean).join(' · ')}` : undefined}
        footer={
          detail ? (
            detail.status === 'SUSPENDED' ? (
              <Button label="Reactivate account" loading={action.busy} disabled={reason.trim().length < 5} onPress={() => toggle(detail, 'reactivate')} />
            ) : (
              <Button label="Suspend account" variant="danger" loading={action.busy} disabled={reason.trim().length < 5} onPress={() => toggle(detail, 'suspend')} />
            )
          ) : undefined
        }
      >
        {detail ? (
          <>
            <StatusBadge status={detail.status} />
            {detail.suspendedReason ? <Banner tone="warning" title="Suspended" text={detail.suspendedReason} /> : null}
            <Feedback error={action.error} />
            {detail.properties.length ? (
              <Card title="Properties">
                {detail.properties.map((p) => (
                  <KeyValue key={p.id} label={`${p.name} · ${p.area}`} value={`${p.units.length} unit(s)`} />
                ))}
              </Card>
            ) : null}
            {detail.tenancies.length ? (
              <Card title="Tenancies">
                {detail.tenancies.map((t) => (
                  <KeyValue key={t.id} label={`${t.propertyName} · ${t.unitCode} (${t.homeId})`} value={`${t.status.toLowerCase()} · since ${formatDate(t.moveInDate)}`} />
                ))}
              </Card>
            ) : null}
            {detail.properties.length === 0 && detail.tenancies.length === 0 ? <T variant="muted">No homes linked.</T> : null}
            <Banner tone="info" text="Every suspension or reactivation is written to the audit log with your reason." />
            <Field
              label="Reason"
              required
              value={reason}
              onChangeText={setReason}
              hint="At least 5 characters. Recorded in the audit log."
              placeholder={detail.status === 'SUSPENDED' ? 'Verified identity by phone' : 'Repeated payment disputes'}
            />
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
