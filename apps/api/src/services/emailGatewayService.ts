import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { prisma } from '../lib/prisma.ts';
import { generateOtpCode, getSessionSecret, sha256Hex } from '../lib/crypto.ts';
import { DomainError } from '../middleware/errorHandler.ts';

const SETTINGS_ID = 'default';
const CODE_TTL_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;
const RESEND_COOLDOWN_SECONDS = 60;

/* ---------- Secret encryption (AES-256-GCM, key derived from SESSION_SECRET) ---------- */

function encryptionKey(): Buffer {
  const base = process.env.EMAIL_SETTINGS_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (!base || base.length < 16) {
    throw new DomainError(
      503,
      'ENCRYPTION_KEY_MISSING',
      'Set SESSION_SECRET (at least 16 characters) in .env before saving email gateway credentials.',
    );
  }
  return crypto.createHash('sha256').update(`bashabari-email-gateway:${base}`).digest();
}

function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptSecret(stored: string): string {
  const [v, iv, tag, data] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

/* ---------- Settings ---------- */

export const EMAIL_PROVIDERS = ['GMAIL', 'SMTP', 'BREVO_SMTP', 'BREVO_API'] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];
export const SMTP_SECURITY = ['SSL', 'STARTTLS', 'NONE'] as const;
type SmtpSecurity = (typeof SMTP_SECURITY)[number];

const PROVIDER_LABEL: Record<EmailProvider, string> = {
  GMAIL: 'Gmail',
  SMTP: 'The SMTP server',
  BREVO_SMTP: 'Brevo SMTP',
  BREVO_API: 'Brevo',
};

const BREVO_SMTP_HOST = 'smtp-relay.brevo.com';
const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function isProvider(v: unknown): v is EmailProvider {
  return typeof v === 'string' && (EMAIL_PROVIDERS as readonly string[]).includes(v);
}

export const emailGatewayUpdateSchema = z
  .object({
    enabled: z.boolean(),
    provider: z.enum(EMAIL_PROVIDERS).default('GMAIL'),
    senderEmail: z.string().trim().toLowerCase().email().max(180),
    senderName: z.string().trim().min(1).max(120).default('BashaBari'),
    smtpHost: z.string().trim().max(255).optional(),
    smtpPort: z.coerce.number().int().min(1).max(65535).optional(),
    smtpSecurity: z.enum(SMTP_SECURITY).optional(),
    smtpUser: z.string().trim().max(180).optional(),
    /** Password, app password, SMTP key or API key for the chosen provider. Leave empty to keep the saved one. */
    secret: z.string().max(500).optional(),
    /** Older name for `secret` (Gmail app password). */
    appPassword: z.string().max(500).optional(),
  })
  .transform((v) => {
    const raw = (v.secret ?? v.appPassword ?? '').trim();
    // Google shows app passwords in groups of four; spaces are never part of any of these secrets.
    const secret = raw ? (v.provider === 'GMAIL' ? raw.replace(/\s+/g, '') : raw) : undefined;
    return { ...v, secret };
  });

export const emailGatewayTestSchema = z.object({
  to: z.string().trim().toLowerCase().email().max(180).optional(),
});

type Row = NonNullable<Awaited<ReturnType<typeof loadRow>>>;

async function loadRow() {
  return prisma.emailGatewaySetting.findUnique({ where: { id: SETTINGS_ID } });
}

function credentialMap(row: { credentialsEncrypted: unknown } | null | undefined): Partial<Record<EmailProvider, string>> {
  const raw = row?.credentialsEncrypted;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Partial<Record<EmailProvider, string>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isProvider(k) && typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

function currentProvider(row: { provider: string } | null | undefined): EmailProvider {
  return isProvider(row?.provider) ? row!.provider : 'GMAIL';
}

const SECRET_MASK = '••••••••••••';

export async function getEmailGatewaySettings() {
  const row = await loadRow();
  const provider = currentProvider(row);
  const creds = credentialMap(row);
  const hasSecret = Boolean(creds[provider]);
  return {
    enabled: row?.enabled ?? false,
    provider,
    smtpHost: row?.smtpHost ?? 'smtp.gmail.com',
    smtpPort: row?.smtpPort ?? 465,
    smtpSecurity: (row?.smtpSecurity as SmtpSecurity) ?? 'SSL',
    smtpUser: row?.smtpUser ?? null,
    senderEmail: row?.senderEmail ?? null,
    senderName: row?.senderName ?? 'BashaBari',
    hasSecret,
    /** Providers that already have a saved (encrypted) secret. The secrets themselves are never returned. */
    savedSecrets: EMAIL_PROVIDERS.filter((p) => Boolean(creds[p])),
    secretMask: hasSecret ? SECRET_MASK : null,
    // Older field names, kept for compatibility.
    hasPassword: hasSecret,
    passwordMask: hasSecret ? SECRET_MASK : null,
    lastTestAt: row?.lastTestAt?.toISOString() ?? null,
    lastTestOk: row?.lastTestOk ?? null,
    lastTestError: row?.lastTestError ?? null,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  };
}

function secretMissingMessage(provider: EmailProvider): string {
  switch (provider) {
    case 'GMAIL':
      return 'Enter the Gmail app password before turning the gateway on.';
    case 'SMTP':
      return 'Enter the SMTP password before turning the gateway on.';
    case 'BREVO_SMTP':
      return 'Enter the Brevo SMTP key before turning the gateway on.';
    case 'BREVO_API':
      return 'Enter the Brevo API key before turning the gateway on.';
  }
}

/** Works out the connection details each provider really uses, so stale values from another provider never leak in. */
function resolveConnection(input: z.infer<typeof emailGatewayUpdateSchema>) {
  switch (input.provider) {
    case 'GMAIL':
      return { smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecurity: 'SSL' as SmtpSecurity, smtpUser: input.senderEmail };
    case 'BREVO_SMTP': {
      const port = input.smtpPort && [465, 587, 2525].includes(input.smtpPort) ? input.smtpPort : 587;
      const user = input.smtpUser?.trim();
      if (!user) throw new DomainError(400, 'SMTP_USER_REQUIRED', 'Enter your Brevo SMTP login (Brevo → Settings → SMTP & API).');
      return { smtpHost: BREVO_SMTP_HOST, smtpPort: port, smtpSecurity: (port === 465 ? 'SSL' : 'STARTTLS') as SmtpSecurity, smtpUser: user };
    }
    case 'BREVO_API':
      return { smtpHost: 'api.brevo.com', smtpPort: 443, smtpSecurity: 'SSL' as SmtpSecurity, smtpUser: null };
    case 'SMTP': {
      const host = input.smtpHost?.trim();
      if (!host || host.length < 3 || /[\s/]/.test(host)) {
        throw new DomainError(400, 'SMTP_HOST_REQUIRED', 'Enter the SMTP server name, for example mail.yourdomain.com.');
      }
      const port = input.smtpPort ?? 587;
      const security: SmtpSecurity = input.smtpSecurity ?? (port === 465 ? 'SSL' : 'STARTTLS');
      const user = input.smtpUser?.trim() || input.senderEmail;
      return { smtpHost: host, smtpPort: port, smtpSecurity: security, smtpUser: user };
    }
  }
}

export async function saveEmailGatewaySettings(input: z.infer<typeof emailGatewayUpdateSchema>, actorId: string) {
  const existing = await loadRow();
  const conn = resolveConnection(input);
  const creds = credentialMap(existing);
  if (input.secret) creds[input.provider] = encryptSecret(input.secret);
  if (input.enabled && !creds[input.provider]) {
    throw new DomainError(400, 'SECRET_REQUIRED', secretMissingMessage(input.provider));
  }
  const providerChanged = existing ? existing.provider !== input.provider : false;
  const data = {
    enabled: input.enabled,
    provider: input.provider,
    ...conn,
    senderEmail: input.senderEmail,
    senderName: input.senderName,
    credentialsEncrypted: creds as Record<string, string>,
    updatedById: actorId,
    // A test result belongs to the settings it was run with.
    ...(providerChanged || input.secret ? { lastTestAt: null, lastTestOk: null, lastTestError: null } : {}),
  };
  await prisma.emailGatewaySetting.upsert({ where: { id: SETTINGS_ID }, update: data, create: { id: SETTINGS_ID, ...data } });
  await prisma.adminAuditLog
    .create({
      data: {
        actorId,
        action: 'EMAIL_GATEWAY_UPDATED',
        targetType: 'EMAIL_GATEWAY',
        targetId: SETTINGS_ID,
        metadataJson: {
          enabled: input.enabled,
          provider: input.provider,
          senderEmail: input.senderEmail,
          secretChanged: Boolean(input.secret),
        },
      },
    })
    .catch(() => undefined);
  return getEmailGatewaySettings();
}

export async function isEmailGatewayEnabled(): Promise<boolean> {
  const row = await loadRow();
  return Boolean(row?.enabled && row.senderEmail && credentialMap(row)[currentProvider(row)]);
}

function savedSecret(row: Row): string {
  const provider = currentProvider(row);
  const enc = credentialMap(row)[provider];
  if (!row.senderEmail || !enc) {
    throw new DomainError(
      400,
      'EMAIL_GATEWAY_INCOMPLETE',
      row.senderEmail ? secretMissingMessage(provider).replace('turning the gateway on', 'sending') : 'Enter the sender email address first.',
    );
  }
  try {
    return decryptSecret(enc);
  } catch {
    throw new DomainError(
      500,
      'EMAIL_SECRET_UNREADABLE',
      'The saved email secret cannot be read (SESSION_SECRET changed?). Enter it again in Admin → Email.',
    );
  }
}

function buildTransport(row: Row, secret: string) {
  const security = (row.smtpSecurity as SmtpSecurity) || 'SSL';
  return nodemailer.createTransport({
    host: row.smtpHost,
    port: row.smtpPort,
    secure: security === 'SSL',
    requireTLS: security === 'STARTTLS',
    ignoreTLS: security === 'NONE',
    auth: { user: row.smtpUser || row.senderEmail!, pass: secret },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

async function sendViaBrevoApi(row: Row, apiKey: string, params: { to: string; subject: string; text: string; html?: string }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: row.senderName, email: row.senderEmail },
        to: [{ email: params.to }],
        subject: params.subject,
        textContent: params.text,
        ...(params.html ? { htmlContent: params.html } : {}),
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string };
    if (!res.ok) {
      throw new Error(`${res.status}${body.code ? ` ${body.code}` : ''}: ${body.message || res.statusText}`);
    }
    return { messageId: body.messageId ?? '' };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('Brevo did not answer within 20 seconds.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendEmail(params: { to: string; subject: string; text: string; html?: string }, opts: { ignoreEnabled?: boolean } = {}) {
  const row = await loadRow();
  if (!row || (!row.enabled && !opts.ignoreEnabled)) {
    throw new DomainError(503, 'EMAIL_GATEWAY_DISABLED', 'The email gateway is turned off. An administrator can turn it on in the admin panel.');
  }
  const secret = savedSecret(row);
  if (currentProvider(row) === 'BREVO_API') return sendViaBrevoApi(row, secret, params);
  const info = await buildTransport(row, secret).sendMail({
    from: { name: row.senderName, address: row.senderEmail! },
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
  return { messageId: info.messageId };
}

export async function sendGatewayTestEmail(to: string | undefined, actorEmail: string | null) {
  const row = await loadRow();
  const recipient = to || actorEmail || row?.senderEmail;
  if (!recipient) throw new DomainError(400, 'RECIPIENT_REQUIRED', 'Enter an email address to send the test to.');
  const label = PROVIDER_LABEL[currentProvider(row)];
  try {
    const result = await sendEmail(
      {
        to: recipient,
        subject: 'BashaBari email gateway test',
        text: `This is a test email from your BashaBari admin panel. Your email gateway (${label}) is working.`,
        html: emailHtml('Email gateway works', `This is a test email from your BashaBari admin panel. Your email gateway (${escapeHtml(label)}) is working.`),
      },
      { ignoreEnabled: true },
    );
    await prisma.emailGatewaySetting.update({
      where: { id: SETTINGS_ID },
      data: { lastTestAt: new Date(), lastTestOk: true, lastTestError: null },
    });
    return { ok: true, to: recipient, messageId: result.messageId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (row) {
      await prisma.emailGatewaySetting.update({
        where: { id: SETTINGS_ID },
        data: { lastTestAt: new Date(), lastTestOk: false, lastTestError: message.slice(0, 500) },
      });
    }
    if (err instanceof DomainError) throw err;
    const smtpBlocked = currentProvider(row) !== 'BREVO_API' && /timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH/i.test(message);
    throw new DomainError(
      502,
      'EMAIL_SEND_FAILED',
      smtpBlocked
        ? `${label} could not be reached (${message}). Some hosts, including Render's free plan, block email (SMTP) ports. Choose "Brevo API" instead: it sends over HTTPS and works on those hosts.`
        : `${label} did not accept the message: ${message}`,
    );
  }
}

/* ---------- Email verification ---------- */

function emailHtml(title: string, body: string, code?: string): string {
  return `<!doctype html><html><body style="margin:0;background:#fbfaf8;font-family:Segoe UI,Arial,sans-serif;">
<div style="max-width:480px;margin:24px auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 8px 24px rgba(124,45,18,.10)">
<div style="background:#c2410c;background:linear-gradient(135deg,#ea580c,#c2410c 55%,#7c2d12);padding:24px;color:#fff">
<div style="font-size:17px;font-weight:800;letter-spacing:-.3px">Basha<span style="color:#fed7aa">Bari</span></div>
<div style="font-size:22px;font-weight:800;margin-top:4px">${title}</div></div>
<div style="padding:24px;color:#334155;font-size:15px;line-height:22px">${body}
${code ? `<div style="margin:20px 0;text-align:center;font-size:34px;letter-spacing:10px;font-weight:800;color:#9a3412;background:#fff7ed;border-radius:14px;padding:16px">${code}</div>` : ''}
<div style="font-size:12px;color:#94a3b8">If you did not ask for this, you can ignore this email.</div></div></div></body></html>`;
}

/** True when this user still has to confirm their email before using their portal. */
export async function isEmailVerificationRequired(user: { role: string; contactVerified?: boolean | null; email?: string | null }) {
  if (user.role !== 'HOMEOWNER' || user.contactVerified || !user.email) return false;
  return isEmailGatewayEnabled();
}

export async function sendEmailVerificationCode(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.email) throw new DomainError(400, 'NO_EMAIL', 'This account has no email address.');
  if (user.contactVerified) return { alreadyVerified: true, sentTo: user.email };

  const last = await prisma.emailVerificationCode.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < RESEND_COOLDOWN_SECONDS * 1000) {
    const wait = Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - (Date.now() - last.createdAt.getTime())) / 1000);
    throw new DomainError(429, 'RESEND_TOO_SOON', `Please wait ${wait} seconds before asking for a new code.`);
  }

  const code = generateOtpCode();
  await prisma.emailVerificationCode.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } });
  await prisma.emailVerificationCode.create({
    data: {
      userId,
      email: user.email,
      codeDigest: sha256Hex(`${userId}:${code}:${getSessionSecret()}`),
      expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
    },
  });

  try {
    await sendEmail({
      to: user.email,
      subject: `${code} is your BashaBari verification code`,
      text: `Hi ${user.fullName},\n\nYour BashaBari verification code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
      html: emailHtml(
        'Verify your email',
        `Hi ${escapeHtml(user.fullName)}, enter this code in BashaBari to confirm your email. It expires in ${CODE_TTL_MINUTES} minutes.`,
        code,
      ),
    });
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw new DomainError(502, 'EMAIL_SEND_FAILED', 'We could not send the verification email. Please try again in a minute.');
  }
  return { alreadyVerified: false, sentTo: user.email };
}

export async function confirmEmailVerificationCode(userId: string, code: string) {
  const clean = code.replace(/\D/g, '');
  const rec = await prisma.emailVerificationCode.findFirst({
    where: { userId, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!rec || rec.expiresAt.getTime() < Date.now()) {
    throw new DomainError(400, 'CODE_EXPIRED', 'This code has expired. Ask for a new one.');
  }
  if (rec.attempts >= MAX_CODE_ATTEMPTS) {
    throw new DomainError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong tries. Ask for a new code.');
  }
  const expected = Buffer.from(rec.codeDigest);
  const actual = Buffer.from(sha256Hex(`${userId}:${clean}:${getSessionSecret()}`));
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    await prisma.emailVerificationCode.update({ where: { id: rec.id }, data: { attempts: { increment: 1 } } });
    throw new DomainError(400, 'CODE_INVALID', 'That code is not right. Check the email and try again.');
  }
  await prisma.$transaction([
    prisma.emailVerificationCode.update({ where: { id: rec.id }, data: { consumedAt: new Date() } }),
    prisma.user.update({ where: { id: userId }, data: { contactVerified: true } }),
  ]);
  return { verified: true };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
