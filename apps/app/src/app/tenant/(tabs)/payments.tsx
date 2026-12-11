import React from 'react';
import { Text, View } from 'react-native';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, formatPeriod, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { Button, Card, EmptyState, ErrorState, Feedback, Grid, IconTile, Loading, PageHeader, Row, Screen, StatusBadge, T, palette, useToast } from '@/components/ui';
import { font } from '@/components/theme';

interface PaymentItem {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  method: string;
  referenceKey: string;
  amountPaisa: number;
  paidDate: string;
  receiptId: string | null;
  receiptNumber: string | null;
}

const taka = (v: number) => formatMoney(v).replace('BDT ', '৳');

export default function TenantPayments() {
  const list = useApi(() => api.get<{ items: PaymentItem[] }>('/tenant/payments?limit=50'), []);
  const action = useAction();
  const toast = useToast();
  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }
  const items = list.data?.items || [];
  const total = items.reduce((n, p) => n + p.amountPaisa, 0);

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader title="Receipts" subtitle={items.length ? `${items.length} payment(s) · ${taka(total)} in total` : 'Every confirmed payment gets a receipt.'} />
      <Feedback error={action.error} />
      {items.length === 0 ? (
        <Card>
          <EmptyState icon="receipt" title="No payments yet" text="Receipts for confirmed payments appear here." />
        </Card>
      ) : (
        <Grid columns={3} tabletColumns={2}>
          {items.map((p) => (
            <Card key={p.id}>
              <Row wrap={false} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <IconTile icon="receipt" size={36} />
                {p.receiptId ? <StatusBadge status="CONFIRMED" label="Receipt issued" /> : <StatusBadge status="PENDING" label="Pending" />}
              </Row>
              <View>
                <Text style={{ fontSize: 24, color: palette.ink, ...font('700') }}>{taka(p.amountPaisa)}</Text>
                <T variant="small">
                  {formatPeriod(p.billingPeriod)} rent · {humanize(p.method)}
                </T>
              </View>
              <T variant="small" numberOfLines={1}>
                Paid {formatDate(p.paidDate)} · ref {p.referenceKey}
              </T>
              {p.receiptId ? (
                <Button
                  small
                  variant="outline"
                  icon="download"
                  label={`Receipt ${p.receiptNumber || ''}`}
                  style={{ alignSelf: 'flex-start' }}
                  onPress={() =>
                    action.run(async () => {
                      await downloadFile(`/files/receipt/${p.receiptId}/pdf`, `${p.receiptNumber || 'receipt'}.pdf`);
                      toast('Receipt downloaded.');
                    })
                  }
                />
              ) : (
                <T variant="small">Receipt appears once the payment is confirmed.</T>
              )}
            </Card>
          ))}
        </Grid>
      )}
    </Screen>
  );
}
