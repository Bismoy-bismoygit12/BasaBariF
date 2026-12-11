import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { checkDbHealth, prisma } from '../apps/api/src/lib/prisma.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { generateMonthlyInvoices } from '../apps/api/src/services/billingService.ts';
import { processProviderCallback, submitOfflinePaymentProof } from '../apps/api/src/services/paymentService.ts';
import { signProviderCallback } from '../apps/api/src/lib/providers/paymentProviders.ts';
import { getDhakaBillingPeriod } from '@bashabari/shared';

// Credentials below match prisma/seed.ts. Run `npm run db:seed` on a fresh database before this suite.
const HOMEOWNER = { identifier: 'tariq@bashabari.bd', password: 'Homeowner123!' };
const TENANT_PASSWORD = 'Tenant123!';
const ADMIN = { email: 'admin@bashabari.bd', password: process.env.ADMIN_BOOTSTRAP_PASSCODE || 'AdminDemo2026!' };

const dbCheck = await checkDbHealth();
const hasLivePostgres = dbCheck.dbStatus === 'connected';

describe.skipIf(!hasLivePostgres)('Live PostgreSQL End-to-End Acceptance Suite (AT-01..AT-06)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    // Remove what this suite creates so the dev database does not collect a new test unit and a new
    // pending proof on every run (these showed up as extra units and "N proofs waiting" in the app).
    await prisma.offlinePaymentProof.deleteMany({ where: { externalRef: { startsWith: 'TEST-PROOF-' } } });
    const testUnits = await prisma.unit.findMany({
      where: { unitCode: { startsWith: 'T' }, tenancies: { none: {} }, invitations: { every: { inviteeName: 'Samira Test' } }, property: { homeowner: { email: 'tariq@bashabari.bd' } } },
      select: { id: true, unitCode: true },
    });
    const ids = testUnits.filter((u) => /^T\d{1,5}$/.test(u.unitCode)).map((u) => u.id);
    if (ids.length) await prisma.unit.deleteMany({ where: { id: { in: ids } } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  // Mobile-style login: the API returns a bearer `token` when X-Client-Platform: mobile is sent.
  async function apiLogin(identifier: string, password: string, selectedRole: 'HOMEOWNER' | 'TENANT') {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'BashabariClient',
        'X-Client-Platform': 'mobile',
      },
      body: JSON.stringify({ identifier, password, selectedRole }),
    });
    const body = (await res.json()) as { token?: string; error?: string; user?: { id: string } };
    return { status: res.status, body };
  }

  async function adminCookie(): Promise<string> {
    const res = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BashabariClient' },
      body: JSON.stringify(ADMIN),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') || '';
    return setCookie.split(';')[0];
  }

  function bearer(token: string, extra: Record<string, string> = {}) {
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...extra };
  }

  it('AT-01/AT-05: Role mismatch guidance and turnover HomeID isolation on BD-DHK-GUL-101', async () => {
    const mismatch = await apiLogin('arafat@example.bd', TENANT_PASSWORD, 'HOMEOWNER');
    expect(mismatch.status).toBe(403);
    expect(mismatch.body.error).toBe('ROLE_MISMATCH');

    const prevLogin = await apiLogin('nusrat.old@example.bd', TENANT_PASSWORD, 'TENANT');
    expect(prevLogin.status).toBe(200);
    const prevInvoices = await fetch(`${baseUrl}/api/v1/tenant/invoices`, { headers: bearer(prevLogin.body.token!) });
    const prevJson = (await prevInvoices.json()) as { items: Array<{ tenantName: string }> };
    expect(prevJson.items.length).toBeGreaterThan(0);
    // The former tenant only sees their own closed tenancy, never the current tenant's invoices
    expect(prevJson.items.every((i) => i.tenantName !== 'Arafat Karim')).toBe(true);
  });

  it('AT-02/AT-03/AT-04: BDT 15,000 - 5,000 = 10,000 remaining, idempotent replay, unconfirmed proof invariance', async () => {
    const period = getDhakaBillingPeriod();
    await generateMonthlyInvoices({ billingPeriod: period });

    const arafat = await apiLogin('arafat@example.bd', TENANT_PASSWORD, 'TENANT');
    expect(arafat.status).toBe(200);
    const token = arafat.body.token!;

    const invRes = await fetch(`${baseUrl}/api/v1/tenant/invoices`, { headers: bearer(token) });
    const invJson = (await invRes.json()) as {
      items: Array<{ id: string; totalAmountPaisa: number; paidAmountPaisa: number; remainingAmountPaisa: number }>;
    };
    const currentInv = invJson.items.find((i) => i.totalAmountPaisa === 1_500_000);
    expect(currentInv).toBeDefined();
    expect(currentInv!.paidAmountPaisa).toBe(500_000);
    expect(currentInv!.remainingAmountPaisa).toBe(1_000_000);

    // Unconfirmed offline proof must NOT change remaining balance
    const beforeRemaining = currentInv!.remainingAmountPaisa;
    await submitOfflinePaymentProof({
      invoiceId: currentInv!.id,
      tenantUserId: arafat.body.user!.id,
      method: 'BANK',
      amountBdt: 2000,
      externalRef: `TEST-PROOF-${Date.now()}`,
      paidDate: '2026-11-28',
    });
    const afterProof = await prisma.invoice.findUniqueOrThrow({ where: { id: currentInv!.id } });
    expect(Number(afterProof.remainingAmountPaisa)).toBe(beforeRemaining);

    // Replaying an already-confirmed attempt must remain idempotent
    const existingAttempt = await prisma.paymentAttempt.findFirst({
      where: { invoiceId: currentInv!.id, status: 'CONFIRMED' },
    });
    if (existingAttempt?.providerTxnId) {
      await processProviderCallback({
        provider: existingAttempt.provider,
        attemptId: existingAttempt.id,
        providerTxnId: existingAttempt.providerTxnId,
        outcome: 'SUCCESS',
      });
      const afterReplay = await prisma.invoice.findUniqueOrThrow({ where: { id: currentInv!.id } });
      expect(Number(afterReplay.remainingAmountPaisa)).toBe(beforeRemaining);
    }
  });

  it('AT-06: Draft CMS privacy for public vs admin and suspension session revocation', async () => {
    const anonDraft = await fetch(`${baseUrl}/api/v1/public/cms/draft-eid-notice?preview=1&lang=EN`);
    expect(anonDraft.status).toBe(403);

    const cookie = await adminCookie();
    const adminPreview = await fetch(`${baseUrl}/api/v1/public/cms/draft-eid-notice?preview=1&lang=EN`, {
      headers: { Cookie: cookie },
    });
    expect(adminPreview.status).toBe(200);

    // Suspending a user revokes their sessions immediately; reactivation restores sign-in
    const rafiq = await apiLogin('rafiq@example.bd', TENANT_PASSWORD, 'TENANT');
    expect(rafiq.status).toBe(200);
    const adminHeaders = { Cookie: cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'BashabariClient' };
    const suspend = await fetch(`${baseUrl}/api/v1/admin/users/${rafiq.body.user!.id}/suspend`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: 'Acceptance test suspension' }),
    });
    expect(suspend.status).toBe(200);
    const meAfter = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: bearer(rafiq.body.token!) });
    expect(meAfter.status).toBe(401);
    const reactivate = await fetch(`${baseUrl}/api/v1/admin/users/${rafiq.body.user!.id}/reactivate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: 'Acceptance test reactivation' }),
    });
    expect(reactivate.status).toBe(200);
    expect((await apiLogin('rafiq@example.bd', TENANT_PASSWORD, 'TENANT')).status).toBe(200);
  });

  it('SEC-01: payment callbacks without a valid signature never confirm a payment', async () => {
    const rafiq = await apiLogin('rafiq@example.bd', TENANT_PASSWORD, 'TENANT');
    const invoices = (await (await fetch(`${baseUrl}/api/v1/tenant/invoices?status=OVERDUE`, { headers: bearer(rafiq.body.token!) })).json()) as {
      items: Array<{ id: string; remainingAmountPaisa: number }>;
    };
    const inv = invoices.items[0];
    expect(inv).toBeDefined();

    const checkout = await fetch(`${baseUrl}/api/v1/tenant/payments/checkout`, {
      method: 'POST',
      headers: bearer(rafiq.body.token!),
      body: JSON.stringify({ invoiceId: inv.id, method: 'BKASH', amountBdt: 1, idempotencyKey: `sec01-${Date.now()}` }),
    });
    expect(checkout.status).toBe(201);
    const attempt = (await checkout.json()) as { attemptId: string };
    const callbackBody = { attemptId: attempt.attemptId, providerTxnId: `FORGED-${Date.now()}`, outcome: 'SUCCESS' };
    const postCallback = (headers: Record<string, string> = {}) =>
      fetch(`${baseUrl}/api/v1/payments/callback/bkash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(callbackBody),
      });

    const prevSecret = process.env.WEBHOOK_SIGNING_SECRET;
    try {
      delete process.env.WEBHOOK_SIGNING_SECRET;
      expect((await postCallback()).status).toBe(503);

      process.env.WEBHOOK_SIGNING_SECRET = 'test-webhook-secret-123';
      expect((await postCallback()).status).toBe(401);
      expect((await postCallback({ 'X-Bashabari-Signature': 'deadbeef' })).status).toBe(401);

      const unchanged = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
      expect(Number(unchanged.remainingAmountPaisa)).toBe(inv.remainingAmountPaisa);

      const signature = signProviderCallback({ provider: 'bkash', ...callbackBody }, 'test-webhook-secret-123');
      const signed = await postCallback({ 'X-Bashabari-Signature': signature });
      expect(signed.status).toBe(200);
      const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
      expect(Number(paid.remainingAmountPaisa)).toBe(inv.remainingAmountPaisa - 100);
    } finally {
      if (prevSecret === undefined) delete process.env.WEBHOOK_SIGNING_SECRET;
      else process.env.WEBHOOK_SIGNING_SECRET = prevSecret;
    }
  });

  it('SEC-02: an invitation cannot overwrite the password of an existing tenant account', async () => {
    const owner = await apiLogin(HOMEOWNER.identifier, HOMEOWNER.password, 'HOMEOWNER');
    const props = (await (await fetch(`${baseUrl}/api/v1/homeowner/properties`, { headers: bearer(owner.body.token!) })).json()) as {
      properties: Array<{ id: string }>;
    };
    const unitRes = await fetch(`${baseUrl}/api/v1/homeowner/units`, {
      method: 'POST',
      headers: bearer(owner.body.token!),
      body: JSON.stringify({ propertyId: props.properties[0].id, unitCode: `T${Date.now() % 100000}`, defaultRentBdt: 1000, defaultServiceChargeBdt: 0 }),
    });
    const unit = ((await unitRes.json()) as { unit: { id: string } }).unit;

    const prevDev = process.env.BASHABARI_DEV_MODE;
    process.env.BASHABARI_DEV_MODE = 'true';
    let invite: { invitationId: string; rawToken: string; devOtpCode?: string };
    try {
      const inviteRes = await fetch(`${baseUrl}/api/v1/homeowner/invitations`, {
        method: 'POST',
        headers: bearer(owner.body.token!),
        body: JSON.stringify({
          unitId: unit.id,
          tenantName: 'Samira Test',
          tenantPhone: '01911000333',
          monthlyRentBdt: 1000,
          fixedServiceChargeBdt: 0,
          moveInDate: '2026-12-01',
        }),
      });
      expect(inviteRes.status).toBe(201);
      invite = (await inviteRes.json()) as typeof invite;
    } finally {
      if (prevDev === undefined) delete process.env.BASHABARI_DEV_MODE;
      else process.env.BASHABARI_DEV_MODE = prevDev;
    }
    expect(invite.devOtpCode).toMatch(/^\d{6}$/);

    const accept = await fetch(`${baseUrl}/api/v1/auth/invite/${invite.rawToken}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Platform': 'mobile' },
      body: JSON.stringify({ otpCode: invite.devOtpCode, fullName: 'Hijacker', password: 'NewPassword123' }),
    });
    expect(accept.status).toBe(409);
    expect(((await accept.json()) as { error: string }).error).toBe('EXISTING_ACCOUNT_PASSWORD_REQUIRED');

    expect((await apiLogin('samira@example.bd', TENANT_PASSWORD, 'TENANT')).status).toBe(200);
    expect((await apiLogin('samira@example.bd', 'NewPassword123', 'TENANT')).status).toBe(401);

    await fetch(`${baseUrl}/api/v1/homeowner/invitations/${invite.invitationId}/revoke`, {
      method: 'POST',
      headers: bearer(owner.body.token!),
    });
  });

  it('SEC-03: password recovery never returns the reset token outside explicit dev mode, and never for admins', async () => {
    const prevDev = process.env.BASHABARI_DEV_MODE;
    const recover = async (identifier: string) =>
      (await (
        await fetch(`${baseUrl}/api/v1/auth/recovery/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier }),
        })
      ).json()) as { sent: boolean; devResetToken?: string };
    try {
      delete process.env.BASHABARI_DEV_MODE;
      expect((await recover('arafat@example.bd')).devResetToken).toBeUndefined();
      process.env.BASHABARI_DEV_MODE = 'true';
      expect((await recover('arafat@example.bd')).devResetToken).toBeTruthy();
      expect((await recover(ADMIN.email)).devResetToken).toBeUndefined();
    } finally {
      if (prevDev === undefined) delete process.env.BASHABARI_DEV_MODE;
      else process.env.BASHABARI_DEV_MODE = prevDev;
    }
  });

  it('SEC-04: invite OTP guesses are capped per invitation across all IPs', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await fetch(`${baseUrl}/api/v1/auth/invite/not-a-real-token-sec04/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i}` },
        body: JSON.stringify({ otpCode: '000000', fullName: 'Guess', password: 'Guessing123' }),
      });
      statuses.push(res.status);
    }
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});
