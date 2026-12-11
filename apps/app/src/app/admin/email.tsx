import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { Banner, Button, Card, Chips, Feedback, Field, HeroCard, KeyValue, Loading, PageHeader, Row, Screen, StatusBadge, T, Toggle } from '@/components/ui';

type Provider = 'GMAIL' | 'SMTP' | 'BREVO_SMTP' | 'BREVO_API';
type Security = 'SSL' | 'STARTTLS' | 'NONE';

interface GatewaySettings {
  enabled: boolean;
  provider: Provider;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: Security;
  smtpUser: string | null;
  senderEmail: string | null;
  senderName: string;
  hasSecret: boolean;
  savedSecrets: Provider[];
  secretMask: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  updatedAt: string | null;
}

const PROVIDERS: Array<{ value: Provider; label: string }> = [
  { value: 'GMAIL', label: 'Gmail' },
  { value: 'SMTP', label: 'Custom SMTP' },
  { value: 'BREVO_SMTP', label: 'Brevo SMTP' },
  { value: 'BREVO_API', label: 'Brevo API' },
];

const PROVIDER_NAME: Record<Provider, string> = {
  GMAIL: 'Gmail',
  SMTP: 'Custom SMTP',
  BREVO_SMTP: 'Brevo SMTP',
  BREVO_API: 'Brevo API',
};

const SECURITY: Array<{ value: Security; label: string }> = [
  { value: 'SSL', label: 'SSL/TLS' },
  { value: 'STARTTLS', label: 'STARTTLS' },
  { value: 'NONE', label: 'None' },
];

const HELP: Record<Provider, { title: string; subtitle: string; secretLabel: string; secretHint: string; secretPlaceholder: string }> = {
  GMAIL: {
    title: 'Gmail account',
    subtitle: 'Use a Google app password, not your normal Gmail password. Needs SMTP ports, which Render\'s free plan blocks: use Brevo API there.',
    secretLabel: 'App password',
    secretHint: 'Google Account → Security → 2-Step Verification → App passwords.',
    secretPlaceholder: '16-letter app password',
  },
  SMTP: {
    title: 'Custom SMTP server',
    subtitle: 'Any mail server: your hosting, Zoho, Outlook, Mailgun, Amazon SES and others.',
    secretLabel: 'SMTP password',
    secretHint: 'The password your mail provider gave you for SMTP.',
    secretPlaceholder: 'SMTP password',
  },
  BREVO_SMTP: {
    title: 'Brevo SMTP relay',
    subtitle: 'Sends through smtp-relay.brevo.com. Find these in Brevo → Settings → SMTP & API → SMTP.',
    secretLabel: 'SMTP key',
    secretHint: 'Use a Brevo SMTP key (not the API key). Create one with "Generate a new SMTP key".',
    secretPlaceholder: 'Brevo SMTP key',
  },
  BREVO_API: {
    title: 'Brevo API',
    subtitle: 'Sends over HTTPS, so it works on hosts that block SMTP (such as Render\'s free plan). Find the key in Brevo → Settings → SMTP & API → API keys.',
    secretLabel: 'API key',
    secretHint: 'Starts with "xkeysib-". The sender email must be a verified sender or domain in Brevo.',
    secretPlaceholder: 'xkeysib-…',
  },
};

/** Admin page for the email gateway that sends verification codes and tenant invites. */
export default function AdminEmailGateway() {
  const { user } = useSession();
  const q = useApi(() => api.get<{ settings: GatewaySettings }>('/admin/email-gateway'), []);
  const save = useAction();
  const test = useAction();

  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<Provider>('GMAIL');
  const [senderEmail, setSenderEmail] = useState('');
  const [senderName, setSenderName] = useState('BashaBari');
  const [secret, setSecret] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecurity, setSmtpSecurity] = useState<Security>('STARTTLS');
  const [smtpUser, setSmtpUser] = useState('');
  const [testTo, setTestTo] = useState('');

  const s = q.data?.settings;
  useEffect(() => {
    if (!s) return;
    setEnabled(s.enabled);
    setProvider(s.provider);
    setSenderEmail(s.senderEmail || user?.email || '');
    setSenderName(s.senderName);
    if (s.provider === 'SMTP') {
      setSmtpHost(s.smtpHost);
      setSmtpPort(String(s.smtpPort));
      setSmtpSecurity(s.smtpSecurity);
    } else if (s.provider === 'BREVO_SMTP') {
      setSmtpPort(String(s.smtpPort));
    }
    setSmtpUser(s.provider === 'SMTP' || s.provider === 'BREVO_SMTP' ? s.smtpUser || '' : '');
    setTestTo((prev) => prev || user?.email || '');
  }, [s, user?.email]);

  if (q.loading && !s) return <Loading />;

  const help = HELP[provider];
  const secretSaved = Boolean(s?.savedSecrets?.includes(provider));
  const savedProvider = s?.provider ?? 'GMAIL';
  const unsavedProviderChange = Boolean(s) && provider !== savedProvider;

  const chooseProvider = (p: Provider) => {
    setProvider(p);
    setSecret('');
    if (p === 'SMTP') {
      if (s?.provider === 'SMTP') {
        setSmtpHost(s.smtpHost);
        setSmtpPort(String(s.smtpPort));
        setSmtpSecurity(s.smtpSecurity);
        setSmtpUser(s.smtpUser || '');
      } else {
        setSmtpHost('');
        setSmtpPort('587');
        setSmtpSecurity('STARTTLS');
        setSmtpUser('');
      }
    } else if (p === 'BREVO_SMTP') {
      setSmtpPort(s?.provider === 'BREVO_SMTP' ? String(s.smtpPort) : '587');
      setSmtpUser(s?.provider === 'BREVO_SMTP' ? s.smtpUser || '' : '');
    }
  };

  const onPortChange = (v: string) => {
    setSmtpPort(v);
    // Pick the usual security for well-known ports; the admin can still change it.
    if (v === '465') setSmtpSecurity('SSL');
    else if (v === '587' || v === '2525') setSmtpSecurity('STARTTLS');
  };

  const onSave = () =>
    save.run(async () => {
      const body: Record<string, unknown> = { enabled, provider, senderEmail, senderName, secret: secret || undefined };
      if (provider === 'SMTP') {
        Object.assign(body, { smtpHost, smtpPort: Number(smtpPort) || 587, smtpSecurity, smtpUser: smtpUser || undefined });
      } else if (provider === 'BREVO_SMTP') {
        Object.assign(body, { smtpPort: Number(smtpPort) || 587, smtpUser });
      }
      await api.put('/admin/email-gateway', body);
      setSecret('');
      q.reload();
      return enabled
        ? `Saved. Emails now go out through ${PROVIDER_NAME[provider]}. Send a test email to check it.`
        : 'Saved. The email gateway is off.';
    });

  const onTest = () =>
    test
      .run(async () => {
        const res = await api.post<{ to: string }>('/admin/email-gateway/test', { to: testTo || undefined });
        return `Test email sent to ${res.to}. Check that inbox (and spam).`;
      })
      .finally(() => q.reload());

  return (
    <Screen refreshing={q.refreshing} onRefresh={q.refresh} maxWidth={980}>
      <PageHeader title="Email gateway" subtitle="Choose the provider, save its key, and send a test. Keys are stored encrypted and never shown again." />
      <HeroCard
        eyebrow="Email gateway"
        title={s?.enabled ? `Sending with ${PROVIDER_NAME[savedProvider]}` : 'Email sending is off'}
        subtitle="BashaBari sends sign-up codes and tenant invites through this gateway."
        icon={s?.enabled ? 'mail' : 'mail-outline'}
      />
      <Feedback error={q.error} />

      <Card title="Provider" subtitle="Choose how BashaBari sends email. Each provider keeps its own saved key.">
        <Chips options={PROVIDERS} value={provider} onChange={chooseProvider} />
        {unsavedProviderChange ? (
          <Banner tone="info" text={`Press "Save settings" to switch from ${PROVIDER_NAME[savedProvider]} to ${PROVIDER_NAME[provider]}.`} />
        ) : null}
      </Card>

      <Card title={help.title} subtitle={help.subtitle}>
        <Toggle label="Send emails through this gateway" value={enabled} onChange={setEnabled} />
        <Field
          label={provider === 'GMAIL' ? 'Gmail address' : 'Sender email (From)'}
          value={senderEmail}
          onChangeText={setSenderEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder={provider === 'GMAIL' ? 'you@gmail.com' : 'no-reply@yourdomain.com'}
          hint={
            provider === 'BREVO_SMTP' || provider === 'BREVO_API'
              ? 'Must be a sender or domain you verified in Brevo → Senders, domains & dedicated IPs.'
              : undefined
          }
        />
        <Field label="Sender name" value={senderName} onChangeText={setSenderName} placeholder="BashaBari" />

        {provider === 'SMTP' ? (
          <>
            <Row>
              <View style={{ flex: 2, minWidth: 180 }}>
                <Field label="SMTP host" value={smtpHost} onChangeText={setSmtpHost} autoCapitalize="none" autoCorrect={false} placeholder="mail.yourdomain.com" />
              </View>
              <View style={{ flex: 1, minWidth: 100 }}>
                <Field label="Port" value={smtpPort} onChangeText={onPortChange} keyboardType="number-pad" placeholder="587" />
              </View>
            </Row>
            <Chips label="Encryption" options={SECURITY} value={smtpSecurity} onChange={setSmtpSecurity} />
            {smtpSecurity === 'NONE' ? <Banner tone="warning" text="Without encryption the password is sent in plain text. Use this only for a server on your own network." /> : null}
            <Field
              label="Username"
              value={smtpUser}
              onChangeText={setSmtpUser}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Usually your full email address"
              hint="Leave empty to use the sender email."
            />
          </>
        ) : null}

        {provider === 'BREVO_SMTP' ? (
          <>
            <KeyValue label="Server" value="smtp-relay.brevo.com" />
            <Chips
              label="Port"
              options={[
                { value: '587', label: '587 (STARTTLS)' },
                { value: '465', label: '465 (SSL)' },
                { value: '2525', label: '2525' },
              ]}
              value={(['587', '465', '2525'].includes(smtpPort) ? smtpPort : '587') as string}
              onChange={setSmtpPort}
            />
            <Field
              label="SMTP login"
              value={smtpUser}
              onChangeText={setSmtpUser}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="xxxxxx@smtp-brevo.com"
              hint='Shown as "Login" on the Brevo SMTP page. It is not your sender address.'
            />
          </>
        ) : null}

        <Field
          label={help.secretLabel}
          value={secret}
          onChangeText={setSecret}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={secretSaved ? `Saved (${s?.secretMask}). Type to replace.` : help.secretPlaceholder}
          hint={`${help.secretHint} It is stored encrypted and never shown again.`}
        />
        <Feedback notice={save.notice} error={save.error} />
        <Button label="Save settings" icon="save-outline" loading={save.busy} onPress={onSave} />
      </Card>

      <Card title="Send a test email" subtitle="Uses the saved settings. Save first if you changed anything.">
        <Field label="Send to" value={testTo} onChangeText={setTestTo} autoCapitalize="none" keyboardType="email-address" />
        <Feedback notice={test.notice} error={test.error} />
        <Button
          label="Send test email"
          icon="paper-plane-outline"
          variant="secondary"
          loading={test.busy}
          disabled={!s?.hasSecret}
          onPress={onTest}
        />
        {!s?.hasSecret ? <T variant="small">Save the {HELP[savedProvider].secretLabel.toLowerCase()} first.</T> : null}
      </Card>

      <Card title="Status">
        <KeyValue label="Gateway" value={<StatusBadge status={s?.enabled ? 'ACTIVE' : 'DRAFT'} label={s?.enabled ? 'On' : 'Off'} />} />
        <KeyValue label="Provider" value={PROVIDER_NAME[savedProvider]} />
        <KeyValue label="Sender" value={s?.senderEmail || 'Not set'} />
        {savedProvider === 'SMTP' || savedProvider === 'BREVO_SMTP' ? (
          <KeyValue label="Server" value={`${s?.smtpHost}:${s?.smtpPort} · ${s?.smtpSecurity}`} />
        ) : null}
        <KeyValue label={HELP[savedProvider].secretLabel} value={s?.hasSecret ? 'Saved (encrypted)' : 'Not set'} />
        <KeyValue
          label="Last test"
          value={
            s?.lastTestAt ? (
              <StatusBadge status={s.lastTestOk ? 'SUCCEEDED' : 'FAILED'} label={`${s.lastTestOk ? 'Worked' : 'Failed'} · ${formatDate(s.lastTestAt)}`} />
            ) : (
              'Never'
            )
          }
        />
        {s?.lastTestOk === false && s.lastTestError ? <Banner tone="error" text={s.lastTestError} /> : null}
      </Card>
    </Screen>
  );
}
