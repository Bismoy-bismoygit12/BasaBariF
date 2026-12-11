import React, { useState } from 'react';
import { api } from '@/lib/api';
import { formatDate, formatMoney, parseBdt } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Feedback,
  Field,
  Grid,
  KeyValue,
  PageHeader,
  Row,
  Screen,
  StatusBadge,
  Tabs,
  Toggle,
  useConfirm,
  useToast,
} from '@/components/ui';
import { setAppReducedMotion, useAppReducedMotion } from '@/components/motion';

interface DashboardAutopay {
  tenancy: {
    autopay: Array<{
      id: string;
      provider: string;
      status: string;
      authorizedMaxPaisa: number;
      scheduleDay: number;
      nextAttemptAt: string | null;
      lastFailureReason: string | null;
    }>;
  } | null;
}

export default function TenantSettings() {
  const { user, setUser } = useSession();
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const reduceMotion = useAppReducedMotion();
  const [maxBdt, setMaxBdt] = useState('25000');
  const [scheduleDay, setScheduleDay] = useState('10');
  const [consent, setConsent] = useState(false);
  const dash = useApi(() => api.get<DashboardAutopay>('/tenant/dashboard'), []);
  const bkash = dash.data?.tenancy?.autopay.find((m) => m.provider.toLowerCase() === 'bkash' && m.status !== 'CANCELLED');
  const dayValid = Number(scheduleDay) >= 1 && Number(scheduleDay) <= 28;

  const saveLanguage = (language: 'EN' | 'BN') =>
    action.run(async () => {
      await api.patch('/tenant/settings', { language });
      if (user) setUser({ ...user, language });
      const msg = language === 'BN' ? 'বার্তা এখন বাংলায় আসবে।' : 'Messages will now come in English.';
      toast(msg);
      return msg;
    });

  const enableAutoPay = () =>
    action.run(async () => {
      await api.post('/tenant/autopay/consent', {
        provider: 'bkash',
        authorizedMaxBdt: parseBdt(maxBdt),
        scheduleDay: Number(scheduleDay),
      });
      setConsent(false);
      dash.reload();
      toast('bKash Auto-Pay is on.');
      return 'bKash Auto-Pay is on.';
    });

  const cancelAutoPay = async () => {
    const ok = await confirm({
      title: 'Turn off bKash Auto-Pay?',
      message: 'Rent will no longer be paid automatically. You can still pay each month yourself.',
      confirmLabel: 'Turn off',
      tone: 'danger',
    });
    if (!ok) return;
    action.run(async () => {
      await api.post('/tenant/autopay/cancel', { provider: 'bkash' });
      dash.reload();
      toast('bKash Auto-Pay is off.', 'info');
      return 'bKash Auto-Pay is off.';
    });
  };

  return (
    <Screen refreshing={dash.refreshing} onRefresh={dash.refresh} maxWidth={980}>
      <PageHeader title="Settings & Auto-Pay" subtitle="Language, automatic rent payment and display preferences." />
      <Feedback error={action.error || dash.error} />
      <Grid columns={2} tabletColumns={1}>
        <Card icon="languages" title="Message language" subtitle="Reminders, receipts and invoices are sent in this language.">
          <Tabs
            value={(user?.language as 'EN' | 'BN') || 'EN'}
            onChange={saveLanguage}
            tabs={[
              { value: 'EN', label: 'English' },
              { value: 'BN', label: 'বাংলা' },
            ]}
          />
        </Card>
        <Card icon="eye" title="Display">
          <Toggle
            label="Reduce motion"
            hint="Turns off fades, count-ups and growing charts on this device. Your phone's own setting is respected too."
            value={reduceMotion}
            onChange={(v) => {
              setAppReducedMotion(v);
              toast(v ? 'Animations reduced on this device.' : 'Animations back on.', 'info');
            }}
          />
        </Card>
      </Grid>

      <Card icon="zap" title="bKash Auto-Pay" subtitle="Rent is paid automatically each month, up to the limit you set." right={bkash ? <StatusBadge status={bkash.status} /> : <StatusBadge status="CANCELLED" label="Off" />}>
        {bkash ? (
          <>
            <KeyValue label="Monthly limit" value={formatMoney(bkash.authorizedMaxPaisa)} />
            <KeyValue label="Pays on day" value={String(bkash.scheduleDay)} />
            {bkash.nextAttemptAt ? <KeyValue label="Next payment" value={formatDate(bkash.nextAttemptAt)} /> : null}
            {bkash.lastFailureReason ? <Banner tone="warning" text={bkash.lastFailureReason} /> : null}
            <Row style={{ gap: 8 }}>
              {bkash.status === 'EXHAUSTED' || bkash.status === 'REQUIRES_REAUTHORIZATION' ? (
                <Button label="Turn on again" loading={action.busy} onPress={enableAutoPay} />
              ) : null}
              <Button label="Turn off Auto-Pay" variant="outline" loading={action.busy} onPress={cancelAutoPay} />
            </Row>
          </>
        ) : (
          <>
            <Row wrap={false} style={{ gap: 10 }}>
              <Field label="Monthly limit (BDT)" required value={maxBdt} onChangeText={setMaxBdt} keyboardType="decimal-pad" style={{ flex: 1 }} />
              <Field
                label="Pay on day"
                required
                value={scheduleDay}
                onChangeText={setScheduleDay}
                keyboardType="number-pad"
                hint="1 to 28"
                error={scheduleDay && !dayValid ? 'Pick a day from 1 to 28' : undefined}
                style={{ flex: 1 }}
              />
            </Row>
            <Toggle
              label="I authorize Auto-Pay"
              hint={`BashaBari may charge my bKash up to ${formatMoney(Math.round(parseBdt(maxBdt) * 100) || 0)} each month on day ${scheduleDay || '?'} for my rent. I can turn this off any time.`}
              value={consent}
              onChange={setConsent}
            />
            <Button
              label="Turn on bKash Auto-Pay"
              loading={action.busy}
              disabled={!consent || !(parseBdt(maxBdt) > 0) || !dayValid}
              onPress={enableAutoPay}
              style={{ alignSelf: 'flex-start' }}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}
