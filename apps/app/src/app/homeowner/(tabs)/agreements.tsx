import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { formatDate, formatMoney, humanize, isIsoDate, todayIso } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Divider,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  Grid,
  KeyValue,
  Loading,
  PageHeader,
  Row,
  Screen,
  SelectField,
  StatusBadge,
  T,
  Tabs,
  colors,
  useConfirm,
  useToast,
} from '@/components/ui';

interface TenancyAgreementRow {
  id: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  tenantName: string;
  status: string;
  securityDepositPaisa: number;
  advanceRentPaisa: number;
  agreements: Array<{
    id: string;
    version: number;
    title: string;
    effectiveFrom: string;
    expiresAt: string;
    scheduledIncreasePaisa: number | null;
    scheduledIncreaseDate: string | null;
    renewalStatus: string | null;
    renewalResponseNote: string | null;
  }>;
  settlement: { id: string; moveOutDate: string; netRefundToTenantPaisa: number; netPayableByTenantPaisa: number } | null;
}

type Panel = 'none' | 'agreement' | 'settlement';

export default function HomeownerAgreements() {
  const list = useApi(() => api.get<{ tenancies: TenancyAgreementRow[] }>('/homeowner/agreements'), []);
  const action = useAction();
  const [panel, setPanel] = useState<Panel>('none');
  const [tab, setTab] = useState<'ACTIVE' | 'RENEWALS' | 'ENDED'>('ACTIVE');
  const confirm = useConfirm();
  const toast = useToast();

  const [tenancyId, setTenancyId] = useState('');
  const [title, setTitle] = useState('Residential Tenancy Agreement');
  const [terms, setTerms] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [expiresAt, setExpiresAt] = useState(`${Number(todayIso().slice(0, 4)) + 1}${todayIso().slice(4)}`);
  const [increaseBdt, setIncreaseBdt] = useState('');
  const [increaseDate, setIncreaseDate] = useState('');

  const [settleId, setSettleId] = useState('');
  const [moveOutDate, setMoveOutDate] = useState(todayIso());
  const [adjustment, setAdjustment] = useState('0');
  const [adjustmentReason, setAdjustmentReason] = useState('');

  const tenancies = list.data?.tenancies || [];
  const activeTenancies = tenancies.filter((t) => t.status === 'ACTIVE');

  const createAgreement = () =>
    action.run(async () => {
      await api.post('/homeowner/agreements', {
        tenancyId,
        title: title.trim(),
        termsSummary: terms.trim(),
        effectiveFrom,
        expiresAt,
        scheduledIncreaseBdt: increaseBdt ? Number(increaseBdt) : undefined,
        scheduledIncreaseDate: increaseDate || undefined,
        noticePeriodDays: 30,
      });
      setTerms('');
      setPanel('none');
      list.reload();
      return 'New agreement version saved. The tenant can see it in their app.';
    });

  const respond = async (agreementId: string, decision: 'APPROVED' | 'DECLINED') => {
    const ok = await confirm(
      decision === 'APPROVED'
        ? { title: 'Approve this renewal?', message: 'The tenant is told their renewal was approved.', confirmLabel: 'Approve renewal' }
        : { title: 'Decline this renewal?', message: 'The tenant is told their renewal was declined.', confirmLabel: 'Decline', tone: 'danger' },
    );
    if (!ok) return;
    action.run(async () => {
      await api.post(`/homeowner/agreements/${agreementId}/renewal-response`, { decision });
      list.reload();
      const msg = decision === 'APPROVED' ? 'Renewal approved.' : 'Renewal declined.';
      toast(msg);
      return msg;
    });
  };

  const finalize = async () => {
    const t = tenancies.find((x) => x.id === settleId);
    const ok = await confirm({
      title: `Finalize move-out for ${t?.tenantName || 'this tenant'}?`,
      message: 'This closes the tenancy, nets the deposit against what is owed and stops Auto-Pay. It cannot be undone.',
      confirmLabel: 'Finalize move-out',
      tone: 'danger',
    });
    if (!ok) return;
    action.run(async () => {
      await api.post('/homeowner/settlements/finalize', {
        tenancyId: settleId,
        moveOutDate,
        adjustmentBdt: Number(adjustment) || 0,
        adjustmentReason: adjustmentReason.trim() || undefined,
      });
      setSettleId('');
      setPanel('none');
      list.reload();
      toast('Move-out settled.');
      return 'Move-out settled. The tenancy is closed and any Auto-Pay was stopped.';
    });
  };

  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }

  const tenancyOptions = activeTenancies.map((t) => ({
    value: t.id,
    label: `${t.tenantName} · ${t.unitCode}`,
    description: `${t.propertyName} · ${t.homeId}`,
  }));
  const renewals = tenancies.filter((t) => t.agreements.some((a) => a.renewalStatus === 'REQUESTED'));
  const ended = tenancies.filter((t) => t.status !== 'ACTIVE');
  const rows = tab === 'ACTIVE' ? activeTenancies : tab === 'RENEWALS' ? renewals : ended;

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader
        title="Agreements & move-out"
        subtitle="Lease versions with PDFs, renewal requests from tenants, and move-out settlements."
        right={
          <Row style={{ gap: 8 }}>
            <Button variant="outline" icon="exit-outline" label="Move-out" disabled={activeTenancies.length === 0} onPress={() => setPanel('settlement')} />
            <Button
              icon="document-text-outline"
              label="New agreement"
              disabled={activeTenancies.length === 0}
              onPress={() => {
                setPanel('agreement');
                if (!tenancyId && activeTenancies[0]) setTenancyId(activeTenancies[0].id);
              }}
            />
          </Row>
        }
      />
      <Feedback notice={panel === 'none' ? action.notice : null} error={panel === 'none' ? action.error : null} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'ACTIVE', label: 'Active', count: activeTenancies.length },
          { value: 'RENEWALS', label: 'Renewal requests', count: renewals.length },
          { value: 'ENDED', label: 'Moved out', count: ended.length },
        ]}
      />

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon="file"
            title={tab === 'RENEWALS' ? 'No renewal requests' : tab === 'ENDED' ? 'No move-outs yet' : 'No active tenancies'}
            text={tab === 'ACTIVE' ? 'Invite a tenant from Homes to start a tenancy.' : undefined}
          />
        </Card>
      ) : (
        <Grid columns={2} tabletColumns={1}>
          {rows.map((t) => (
            <Card key={t.id} title={`${t.tenantName} · Unit ${t.unitCode}`} subtitle={`${t.propertyName} · ${t.homeId}`} right={<StatusBadge status={t.status} />}>
              <KeyValue label="Security deposit" value={formatMoney(t.securityDepositPaisa)} />
              {t.advanceRentPaisa > 0 ? <KeyValue label="Advance rent" value={formatMoney(t.advanceRentPaisa)} /> : null}
              {t.agreements.length === 0 ? <Banner tone="info" text="No agreement on record yet. Create one with New agreement." /> : null}
              {t.agreements.map((a) => (
                <View key={a.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 }}>
                  <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <T variant="strong">
                      v{a.version} · {a.title}
                    </T>
                    {a.renewalStatus ? <StatusBadge status={a.renewalStatus} label={`Renewal ${humanize(a.renewalStatus).toLowerCase()}`} /> : null}
                  </Row>
                  <T variant="small">
                    {formatDate(a.effectiveFrom)} to {formatDate(a.expiresAt)}
                    {a.scheduledIncreasePaisa ? ` · increase of ${formatMoney(a.scheduledIncreasePaisa)} from ${formatDate(a.scheduledIncreaseDate)}` : ''}
                  </T>
                  {a.renewalResponseNote ? <T variant="small">{a.renewalResponseNote}</T> : null}
                  <Row style={{ gap: 6 }}>
                    <Button
                      small
                      variant="outline"
                      icon="download-outline"
                      label="PDF"
                      onPress={() => action.run(() => downloadFile(`/files/agreement/${a.id}/pdf`, `agreement-${t.homeId}-v${a.version}.pdf`))}
                    />
                    {a.renewalStatus === 'REQUESTED' ? (
                      <>
                        <Button small label="Approve renewal" onPress={() => respond(a.id, 'APPROVED')} />
                        <Button small variant="ghost" label="Decline" onPress={() => respond(a.id, 'DECLINED')} />
                      </>
                    ) : null}
                  </Row>
                </View>
              ))}
              {t.settlement ? (
                <>
                  <Divider />
                  <Banner
                    tone="info"
                    title={`Moved out ${formatDate(t.settlement.moveOutDate)}`}
                    text={
                      t.settlement.netRefundToTenantPaisa > 0
                        ? `Refund to tenant: ${formatMoney(t.settlement.netRefundToTenantPaisa)}`
                        : `Tenant still owes: ${formatMoney(t.settlement.netPayableByTenantPaisa)}`
                    }
                  />
                  <Button
                    small
                    variant="outline"
                    icon="download-outline"
                    label="Settlement PDF"
                    style={{ alignSelf: 'flex-start' }}
                    onPress={() => action.run(() => downloadFile(`/files/settlement/${t.id}/pdf`, `settlement-${t.homeId}.pdf`))}
                  />
                </>
              ) : null}
            </Card>
          ))}
        </Grid>
      )}

      <Drawer
        visible={panel === 'agreement'}
        onClose={() => setPanel('none')}
        title="New agreement version"
        subtitle="Older versions stay on record. The tenant sees the new one in their app."
        footer={
          <Button
            label="Save agreement"
            loading={action.busy}
            disabled={!tenancyId || title.trim().length < 3 || terms.trim().length < 10 || !isIsoDate(effectiveFrom) || !isIsoDate(expiresAt)}
            onPress={createAgreement}
          />
        }
      >
        <Feedback error={action.error} />
        <SelectField label="Tenancy" value={tenancyId} options={tenancyOptions} onChange={setTenancyId} />
        <Field label="Title" required value={title} onChangeText={setTitle} />
        <Field label="Key terms" required value={terms} onChangeText={setTerms} multiline placeholder="Rent, service charge, notice period, house rules…" hint="At least 10 characters." />
        <Row wrap={false} style={{ gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label="Starts" required value={effectiveFrom} onChangeText={setEffectiveFrom} hint="YYYY-MM-DD" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Ends" required value={expiresAt} onChangeText={setExpiresAt} hint="YYYY-MM-DD" />
          </View>
        </Row>
        <Row wrap={false} style={{ gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label="Planned increase (BDT)" value={increaseBdt} onChangeText={setIncreaseBdt} keyboardType="decimal-pad" hint="Optional" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Increase from" value={increaseDate} onChangeText={setIncreaseDate} hint="YYYY-MM-DD, optional" />
          </View>
        </Row>
      </Drawer>

      <Drawer
        visible={panel === 'settlement'}
        onClose={() => setPanel('none')}
        title="Settle a move-out"
        subtitle="Closes the tenancy, nets the deposit against what is owed, and stops Auto-Pay."
        footer={<Button label="Finalize move-out" variant="danger" loading={action.busy} disabled={!settleId || !isIsoDate(moveOutDate)} onPress={finalize} />}
      >
        <Feedback error={action.error} />
        <Banner tone="warning" text="Finalizing cannot be undone. Check unpaid invoices and the deposit first." />
        <SelectField label="Tenancy" value={settleId} options={tenancyOptions} onChange={setSettleId} />
        <Field label="Move-out date" required value={moveOutDate} onChangeText={setMoveOutDate} hint="YYYY-MM-DD" />
        <Field
          label="Adjustment (BDT)"
          value={adjustment}
          onChangeText={setAdjustment}
          keyboardType="numbers-and-punctuation"
          hint="Positive for charges (e.g. damage), negative for credits to the tenant."
        />
        <Field label="Reason for adjustment" value={adjustmentReason} onChangeText={setAdjustmentReason} />
      </Drawer>
    </Screen>
  );
}
