import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { getDhakaBillingPeriod } from '@bashabari/shared/constants';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, formatPeriod, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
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
  Loading,
  PageHeader,
  Row,
  Screen,
  ShareBars,
  Stat,
  StatGrid,
  StatusBadge,
  T,
  Tabs,
  palette,
  useBreakpoint,
  useToast,
} from '@/components/ui';
import { MonthPicker } from '@/components/MonthPicker';

interface ReportPayload {
  billingPeriod: string;
  totals: {
    totalInvoicedPaisa: number;
    totalOpeningArrearsPaisa: number;
    totalAppliedToPeriodInvoicesPaisa: number;
    totalOutstandingOnPeriodInvoicesPaisa: number;
    totalCollectedByPaymentDatePaisa: number;
    byMethodPaisa: Record<string, number>;
  };
  invoiceRows: Array<{
    invoiceId: string;
    invoiceNumber: string;
    billingPeriod: string;
    homeId: string;
    tenantName: string;
    status: string;
    openingArrearsPaisa: number;
    totalAmountPaisa: number;
    paidAmountPaisa: number;
    remainingAmountPaisa: number;
  }>;
  paymentRows: Array<{
    paymentId: string;
    receiptNumber: string | null;
    invoiceNumber: string;
    invoiceBillingPeriod: string;
    paymentMonth: string;
    paidDate: string;
    homeId: string;
    tenantName: string;
    method: string;
    amountPaisa: number;
  }>;
}

const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');
const METHOD_COLORS: Record<string, string> = {
  BKASH: '#D12053',
  NAGAD: '#EC6A1E',
  ROCKET: '#8C3494',
  CARD: '#2563EB',
  BANK: '#0F766E',
  CASH: '#64748B',
};

export default function HomeownerReports() {
  const [month, setMonth] = useState(getDhakaBillingPeriod());
  const [tab, setTab] = useState<'INVOICES' | 'PAYMENTS'>('INVOICES');
  const report = useApi(() => api.get<ReportPayload>(`/homeowner/reports/monthly?month=${encodeURIComponent(month)}`), [month]);
  const action = useAction();
  const toast = useToast();
  const { isPhone } = useBreakpoint();
  const r = report.data;

  const csv = () =>
    action.run(async () => {
      await downloadFile(`/homeowner/reports/monthly/csv?month=${encodeURIComponent(month)}`, `basabari-report-${month}.csv`);
      toast('Report CSV downloaded.');
    });

  const methods = useMemo(
    () =>
      Object.entries(r?.totals.byMethodPaisa || {})
        .sort((a, b) => b[1] - a[1])
        .map(([m, v]) => ({ label: humanize(m), value: v, color: METHOD_COLORS[m] || palette.primary })),
    [r],
  );

  return (
    <Screen refreshing={report.refreshing} onRefresh={report.refresh}>
      <PageHeader
        title="Monthly reports"
        subtitle="What was billed, what was paid and how, for one month. Download as CSV for your accountant."
        right={
          <Row style={{ gap: 8, alignItems: 'center' }}>
            <MonthPicker value={month} onChange={setMonth} compact />
            {!isPhone ? <Button icon="download" label="CSV" variant="outline" loading={action.busy} onPress={csv} /> : null}
          </Row>
        }
      />
      {isPhone ? <Button icon="download" label="Download CSV" variant="outline" loading={action.busy} onPress={csv} /> : null}
      <Feedback error={action.error} />

      {report.loading && !r ? (
        <Loading variant="dashboard" />
      ) : report.error && !r ? (
        <ErrorState text={report.error} onRetry={report.reload} />
      ) : r ? (
        <>
          <StatGrid>
            <Stat label="Invoiced" value={taka(r.totals.totalInvoicedPaisa)} hint={`${r.invoiceRows.length} invoice(s)`} icon="receipt" />
            <Stat label="Paid on these invoices" value={taka(r.totals.totalAppliedToPeriodInvoicesPaisa)} tone="good" icon="check-circle" />
            <Stat
              label="Still outstanding"
              value={taka(r.totals.totalOutstandingOnPeriodInvoicesPaisa)}
              tone={r.totals.totalOutstandingOnPeriodInvoicesPaisa > 0 ? 'bad' : 'good'}
              icon="alert-circle"
            />
            <Stat label="Received in month" value={taka(r.totals.totalCollectedByPaymentDatePaisa)} hint="Any invoice, by payment date" tone="info" icon="wallet" />
          </StatGrid>

          <Grid columns={2} tabletColumns={1}>
            <ChartContainer title="Billed vs paid" subtitle={formatPeriod(r.billingPeriod)}>
              <BarChart
                format={taka}
                data={[
                  { label: 'Invoiced', value: r.totals.totalInvoicedPaisa, tone: 'soft' },
                  { label: 'Paid', value: r.totals.totalAppliedToPeriodInvoicesPaisa },
                  { label: 'Outstanding', value: r.totals.totalOutstandingOnPeriodInvoicesPaisa, tone: 'bad' },
                  { label: 'Opening arrears', value: r.totals.totalOpeningArrearsPaisa, tone: 'soft' },
                ]}
              />
            </ChartContainer>
            <ChartContainer title="Received by payment method" subtitle="Money received this month">
              {methods.length ? <ShareBars format={taka} items={methods} /> : <EmptyState icon="wallet" title="No payments this month" />}
            </ChartContainer>
          </Grid>

          <Card padded={false}>
            <View style={{ padding: 16 }}>
              <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'INVOICES', label: 'Invoices', count: r.invoiceRows.length },
                  { value: 'PAYMENTS', label: 'Payments', count: r.paymentRows.length },
                ]}
              />
            </View>
            {tab === 'INVOICES' ? (
              <DataTable
                rows={r.invoiceRows}
                keyExtractor={(i) => i.invoiceId}
                empty={<EmptyState icon="receipt" title="No invoices this month" />}
                columns={[
                  { key: 'tenant', title: 'Tenant', flex: 2, render: (i) => <Cell title={i.tenantName} sub={i.homeId} />, sortValue: (i) => i.tenantName },
                  { key: 'inv', title: 'Invoice', flex: 2.2, hideOnPhone: true, render: (i) => <T variant="small">{i.invoiceNumber}</T> },
                  { key: 'status', title: 'Status', flex: 1, render: (i) => <StatusBadge status={i.status} />, sortValue: (i) => i.status },
                  { key: 'total', title: 'Total', flex: 1, align: 'right', hideOnPhone: true, render: (i) => <T variant="small">{taka(i.totalAmountPaisa)}</T>, sortValue: (i) => i.totalAmountPaisa },
                  { key: 'paid', title: 'Paid', flex: 1, align: 'right', render: (i) => <T variant="small">{taka(i.paidAmountPaisa)}</T>, sortValue: (i) => i.paidAmountPaisa },
                  { key: 'due', title: 'Still due', flex: 1, align: 'right', render: (i) => <Cell strong title={taka(i.remainingAmountPaisa)} />, sortValue: (i) => i.remainingAmountPaisa },
                ]}
              />
            ) : (
              <DataTable
                rows={r.paymentRows}
                keyExtractor={(p) => p.paymentId}
                empty={<EmptyState icon="wallet" title="No payments this month" />}
                columns={[
                  { key: 'date', title: 'Date', flex: 1, render: (p) => <T variant="small">{formatDate(p.paidDate)}</T>, sortValue: (p) => p.paidDate },
                  { key: 'tenant', title: 'Tenant', flex: 2, render: (p) => <Cell title={p.tenantName} sub={p.homeId} />, sortValue: (p) => p.tenantName },
                  { key: 'method', title: 'Method', flex: 1, render: (p) => <T variant="small">{humanize(p.method)}</T>, sortValue: (p) => p.method },
                  { key: 'receipt', title: 'Receipt', flex: 1.6, hideOnPhone: true, render: (p) => <T variant="small">{p.receiptNumber || '—'}</T> },
                  { key: 'amount', title: 'Amount', flex: 1, align: 'right', render: (p) => <Cell strong title={taka(p.amountPaisa)} />, sortValue: (p) => p.amountPaisa },
                ]}
              />
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
