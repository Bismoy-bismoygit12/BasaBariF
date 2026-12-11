import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { getDhakaBillingPeriod } from '@bashabari/shared/constants';
import { api, qs } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, formatPeriod, humanize, shiftPeriod, formatPlanSummary } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Cell,
  DataTable,
  Divider,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  KeyValue,
  Loading,
  PageHeader,
  Pagination,
  ProgressBar,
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
import { MonthPicker } from '@/components/MonthPicker';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  status: string;
  isOverdue: boolean;
  totalAmountPaisa: number;
  paidAmountPaisa: number;
  remainingAmountPaisa: number;
  dueAt: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  tenantName: string;
  activePtpSummary: string | null;
  lines: Array<{ description: string; lineType: string; amountPaisa: number }>;
}

type StatusFilter = 'ALL' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const shownStatus = (inv: InvoiceItem) => (inv.isOverdue && inv.status !== 'PAID' ? 'OVERDUE' : inv.status);

const LINE_LABEL: Record<string, string> = {
  RENT: 'Rent',
  SERVICE_CHARGE: 'Service charge',
  ARREARS: 'Arrears',
  OPENING_ARREARS: 'Opening arrears',
  LATE_FEE: 'Late fee',
};

export default function HomeownerInvoices() {
  const current = getDhakaBillingPeriod();
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [month, setMonth] = useState<string>('');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState(current);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<InvoiceItem | null>(null);
  const [showGenerate, setShowGenerate] = useState(false);
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const { isPhone } = useBreakpoint();

  const filterQs = (extra: Record<string, string | number | undefined> = {}) =>
    qs({ limit: 25, status: status === 'ALL' ? undefined : status, month: month || undefined, ...extra });

  const page = useApi(async () => {
    const res = await api.get<{ items: InvoiceItem[]; nextCursor: string | null }>(`/homeowner/invoices${filterQs()}`);
    setItems(res.items);
    setCursor(res.nextCursor);
    return res;
  }, [status, month]);

  const loadMore = () =>
    action.run(async () => {
      if (!cursor) return;
      const res = await api.get<{ items: InvoiceItem[]; nextCursor: string | null }>(`/homeowner/invoices${filterQs({ cursor })}`);
      setItems((prev) => [...prev, ...res.items]);
      setCursor(res.nextCursor);
    });

  const generate = async () => {
    const ok = await confirm({
      title: `Create invoices for ${formatPeriod(period)}?`,
      message: 'Every active tenancy gets one invoice for this month. Invoices that already exist are skipped, never duplicated.',
      confirmLabel: 'Create invoices',
    });
    if (!ok) return;
    action.run(async () => {
      const res = await api.post<{ createdCount: number; skippedExisting: number }>('/homeowner/invoices/generate', { billingPeriod: period });
      page.reload();
      setShowGenerate(false);
      const msg = `Created ${res.createdCount} invoice(s) for ${formatPeriod(period)}. ${res.skippedExisting} already existed.`;
      toast(msg);
      return msg;
    });
  };

  const remind = async (inv: InvoiceItem) => {
    const ok = await confirm({
      title: 'Send a WhatsApp reminder?',
      message: `${inv.tenantName} will be reminded about ${taka(inv.remainingAmountPaisa)} on ${inv.invoiceNumber}, with a secure pay link.`,
      confirmLabel: 'Send reminder',
    });
    if (!ok) return;
    action.run(async () => {
      const res = await api.post<{ skipped?: boolean; deliveryStatus?: string }>('/homeowner/reminders/send', { invoiceId: inv.id, channel: 'WHATSAPP' });
      const msg = res.skipped ? 'Already paid, so no reminder was sent.' : `Reminder ${humanize(res.deliveryStatus || 'queued').toLowerCase()}.`;
      toast(msg, res.skipped ? 'info' : 'success');
      return msg;
    });
  };

  const pdf = (inv: InvoiceItem) =>
    action.run(async () => {
      await downloadFile(`/files/invoice/${inv.id}/pdf`, `${inv.invoiceNumber}.pdf`);
      toast('Invoice PDF downloaded.');
    });

  // Search is client-side over the invoices already loaded: the API has no text search.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => `${i.tenantName} ${i.homeId} ${i.invoiceNumber} ${i.propertyName} ${i.unitCode}`.toLowerCase().includes(q));
  }, [items, query]);

  const totals = useMemo(
    () =>
      items.reduce(
        (a, i) => ({
          billed: a.billed + i.totalAmountPaisa,
          paid: a.paid + i.paidAmountPaisa,
          due: a.due + i.remainingAmountPaisa,
          overdue: a.overdue + (shownStatus(i) === 'OVERDUE' ? 1 : 0),
        }),
        { billed: 0, paid: 0, due: 0, overdue: 0 },
      ),
    [items],
  );

  const months = Array.from({ length: 18 }, (_, i) => shiftPeriod(current, -i));

  return (
    <Screen refreshing={page.refreshing} onRefresh={page.refresh}>
      <PageHeader
        title="Invoices"
        subtitle="Monthly bills with rent, service charge, arrears and late fees on separate lines."
        right={<Button icon="add" label="Create invoices" onPress={() => setShowGenerate(true)} />}
      />

      <StatGrid>
        <Stat label="Billed" value={taka(totals.billed)} hint={`${items.length} invoice(s) loaded`} icon="receipt" />
        <Stat label="Paid" value={taka(totals.paid)} tone="good" icon="check-circle" />
        <Stat label="Still due" value={taka(totals.due)} tone={totals.due > 0 ? 'bad' : 'good'} icon="alert-circle" />
        <Stat label="Overdue" value={totals.overdue} tone={totals.overdue > 0 ? 'bad' : 'default'} hint="Past due date" icon="hourglass" />
      </StatGrid>

      <Card padded={false}>
        <View style={{ padding: 16, gap: 12 }}>
          <Tabs
            value={status}
            onChange={setStatus}
            tabs={[
              { value: 'ALL', label: 'All' },
              { value: 'UNPAID', label: 'Unpaid' },
              { value: 'PARTIALLY_PAID', label: 'Part paid' },
              { value: 'PAID', label: 'Paid' },
            ]}
          />
          <Row style={{ gap: 10, alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 220 }}>
              <SearchInput value={query} onChangeText={setQuery} placeholder="Search tenant, HomeID or invoice number" />
            </View>
            <View style={{ width: isPhone ? '100%' : 200 }}>
              <SelectField
                compact
                label="Month"
                value={month}
                options={[{ value: '', label: 'All months' }, ...months.map((m) => ({ value: m, label: formatPeriod(m) }))]}
                onChange={setMonth}
              />
            </View>
          </Row>
        </View>
        <Feedback error={action.error} />
        {page.loading && !items.length ? (
          <View style={{ padding: 16 }}>
            <Loading variant="table" />
          </View>
        ) : page.error ? (
          <ErrorState text={page.error} onRetry={page.reload} />
        ) : (
          <DataTable
            rows={visible}
            keyExtractor={(i) => i.id}
            onRowPress={setSelected}
            swipe={{
              label: 'Mark collected',
              icon: 'cash-outline',
              when: (i) => i.remainingAmountPaisa > 0,
              onAction: (i) => router.push(`/homeowner/payments?record=${encodeURIComponent(i.id)}` as never),
            }}
            empty={
              <EmptyState
                icon="receipt"
                title={query ? 'No invoices match your search' : 'No invoices'}
                text={query ? 'Search covers the invoices loaded so far. Load more or clear the search.' : 'Create this month’s invoices to start collecting rent.'}
                action={query ? <Button small variant="outline" label="Clear search" onPress={() => setQuery('')} /> : undefined}
              />
            }
            phoneTitle={(i) => <Cell title={i.tenantName} sub={`${i.homeId} · ${formatPeriod(i.billingPeriod)}`} />}
            columns={[
              { key: 'tenant', title: 'Tenant', flex: 2, render: (i) => <Cell title={i.tenantName} sub={`${i.propertyName} · Unit ${i.unitCode}`} />, sortValue: (i) => i.tenantName },
              { key: 'invoice', title: 'Invoice', flex: 2.4, hideOnPhone: true, render: (i) => <Cell title={i.invoiceNumber} sub={i.homeId} /> },
              { key: 'period', title: 'Month', flex: 1, render: (i) => <T variant="small">{formatPeriod(i.billingPeriod)}</T>, sortValue: (i) => i.billingPeriod },
              { key: 'due', title: 'Due', flex: 1, render: (i) => <T variant="small">{formatDate(i.dueAt)}</T>, sortValue: (i) => i.dueAt },
              { key: 'status', title: 'Status', flex: 1.1, render: (i) => <StatusBadge status={shownStatus(i)} />, sortValue: (i) => shownStatus(i) },
              { key: 'total', title: 'Total', flex: 1, align: 'right', hideOnPhone: true, render: (i) => <T variant="small">{taka(i.totalAmountPaisa)}</T>, sortValue: (i) => i.totalAmountPaisa },
              { key: 'remaining', title: 'Still due', flex: 1, align: 'right', render: (i) => <Cell strong title={taka(i.remainingAmountPaisa)} />, sortValue: (i) => i.remainingAmountPaisa },
            ]}
          />
        )}
        {items.length ? (
          <View style={{ padding: 12 }}>
            <Pagination summary={`Showing ${visible.length} of ${items.length} loaded`} onLoadMore={cursor ? loadMore : undefined} loading={action.busy} />
          </View>
        ) : null}
      </Card>

      <Drawer
        visible={showGenerate}
        onClose={() => setShowGenerate(false)}
        title="Create monthly invoices"
        subtitle="Bills every active tenancy for the month. Existing invoices are never duplicated."
        footer={<Button label={`Create invoices for ${formatPeriod(period)}`} loading={action.busy} onPress={generate} />}
      >
        <MonthPicker value={period} onChange={setPeriod} />
        <Banner
          tone="info"
          text="Each invoice includes rent and the fixed service charge. Unpaid balances from earlier months are carried as arrears, and late fees are added by the scheduled job after the grace period."
        />
      </Drawer>

      <Drawer
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? selected.invoiceNumber : ''}
        subtitle={selected ? `${selected.tenantName} · ${formatPeriod(selected.billingPeriod)}` : undefined}
        footer={
          selected ? (
            <Row style={{ gap: 8 }}>
              <Button icon="download" variant="outline" label="Download PDF" onPress={() => pdf(selected)} style={{ flex: 1 }} />
              {selected.status !== 'PAID' ? (
                <Button icon="logo-whatsapp" label="Send reminder" onPress={() => remind(selected)} style={{ flex: 1 }} loading={action.busy} />
              ) : null}
            </Row>
          ) : undefined
        }
      >
        {selected ? (
          <>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <StatusBadge status={shownStatus(selected)} />
              <T variant="small">Due {formatDate(selected.dueAt)}</T>
            </Row>
            <Card>
              <KeyValue label="Property" value={selected.propertyName} />
              <KeyValue label="Unit" value={selected.unitCode} />
              <KeyValue label="HomeID" value={selected.homeId} />
            </Card>
            <Card title="Invoice lines">
              {selected.lines.map((l, i) => (
                <KeyValue key={i} label={l.description || LINE_LABEL[l.lineType] || humanize(l.lineType)} value={taka(l.amountPaisa)} />
              ))}
              <Divider />
              <KeyValue label="Total" value={taka(selected.totalAmountPaisa)} strong />
              <KeyValue label="Paid" value={taka(selected.paidAmountPaisa)} />
              <KeyValue label="Still due" value={taka(selected.remainingAmountPaisa)} strong />
              <ProgressBar ratio={selected.totalAmountPaisa ? selected.paidAmountPaisa / selected.totalAmountPaisa : 0} />
            </Card>
            {selected.activePtpSummary ? <Banner tone="info" text={`Payment plan: ${formatPlanSummary(selected.activePtpSummary)}`} /> : null}
          </>
        ) : null}
      </Drawer>
    </Screen>
  );
}
