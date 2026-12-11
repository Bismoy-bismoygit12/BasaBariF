import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import net from 'node:net';
import { AddressInfo } from 'node:net';

const { checkDbHealth, prisma } = await import('../apps/api/src/lib/prisma.ts');
const gateway = await import('../apps/api/src/services/emailGatewayService.ts');
const { emailGatewayUpdateSchema, getEmailGatewaySettings, saveEmailGatewaySettings, sendEmail, isEmailGatewayEnabled } = gateway;

const dbCheck = await checkDbHealth();
const hasLivePostgres = dbCheck.dbStatus === 'connected';
const ACTOR = 'email-gateway-test';

/** A tiny SMTP server (no TLS) that records what it receives, so the custom SMTP path is tested for real. */
function startFakeSmtp() {
  const received: Array<{ auth: string; from: string; to: string[]; data: string }> = [];
  const server = net.createServer((socket) => {
    let auth = '';
    let from = '';
    let to: string[] = [];
    let inData = false;
    let data = '';
    let buffer = '';
    socket.write('220 fake.smtp ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end === -1) return;
        data = buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        inData = false;
        received.push({ auth, from, to, data });
        socket.write('250 2.0.0 queued as FAKE1\r\n');
      }
      let idx: number;
      while (!inData && (idx = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) socket.write('250-fake.smtp\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (upper.startsWith('AUTH PLAIN ')) {
          auth = Buffer.from(line.slice(11), 'base64').toString('utf8');
          socket.write('235 2.7.0 ok\r\n');
        } else if (upper.startsWith('MAIL FROM')) {
          from = line;
          socket.write('250 ok\r\n');
        } else if (upper.startsWith('RCPT TO')) {
          to.push(line);
          socket.write('250 ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 go ahead\r\n');
          // Data may already be in the buffer.
          socket.emit('data', Buffer.alloc(0));
        } else if (upper === 'QUIT') {
          socket.end('221 bye\r\n');
        } else if (upper === 'RSET' || upper === 'NOOP') socket.write('250 ok\r\n');
        else socket.write('502 not implemented\r\n');
      }
    });
    socket.on('error', () => undefined);
  });
  return new Promise<{ server: net.Server; port: number; received: typeof received }>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port, received }));
  });
}

describe.skipIf(!hasLivePostgres)('Email gateway providers (Gmail, custom SMTP, Brevo)', () => {
  let original: Awaited<ReturnType<typeof prisma.emailGatewaySetting.findUnique>> = null;

  beforeAll(async () => {
    // The gateway is a single settings row: keep the real one and put it back afterwards.
    original = await prisma.emailGatewaySetting.findUnique({ where: { id: 'default' } });
    await prisma.emailGatewaySetting.deleteMany({ where: { id: 'default' } });
  });

  afterAll(async () => {
    await prisma.emailGatewaySetting.deleteMany({ where: { id: 'default' } });
    if (original) {
      const { credentialsEncrypted, ...rest } = original;
      await prisma.emailGatewaySetting.create({ data: { ...rest, credentialsEncrypted: (credentialsEncrypted ?? undefined) as any } });
    }
    await prisma.adminAuditLog.deleteMany({ where: { actorId: ACTOR } }).catch(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const save = (body: Record<string, unknown>) => saveEmailGatewaySettings(emailGatewayUpdateSchema.parse(body), ACTOR);

  it('refuses to turn on without a secret, and never returns a saved secret', async () => {
    await expect(save({ enabled: true, provider: 'GMAIL', senderEmail: 'owner@gmail.com' })).rejects.toMatchObject({
      code: 'SECRET_REQUIRED',
    });
    const settings = await save({ enabled: false, provider: 'GMAIL', senderEmail: 'owner@gmail.com', secret: 'abcd efgh ijkl mnop' });
    expect(settings.hasSecret).toBe(true);
    expect(settings.savedSecrets).toEqual(['GMAIL']);
    expect(JSON.stringify(settings)).not.toContain('abcdefghijklmnop');
    const row = await prisma.emailGatewaySetting.findUniqueOrThrow({ where: { id: 'default' } });
    expect(JSON.stringify(row.credentialsEncrypted)).not.toContain('abcdefghijklmnop');
    // Gmail always uses Google's server, whatever the form sends.
    expect(row.smtpHost).toBe('smtp.gmail.com');
    expect(row.smtpPort).toBe(465);
    expect(row.smtpSecurity).toBe('SSL');
  });

  it('keeps one secret per provider, so switching never sends the Gmail password elsewhere', async () => {
    await expect(
      save({ enabled: true, provider: 'BREVO_API', senderEmail: 'no-reply@example.test' }),
    ).rejects.toMatchObject({ code: 'SECRET_REQUIRED' });
    await expect(
      save({ enabled: false, provider: 'BREVO_SMTP', senderEmail: 'no-reply@example.test', secret: 'k' }),
    ).rejects.toMatchObject({ code: 'SMTP_USER_REQUIRED' });
    await expect(
      save({ enabled: false, provider: 'SMTP', senderEmail: 'no-reply@example.test', smtpHost: '', secret: 'p' }),
    ).rejects.toMatchObject({ code: 'SMTP_HOST_REQUIRED' });

    const brevo = await save({
      enabled: false,
      provider: 'BREVO_SMTP',
      senderEmail: 'no-reply@example.test',
      smtpUser: '9a1b2c@smtp-brevo.com',
      smtpPort: 465,
      secret: 'brevo-smtp-key',
    });
    expect(brevo.smtpHost).toBe('smtp-relay.brevo.com');
    expect(brevo.smtpPort).toBe(465);
    expect(brevo.smtpSecurity).toBe('SSL');
    expect(brevo.savedSecrets.sort()).toEqual(['BREVO_SMTP', 'GMAIL']);

    // Back to Gmail without typing the password again: the Gmail one is still there.
    const gmail = await save({ enabled: true, provider: 'GMAIL', senderEmail: 'owner@gmail.com' });
    expect(gmail.enabled).toBe(true);
    expect(gmail.hasSecret).toBe(true);
    expect(await isEmailGatewayEnabled()).toBe(true);
  });

  it('sends through a custom SMTP server with the saved username and password', async () => {
    const smtp = await startFakeSmtp();
    try {
      const settings = await save({
        enabled: true,
        provider: 'SMTP',
        senderEmail: 'no-reply@example.test',
        senderName: 'Bashabari Test',
        smtpHost: '127.0.0.1',
        smtpPort: smtp.port,
        smtpSecurity: 'NONE',
        smtpUser: 'smtp-user',
        secret: 'smtp-pass',
      });
      expect(settings.provider).toBe('SMTP');
      await sendEmail({ to: 'tenant@example.test', subject: 'Hello', text: 'Body text' });
      expect(smtp.received).toHaveLength(1);
      const mail = smtp.received[0];
      expect(mail.auth).toBe('\u0000smtp-user\u0000smtp-pass');
      expect(mail.from).toContain('no-reply@example.test');
      expect(mail.to[0]).toContain('tenant@example.test');
      expect(mail.data).toContain('Subject: Hello');
    } finally {
      smtp.server.close();
    }
  });

  it('sends through the Brevo API with the api-key header', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ messageId: '<brevo-1@smtp-relay>' }), { status: 201 });
    });
    await save({ enabled: true, provider: 'BREVO_API', senderEmail: 'no-reply@example.test', secret: 'xkeysib-test-key' });
    const result = await sendEmail({ to: 'tenant@example.test', subject: 'Hi', text: 'Text', html: '<b>Html</b>' });
    expect(result.messageId).toBe('<brevo-1@smtp-relay>');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((calls[0].init.headers as Record<string, string>)['api-key']).toBe('xkeysib-test-key');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({
      sender: { email: 'no-reply@example.test' },
      to: [{ email: 'tenant@example.test' }],
      subject: 'Hi',
      htmlContent: '<b>Html</b>',
    });
  });

  it('reports a Brevo API rejection clearly', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ code: 'unauthorized', message: 'Key not found' }), { status: 401 }));
    await expect(gateway.sendGatewayTestEmail('tenant@example.test', null)).rejects.toMatchObject({
      code: 'EMAIL_SEND_FAILED',
      message: expect.stringContaining('Key not found'),
    });
    const settings = await getEmailGatewaySettings();
    expect(settings.lastTestOk).toBe(false);
    expect(settings.lastTestError).toContain('401');
  });

  it('does not send when the gateway is off', async () => {
    await save({ enabled: false, provider: 'BREVO_API', senderEmail: 'no-reply@example.test' });
    await expect(sendEmail({ to: 'x@example.test', subject: 's', text: 't' })).rejects.toMatchObject({
      code: 'EMAIL_GATEWAY_DISABLED',
    });
    expect(await isEmailGatewayEnabled()).toBe(false);
  });
});
