import React, { useState } from 'react';
import { MAINTENANCE_CATEGORY_LABELS, MaintenanceCategory } from '@bashabari/shared/constants';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Chips,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  Grid,
  Loading,
  PageHeader,
  Screen,
  StatusBadge,
  T,
  Tabs,
  useToast,
} from '@/components/ui';

interface MaintenanceItem {
  id: string;
  category: MaintenanceCategory;
  title: string;
  description: string;
  status: string;
  responseNote: string | null;
  createdAt: string;
}

const CATEGORIES = Object.values(MaintenanceCategory).map((c) => ({ value: c, label: MAINTENANCE_CATEGORY_LABELS[c]?.en || c }));

export default function TenantMaintenance() {
  const list = useApi(() => api.get<{ items: MaintenanceItem[] }>('/tenant/maintenance'), []);
  const action = useAction();
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);
  const [tab, setTab] = useState<'OPEN' | 'RESOLVED'>('OPEN');
  const [category, setCategory] = useState<MaintenanceCategory>(MaintenanceCategory.PLUMBING_WATER);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const submit = () =>
    action.run(async () => {
      await api.post('/tenant/maintenance', { category, title: title.trim(), description: description.trim() });
      setTitle('');
      setDescription('');
      setShowForm(false);
      list.reload();
      toast('Request sent to your homeowner.');
      return 'Request sent to your homeowner.';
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
  const open = items.filter((m) => m.status !== 'RESOLVED');
  const done = items.filter((m) => m.status === 'RESOLVED');
  const shown = tab === 'OPEN' ? open : done;

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader title="Repairs" subtitle="Tell your homeowner what needs fixing and follow the progress." right={<Button icon="add" label="Report a problem" onPress={() => setShowForm(true)} />} />
      <Feedback notice={showForm ? null : action.notice} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'OPEN', label: 'Open', count: open.length },
          { value: 'RESOLVED', label: 'Fixed', count: done.length },
        ]}
      />
      {shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={tab === 'OPEN' ? 'wrench' : 'check-circle'}
            title={tab === 'OPEN' ? 'No open repair requests' : 'Nothing fixed yet'}
            action={tab === 'OPEN' ? <Button variant="outline" label="Report a problem" onPress={() => setShowForm(true)} /> : undefined}
          />
        </Card>
      ) : (
        <Grid columns={2} tabletColumns={1}>
          {shown.map((m) => (
            <Card key={m.id} icon="wrench" title={m.title} subtitle={`${MAINTENANCE_CATEGORY_LABELS[m.category]?.en || m.category} · ${formatDate(m.createdAt)}`} right={<StatusBadge status={m.status} />}>
              <T>{m.description}</T>
              {m.responseNote ? <Banner tone="info" text={`Homeowner: ${m.responseNote}`} /> : <T variant="small">Waiting for your homeowner to reply.</T>}
            </Card>
          ))}
        </Grid>
      )}

      <Drawer
        visible={showForm}
        onClose={() => setShowForm(false)}
        title="What needs fixing?"
        subtitle="Your homeowner gets your request straight away."
        footer={<Button label="Send request" loading={action.busy} disabled={title.trim().length < 3 || description.trim().length < 5} onPress={submit} />}
      >
        <Feedback error={action.error} />
        <Chips label="Type" options={CATEGORIES} value={category} onChange={setCategory} />
        <Field label="Short title" required value={title} onChangeText={setTitle} placeholder="Kitchen tap leaking" hint="At least 3 characters." />
        <Field
          label="Details"
          required
          value={description}
          onChangeText={setDescription}
          multiline
          placeholder="Since when, where exactly, best time to visit…"
          hint="At least 5 characters."
        />
        <T variant="small">Photo upload is not available yet. Describe the problem in the details.</T>
      </Drawer>
    </Screen>
  );
}
