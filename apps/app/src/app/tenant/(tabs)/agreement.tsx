import React from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { Banner, Button, Card, EmptyState, Feedback, KeyValue, Loading, PageHeader, Row, Screen, StatusBadge, T, colors } from '@/components/ui';

interface TenantAgreementGroup {
  id: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  status: string;
  securityDepositPaisa: number;
  advanceRentPaisa: number;
  agreements: Array<{
    id: string;
    version: number;
    title: string;
    termsSummary: string;
    effectiveFrom: string;
    expiresAt: string;
    scheduledIncreasePaisa: number | null;
    scheduledIncreaseDate: string | null;
    renewalStatus: string | null;
    renewalResponseNote: string | null;
  }>;
  settlement: { id: string; moveOutDate: string; netRefundToTenantPaisa: number; netPayableByTenantPaisa: number } | null;
}

export default function TenantAgreement() {
  const list = useApi(() => api.get<{ tenancies: TenantAgreementGroup[] }>('/tenant/agreements'), []);
  const action = useAction();

  const requestRenewal = (id: string) =>
    action.run(async () => {
      await api.post(`/tenant/agreements/${id}/renewal-request`, { note: 'Tenant requested renewal.' });
      list.reload();
      return 'Renewal request sent to your homeowner.';
    });

  if (list.loading && !list.data) return <Loading variant="cards" />;
  const tenancies = list.data?.tenancies || [];

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh} maxWidth={900}>
      <PageHeader title="My agreement" subtitle="Your lease versions, deposit, renewal requests and move-out settlement." />
      <Feedback notice={action.notice} error={action.error || list.error} />
      {tenancies.length === 0 ? (
        <Card>
          <EmptyState icon="document-text-outline" title="No agreement yet" text="Your homeowner adds the agreement here." />
        </Card>
      ) : (
        tenancies.map((t) => (
          <Card key={t.id} title={`${t.propertyName} · Unit ${t.unitCode}`} subtitle={t.homeId} right={<StatusBadge status={t.status} />}>
            <KeyValue label="Security deposit" value={formatMoney(t.securityDepositPaisa)} />
            {t.advanceRentPaisa > 0 ? <KeyValue label="Advance rent" value={formatMoney(t.advanceRentPaisa)} /> : null}
            {t.agreements.map((a, index) => (
              <View key={a.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 }}>
                <T variant="strong">
                  {a.title} (version {a.version})
                </T>
                <T variant="small">
                  {formatDate(a.effectiveFrom)} to {formatDate(a.expiresAt)}
                </T>
                <T>{a.termsSummary}</T>
                {a.scheduledIncreasePaisa ? (
                  <Banner tone="info" text={`Rent increases by ${formatMoney(a.scheduledIncreasePaisa)} from ${formatDate(a.scheduledIncreaseDate)}.`} />
                ) : null}
                {a.renewalStatus ? (
                  <T variant="small">
                    Renewal: {humanize(a.renewalStatus)}
                    {a.renewalResponseNote ? ` · ${a.renewalResponseNote}` : ''}
                  </T>
                ) : null}
                <Row>
                  <Button
                    small
                    variant="secondary"
                    icon="download-outline"
                    label="PDF"
                    onPress={() => action.run(() => downloadFile(`/files/agreement/${a.id}/pdf`, `agreement-${t.homeId}-v${a.version}.pdf`))}
                  />
                  {index === 0 && t.status === 'ACTIVE' && a.renewalStatus !== 'REQUESTED' ? (
                    <Button small label="Ask to renew" loading={action.busy} onPress={() => requestRenewal(a.id)} />
                  ) : null}
                </Row>
              </View>
            ))}
            {t.settlement ? (
              <>
                <Banner
                  tone="info"
                  title={`Moved out ${formatDate(t.settlement.moveOutDate)}`}
                  text={
                    t.settlement.netRefundToTenantPaisa > 0
                      ? `Refund due to you: ${formatMoney(t.settlement.netRefundToTenantPaisa)}`
                      : `Amount you still owe: ${formatMoney(t.settlement.netPayableByTenantPaisa)}`
                  }
                />
                <Button
                  small
                  variant="secondary"
                  icon="download-outline"
                  label="Settlement PDF"
                  style={{ alignSelf: 'flex-start' }}
                  onPress={() => action.run(() => downloadFile(`/files/settlement/${t.id}/pdf`, `settlement-${t.homeId}.pdf`))}
                />
              </>
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
