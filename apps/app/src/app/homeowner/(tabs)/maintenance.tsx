import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { MAINTENANCE_CATEGORY_LABELS, MaintenanceCategory } from '@bashabari/shared/constants';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  KeyValue,
  ListItem,
  Loading,
  PageHeader,
  Screen,
  StatusBadge,
  T,
  Tabs,
  palette,
  useBreakpoint,
  useToast,
} from '@/components/ui';

type Status = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

interface MaintenanceRow {
  id: string;
  category: MaintenanceCategory;
  title: string;
  description: string;
  status: Status;
  responseNote: string | null;
  homeId: string;
  propertyName: string;
  tenantName: string;
  createdAt: string;
}

const COLUMNS: Array<{ status: Status; label: string; hint: string }> = [
  { status: 'OPEN', label: 'Open', hint: 'New requests' },
  { status: 'IN_PROGRESS', label: 'In progress', hint: 'Being worked on' },
  { status: 'RESOLVED', label: 'Resolved', hint: 'Fixed' },
];

export default function HomeownerMaintenance() {
  const [selected, setSelected] = useState<MaintenanceRow | null>(null);
  const [note, setNote] = useState('');
  const [phoneCol, setPhoneCol] = useState<Status>('OPEN');
  const list = useApi(() => api.get<{ items: MaintenanceRow[] }>('/homeowner/maintenance'), []);
  const action = useAction();
  const toast = useToast();
  const { isPhone } = useBreakpoint();

  const update = (m: MaintenanceRow, status: Status) =>
    action.run(async () => {
      await api.patch(`/homeowner/maintenance/${m.id}`, {
        status,
        responseNote: note.trim() || (status === 'RESOLVED' ? 'Marked as fixed.' : 'We are working on it.'),
      });
      setNote('');
      setSelected(null);
      list.reload();
      const msg = status === 'RESOLVED' ? 'Marked as fixed. The tenant can see your note.' : 'Marked as in progress.';
      toast(msg);
      return msg;
    });

  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }
  const items = list.data?.items || [];
  const category = (m: MaintenanceRow) => MAINTENANCE_CATEGORY_LABELS[m.category]?.en || m.category;

  const column = (c: (typeof COLUMNS)[number]) => {
    const rows = items.filter((m) => m.status === c.status);
    return (
      <View key={c.status} style={{ flex: 1, minWidth: isPhone ? undefined : 260, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.border, borderRadius: 16, padding: 12, gap: 10 }}>
        {!isPhone ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
            <StatusBadge status={c.status} label={`${c.label} · ${rows.length}`} />
            <T variant="small">{c.hint}</T>
          </View>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState icon={c.status === 'RESOLVED' ? 'check-circle' : 'wrench'} title={c.status === 'RESOLVED' ? 'Nothing fixed yet' : 'No requests here'} />
        ) : (
          rows.map((m) => (
            <View key={m.id} style={{ backgroundColor: palette.surface, borderRadius: 12, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' }}>
              <ListItem
                icon="wrench"
                title={m.title}
                subtitle={`${category(m)} · ${m.tenantName} · ${m.homeId} · ${formatDate(m.createdAt)}`}
                onPress={() => {
                  setNote('');
                  setSelected(m);
                }}
              />
            </View>
          ))
        )}
      </View>
    );
  };

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh} maxWidth={1400}>
      <PageHeader title="Maintenance" subtitle="Repair requests from tenants. Open a card to reply and move it along." />
      <Feedback error={action.error} />
      {isPhone ? (
        <>
          <Tabs
            value={phoneCol}
            onChange={setPhoneCol}
            tabs={COLUMNS.map((c) => ({ value: c.status, label: c.label, count: items.filter((m) => m.status === c.status).length }))}
          />
          {column(COLUMNS.find((c) => c.status === phoneCol)!)}
        </>
      ) : (
        <ScrollView horizontal contentContainerStyle={{ gap: 16, flexGrow: 1 }} showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 16, flex: 1, alignItems: 'flex-start' }}>{COLUMNS.map(column)}</View>
        </ScrollView>
      )}

      <Drawer
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title || ''}
        subtitle={selected ? `${category(selected)} · ${formatDate(selected.createdAt)}` : undefined}
        footer={
          selected && selected.status !== 'RESOLVED' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {selected.status === 'OPEN' ? (
                <Button variant="secondary" label="Mark in progress" style={{ flex: 1 }} loading={action.busy} onPress={() => update(selected, 'IN_PROGRESS')} />
              ) : null}
              <Button icon="checkmark" label="Mark fixed" style={{ flex: 1 }} loading={action.busy} onPress={() => update(selected, 'RESOLVED')} />
            </View>
          ) : undefined
        }
      >
        {selected ? (
          <>
            <StatusBadge status={selected.status} />
            <T>{selected.description}</T>
            <KeyValue label="Tenant" value={selected.tenantName} />
            <KeyValue label="Home" value={`${selected.propertyName} · ${selected.homeId}`} />
            {selected.responseNote ? <KeyValue label="Your last note" value={selected.responseNote} /> : null}
            {selected.status !== 'RESOLVED' ? (
              <Field label="Note to tenant" value={note} onChangeText={setNote} placeholder="Plumber coming tomorrow at 10 AM" />
            ) : null}
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
