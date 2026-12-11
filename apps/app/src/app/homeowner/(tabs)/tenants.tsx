import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { formatDate, formatMoney, humanize } from '@/lib/format';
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
  StatusBadge,
  T,
  Tabs,
  useConfirm,
  useToast,
} from '@/components/ui';

interface TenancyRow {
  id: string;
  homeId: string;
  unitCode: string;
  propertyName: string;
  status: string;
  monthlyRentPaisa: number;
  fixedServiceChargePaisa: number;
  securityDepositPaisa: number;
  openingArrearsPaisa: number;
  moveInDate: string;
  moveOutDate: string | null;
  tenant: { id: string; fullName: string; email: string | null; phoneNormalized: string | null; status?: string } | null;
}

interface Member {
  userId: string;
  role: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  joinedAt: string;
}

interface PendingInvite {
  id: string;
  method: string;
  inviteeName: string;
  inviteeEmail: string | null;
  inviteePhone: string | null;
  expiresAt: string;
  createdAt: string;
}

interface PropertyRow {
  id: string;
  name: string;
  units: Array<{
    id: string;
    homeId: string;
    unitCode: string;
    activeTenancy: { id: string; status: string; members: Member[] } | null;
    pendingInvites: PendingInvite[];
  }>;
}

type TabKey = 'CURRENT' | 'PREVIOUS' | 'ROOMMATES' | 'INVITES';
const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');

export default function HomeownerTenants() {
  const [tab, setTab] = useState<TabKey>('CURRENT');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<TenancyRow | null>(null);
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();

  const data = useApi(
    () =>
      Promise.all([
        api.get<{ tenancies: TenancyRow[] }>('/homeowner/tenants?status=ALL'),
        api.get<{ properties: PropertyRow[] }>('/homeowner/properties'),
      ]),
    [],
  );

  const [tenRes, propRes] = data.data || [null, null];
  const all = tenRes?.tenancies || [];
  const current = all.filter((t) => t.status === 'ACTIVE' || t.status === 'INVITED');
  const previous = all.filter((t) => t.status !== 'ACTIVE' && t.status !== 'INVITED');

  const roommates = useMemo(
    () =>
      (propRes?.properties || []).flatMap((p) =>
        p.units.flatMap((u) =>
          (u.activeTenancy?.members || []).map((m) => ({ ...m, key: `${u.id}-${m.userId}`, homeId: u.homeId, unitCode: u.unitCode, propertyName: p.name })),
        ),
      ),
    [propRes],
  );
  const invites = useMemo(
    () =>
      (propRes?.properties || []).flatMap((p) =>
        p.units.flatMap((u) => u.pendingInvites.map((i) => ({ ...i, homeId: u.homeId, unitCode: u.unitCode, propertyName: p.name }))),
      ),
    [propRes],
  );

  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);

  const inviteAction = async (inv: PendingInvite & { homeId: string }, kind: 'revoke' | 'reissue') => {
    const ok = await confirm(
      kind === 'revoke'
        ? { title: 'Cancel this invitation?', message: `The link sent to ${inv.inviteeName} stops working straight away.`, confirmLabel: 'Cancel invitation', tone: 'danger' }
        : { title: 'Send a fresh invitation?', message: `The old link stops working and ${inv.inviteeName} gets a new one.`, confirmLabel: 'Reissue' },
    );
    if (!ok) return;
    action.run(async () => {
      await api.post(`/homeowner/invitations/${inv.id}/${kind}`, {});
      data.reload();
      const msg = kind === 'revoke' ? 'Invitation cancelled.' : 'A new invitation was issued.';
      toast(msg);
      return msg;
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

  const tenancyColumns = [
    {
      key: 'tenant',
      title: 'Tenant',
      flex: 2,
      render: (t: TenancyRow) => <Cell title={t.tenant?.fullName || 'Invited tenant'} sub={t.tenant?.phoneNormalized || t.tenant?.email || '—'} />,
      sortValue: (t: TenancyRow) => t.tenant?.fullName || '',
    },
    { key: 'home', title: 'Home', flex: 2, render: (t: TenancyRow) => <Cell title={`${t.propertyName} · ${t.unitCode}`} sub={t.homeId} /> },
    {
      key: 'rent',
      title: 'Rent + service',
      flex: 1.4,
      hideOnPhone: true,
      render: (t: TenancyRow) => <T variant="small">{`${taka(t.monthlyRentPaisa)} + ${taka(t.fixedServiceChargePaisa)}`}</T>,
      sortValue: (t: TenancyRow) => t.monthlyRentPaisa,
    },
    {
      key: 'dates',
      title: tab === 'PREVIOUS' ? 'Moved out' : 'Moved in',
      flex: 1,
      render: (t: TenancyRow) => <T variant="small">{formatDate(tab === 'PREVIOUS' ? t.moveOutDate : t.moveInDate)}</T>,
      sortValue: (t: TenancyRow) => (tab === 'PREVIOUS' ? t.moveOutDate || '' : t.moveInDate),
    },
    { key: 'status', title: 'Status', flex: 1, render: (t: TenancyRow) => <StatusBadge status={t.status} /> },
  ];

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <PageHeader
        title="Tenants"
        subtitle="Everyone living in your homes, past tenants per HomeID, roommates and open invitations."
        right={<Button icon="person-add-outline" label="Invite tenant" onPress={() => router.push('/homeowner/properties')} />}
      />
      <Feedback error={action.error} />
      <Card padded={false}>
        <View style={{ padding: 16, gap: 12 }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'CURRENT', label: 'Current', count: current.length },
              { value: 'PREVIOUS', label: 'Previous', count: previous.length },
              { value: 'ROOMMATES', label: 'Roommates', count: roommates.length },
              { value: 'INVITES', label: 'Invitations', count: invites.length },
            ]}
          />
          <SearchInput value={query} onChangeText={setQuery} placeholder="Search by name, phone, email or HomeID" />
        </View>

        {tab === 'CURRENT' || tab === 'PREVIOUS' ? (
          <DataTable
            rows={(tab === 'CURRENT' ? current : previous).filter((t) =>
              match(`${t.tenant?.fullName || ''} ${t.tenant?.email || ''} ${t.tenant?.phoneNormalized || ''} ${t.homeId} ${t.propertyName}`),
            )}
            keyExtractor={(t) => t.id}
            onRowPress={setSelected}
            empty={
              <EmptyState
                icon="users"
                title={tab === 'CURRENT' ? 'No current tenants' : 'No previous tenants'}
                text={tab === 'CURRENT' ? 'Invite tenants by email from Homes.' : 'Tenants who move out stay listed here with their HomeID history.'}
              />
            }
            columns={tenancyColumns}
          />
        ) : tab === 'ROOMMATES' ? (
          <DataTable
            rows={roommates.filter((m) => match(`${m.fullName} ${m.email || ''} ${m.phone || ''} ${m.homeId}`))}
            keyExtractor={(m) => m.key}
            empty={<EmptyState icon="users" title="No roommates yet" text="Invite a second person to an occupied flat and they join the same tenancy." />}
            columns={[
              { key: 'name', title: 'Person', flex: 2, render: (m) => <Cell title={m.fullName} sub={m.email || m.phone || '—'} />, sortValue: (m) => m.fullName },
              { key: 'home', title: 'Home', flex: 2, render: (m) => <Cell title={`${m.propertyName} · ${m.unitCode}`} sub={m.homeId} />, sortValue: (m) => m.homeId },
              { key: 'role', title: 'Role', flex: 1, render: (m) => <StatusBadge status={m.role === 'PRIMARY' ? 'ACTIVE' : 'INVITED'} label={humanize(m.role)} /> },
              { key: 'joined', title: 'Joined', flex: 1, render: (m) => <T variant="small">{formatDate(m.joinedAt)}</T>, sortValue: (m) => m.joinedAt },
            ]}
          />
        ) : (
          <DataTable
            rows={invites.filter((i) => match(`${i.inviteeName} ${i.inviteeEmail || ''} ${i.inviteePhone || ''} ${i.homeId}`))}
            keyExtractor={(i) => i.id}
            empty={<EmptyState icon="mail" title="No open invitations" text="Invitations you send by email wait here until they are accepted or expire." />}
            columns={[
              { key: 'name', title: 'Invitee', flex: 2, render: (i) => <Cell title={i.inviteeName} sub={i.inviteeEmail || i.inviteePhone || '—'} /> },
              { key: 'home', title: 'Home', flex: 2, render: (i) => <Cell title={`${i.propertyName} · ${i.unitCode}`} sub={i.homeId} /> },
              { key: 'expires', title: 'Expires', flex: 1, render: (i) => <T variant="small">{formatDate(i.expiresAt)}</T>, sortValue: (i) => i.expiresAt },
              {
                key: 'act',
                title: '',
                flex: 2,
                align: 'right',
                render: (i) => (
                  <Row style={{ gap: 6, justifyContent: 'flex-end' }}>
                    <Button small variant="outline" label="Cancel" onPress={() => inviteAction(i, 'revoke')} />
                    <Button small variant="secondary" label="Reissue" onPress={() => inviteAction(i, 'reissue')} />
                  </Row>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Drawer
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.tenant?.fullName || 'Invited tenant'}
        subtitle={selected ? `${selected.propertyName} · Unit ${selected.unitCode}` : undefined}
        footer={
          selected ? (
            <Button
              variant="outline"
              icon="receipt"
              label="See invoices"
              onPress={() => {
                setSelected(null);
                router.push('/homeowner/invoices');
              }}
            />
          ) : undefined
        }
      >
        {selected ? (
          <>
            <StatusBadge status={selected.status} />
            <Card title="Contact">
              <KeyValue label="Phone" value={selected.tenant?.phoneNormalized || '—'} />
              <KeyValue label="Email" value={selected.tenant?.email || '—'} />
            </Card>
            <Card title="Tenancy">
              <KeyValue label="HomeID" value={selected.homeId} />
              <KeyValue label="Monthly rent" value={taka(selected.monthlyRentPaisa)} />
              <KeyValue label="Service charge" value={taka(selected.fixedServiceChargePaisa)} />
              <KeyValue label="Security deposit" value={taka(selected.securityDepositPaisa)} />
              {selected.openingArrearsPaisa > 0 ? <KeyValue label="Opening arrears" value={taka(selected.openingArrearsPaisa)} /> : null}
              <KeyValue label="Moved in" value={formatDate(selected.moveInDate)} />
              {selected.moveOutDate ? <KeyValue label="Moved out" value={formatDate(selected.moveOutDate)} /> : null}
            </Card>
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
