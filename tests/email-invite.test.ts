import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Never send real email from tests, even when the admin has switched the gateway on in the dev database.
vi.mock('../apps/api/src/services/emailGatewayService.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../apps/api/src/services/emailGatewayService.ts')>()),
  sendEmail: async () => {
    throw new Error('Email sending is switched off in tests.');
  },
}));
import http from 'node:http';
import { AddressInfo } from 'node:net';
import crypto from 'node:crypto';

// Dev mode returns the invite link in the API response, so the flow is testable without a real mailbox.
process.env.BASHABARI_DEV_MODE = 'true';
process.env.APP_URL = 'http://localhost:8081';

const { checkDbHealth, prisma } = await import('../apps/api/src/lib/prisma.ts');
const { createApiApp } = await import('../apps/api/src/app.ts');
const { resetRateLimitsForTests } = await import('../apps/api/src/middleware/rateLimit.ts');
const { generateMonthlyInvoices } = await import('../apps/api/src/services/billingService.ts');
const { getDhakaBillingPeriod } = await import('@bashabari/shared');

const HOMEOWNER = { identifier: 'tariq@bashabari.bd', password: 'Homeowner123!' };
const EXISTING_TENANT = { email: 'samira@example.bd', password: 'Tenant123!' };
const OTHER_TENANT = { email: 'rafiq@example.bd', password: 'Tenant123!' };

const dbCheck = await checkDbHealth();
const hasLivePostgres = dbCheck.dbStatus === 'connected';

const run = crypto.randomBytes(3).toString('hex');

/** Removes everything this suite creates (also from earlier interrupted runs), so the dev database stays clean. */
async function cleanupInviteTestData() {
  const tenancies = `SELECT t."id" FROM "tenancies" t JOIN "units" u ON u."id" = t."unitId" JOIN "properties" p ON p."id" = u."propertyId" WHERE p."name" LIKE 'Invite Test House %'`;
  const invoices = `SELECT "id" FROM "invoices" WHERE "tenancyId" IN (${tenancies})`;
  const statements = [
    `DELETE FROM "payment_attempts" WHERE "invoiceId" IN (${invoices})`,
    `DELETE FROM "payment_ledger" WHERE "tenancyId" IN (${tenancies})`,
    `DELETE FROM "invoices" WHERE "tenancyId" IN (${tenancies})`,
    `DELETE FROM "tenancies" WHERE "id" IN (${tenancies})`,
    `DELETE FROM "properties" WHERE "name" LIKE 'Invite Test House %'`,
    `DELETE FROM "users" WHERE "email" LIKE 'invite-%@example.test' OR "email" LIKE 'other-owner-%@example.test'`,
  ];
  for (const sql of statements) await prisma.$executeRawUnsafe(sql);
}
const newEmail = (label: string) => `invite-${label}-${run}@example.test`;

describe.skipIf(!hasLivePostgres)('Email invite links (single-use, per person, roommates)', () => {
  let server: http.Server;
  let baseUrl: string;
  let ownerToken: string;
  let propertyId: string;

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'BashabariClient',
        'X-Client-Platform': 'mobile',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  }

  async function login(identifier: string, password: string, selectedRole: 'HOMEOWNER' | 'TENANT') {
    const r = await call('POST', '/auth/login', { identifier, password, selectedRole });
    return r;
  }

  async function newUnit(code: string) {
    const r = await call('POST', '/homeowner/units', { propertyId, unitCode: `${code}-${run}`, defaultRentBdt: 12000, defaultServiceChargeBdt: 2000 }, ownerToken);
    expect(r.status).toBe(201);
    return r.body.unit.id as string;
  }

  const vacantTerms = { monthlyRentBdt: 15000, fixedServiceChargeBdt: 2500, moveInDate: '2026-12-01', dueDay: 10 };

  async function invite(unitId: string, email: string, extra: Record<string, unknown> = vacantTerms, token = ownerToken) {
    return call('POST', '/homeowner/invitations/email', { unitId, tenantName: 'Test Tenant', tenantEmail: email, ...extra }, token);
  }

  function tokenOf(devInviteUrl: string) {
    expect(devInviteUrl).toMatch(/^http:\/\/localhost:8081\/join\//);
    return decodeURIComponent(devInviteUrl.split('/join/')[1]);
  }

  beforeAll(async () => {
    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await cleanupInviteTestData();
    resetRateLimitsForTests();
    const owner = await login(HOMEOWNER.identifier, HOMEOWNER.password, 'HOMEOWNER');
    expect(owner.status).toBe(200);
    ownerToken = owner.body.token;
    const prop = await call('POST', '/homeowner/properties', { name: `Invite Test House ${run}`, addressLine: 'Road 1, Banani', area: 'Banani', city: 'Dhaka' }, ownerToken);
    expect(prop.status).toBe(201);
    propertyId = prop.body.property.id;
  });

  beforeEach(() => resetRateLimitsForTests());

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanupInviteTestData();
    // Samira (seed tenant) was added to a test unit; that membership was removed with the test tenancy above.
    await prisma.$disconnect();
  });

  it('needs rent terms for a vacant unit and rejects homeowner/admin emails', async () => {
    const unitId = await newUnit('A');
    const noTerms = await invite(unitId, newEmail('noterms'), {});
    expect(noTerms.status).toBe(400);
    expect(noTerms.body.error).toBe('TERMS_REQUIRED');

    const ownerEmail = await invite(unitId, 'tariq@bashabari.bd');
    expect(ownerEmail.status).toBe(409);
    expect(ownerEmail.body.error).toBe('EMAIL_NOT_TENANT');

    const bad = await invite(unitId, 'not-an-email');
    expect(bad.status).toBe(400);
  });

  it('new tenant: link verifies email, sets password, links unit, then is single-use', async () => {
    const unitId = await newUnit('B');
    const email = newEmail('new');
    const inv = await invite(unitId, email);
    expect(inv.status).toBe(201);
    expect(inv.body.joinsExistingTenancy).toBe(false);
    expect(typeof inv.body.emailSent).toBe('boolean');
    const token = tokenOf(inv.body.devInviteUrl);

    const look = await call('GET', `/auth/join/${encodeURIComponent(token)}`);
    expect(look.status).toBe(200);
    expect(look.body.invitation.accountExists).toBe(false);
    expect(look.body.invitation.emailMasked).not.toContain(email.split('@')[0]);
    expect(look.body.invitation.monthlyRentPaisa).toBe(1_500_000);

    // The old phone/OTP endpoint must not accept an email-link token.
    const viaOld = await call('GET', `/auth/invite/${encodeURIComponent(token)}`);
    expect(viaOld.status).toBe(404);

    const wrongMode = await call('POST', `/auth/join/${encodeURIComponent(token)}/accept`, { mode: 'EXISTING', password: 'whatever1' });
    expect(wrongMode.status).toBe(409);
    expect(wrongMode.body.error).toBe('NO_ACCOUNT');

    const shortPw = await call('POST', `/auth/join/${encodeURIComponent(token)}/accept`, { mode: 'NEW', fullName: 'New Person', password: 'short' });
    expect(shortPw.status).toBe(400);

    const ok = await call('POST', `/auth/join/${encodeURIComponent(token)}/accept`, { mode: 'NEW', fullName: 'New Person', password: 'NewTenant123!' });
    expect(ok.status).toBe(201);
    expect(ok.body.user.role).toBe('TENANT');
    expect(ok.body.joinedExistingTenancy).toBe(false);
    const tenantToken = ok.body.token as string;

    const user = await prisma.user.findUnique({ where: { email } });
    expect(user?.contactVerified).toBe(true);

    const dash = await call('GET', '/tenant/dashboard', undefined, tenantToken);
    expect(dash.status).toBe(200);
    expect(dash.body.tenancy.id).toBe(ok.body.tenancyId);

    // Logs in with email + password afterwards.
    const relog = await login(email, 'NewTenant123!', 'TENANT');
    expect(relog.status).toBe(200);

    // Used link no longer works, for viewing or accepting.
    const again = await call('GET', `/auth/join/${encodeURIComponent(token)}`);
    expect(again.status).toBe(410);
    expect(again.body.error).toBe('INVITATION_USED');
    const reuse = await call('POST', `/auth/join/${encodeURIComponent(token)}/accept`, { mode: 'NEW', fullName: 'Someone Else', password: 'Another123!' });
    expect(reuse.status).toBe(410);
  });

  it('roommates: a second person joins the same tenancy and sees its invoices; others cannot', async () => {
    const unitId = await newUnit('C');
    const first = await invite(unitId, newEmail('room1'));
    const a = await call('POST', `/auth/join/${encodeURIComponent(tokenOf(first.body.devInviteUrl))}/accept`, { mode: 'NEW', fullName: 'Roommate One', password: 'Roommate123!' });
    expect(a.status).toBe(201);

    // Occupied unit: no rent terms needed, the invite joins the existing tenancy.
    const roommateEmail = newEmail('room2');
    const second = await invite(unitId, roommateEmail, {});
    expect(second.status).toBe(201);
    expect(second.body.joinsExistingTenancy).toBe(true);
    const look = await call('GET', `/auth/join/${encodeURIComponent(tokenOf(second.body.devInviteUrl))}`);
    expect(look.body.invitation.joinsExistingTenancy).toBe(true);
    const b = await call('POST', `/auth/join/${encodeURIComponent(tokenOf(second.body.devInviteUrl))}/accept`, { mode: 'NEW', fullName: 'Roommate Two', password: 'Roommate123!' });
    expect(b.status).toBe(201);
    expect(b.body.joinedExistingTenancy).toBe(true);
    expect(b.body.tenancyId).toBe(a.body.tenancyId);

    const tenancies = await prisma.tenancy.findMany({ where: { unitId } });
    expect(tenancies).toHaveLength(1);
    const members = await prisma.tenancyMember.findMany({ where: { tenancyId: a.body.tenancyId } });
    expect(members.map((m) => m.role).sort()).toEqual(['CO_TENANT', 'PRIMARY']);

    // Inviting someone who already lives there is refused.
    const dup = await invite(unitId, roommateEmail, {});
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('ALREADY_A_TENANT');

    // Both roommates see the same invoice; an unrelated tenant does not.
    await generateMonthlyInvoices({ billingPeriod: getDhakaBillingPeriod(), propertyId });
    const invA = await call('GET', '/tenant/invoices', undefined, a.body.token);
    const invB = await call('GET', '/tenant/invoices', undefined, b.body.token);
    expect(invA.status).toBe(200);
    const idsA = (invA.body.items as Array<{ id: string }>).map((i) => i.id);
    const idsB = (invB.body.items as Array<{ id: string }>).map((i) => i.id);
    expect(idsA.length).toBeGreaterThan(0);
    expect(idsB).toEqual(idsA);

    const other = await login(OTHER_TENANT.email, OTHER_TENANT.password, 'TENANT');
    const invOther = await call('GET', '/tenant/invoices', undefined, other.body.token);
    const idsOther = (invOther.body.items as Array<{ id: string }>).map((i) => i.id);
    expect(idsOther.some((id) => idsA.includes(id))).toBe(false);

    // Payments: the roommate may open checkout for the shared invoice, the stranger may not.
    const checkoutB = await call('POST', '/tenant/payments/checkout', { invoiceId: idsA[0], method: 'BKASH', amountBdt: 100, idempotencyKey: `roommate-${run}-b` }, b.body.token);
    expect([200, 201]).toContain(checkoutB.status);
    const checkoutOther = await call('POST', '/tenant/payments/checkout', { invoiceId: idsA[0], method: 'BKASH', amountBdt: 100, idempotencyKey: `roommate-${run}-x` }, other.body.token);
    expect([403, 404]).toContain(checkoutOther.status);
  });

  it('existing account: must sign in with the current password, which is never changed', async () => {
    const unitId = await newUnit('D');
    const inv = await invite(unitId, EXISTING_TENANT.email);
    expect(inv.status).toBe(201);
    const token = encodeURIComponent(tokenOf(inv.body.devInviteUrl));

    const look = await call('GET', `/auth/join/${token}`);
    expect(look.body.invitation.accountExists).toBe(true);

    const asNew = await call('POST', `/auth/join/${token}/accept`, { mode: 'NEW', fullName: 'Hijacker', password: 'Hijack12345!' });
    expect(asNew.status).toBe(409);
    expect(asNew.body.error).toBe('ACCOUNT_EXISTS');

    const wrong = await call('POST', `/auth/join/${token}/accept`, { mode: 'EXISTING', password: 'WrongPassword1' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('WRONG_PASSWORD');

    // The failed tries did not use up the link.
    const still = await call('GET', `/auth/join/${token}`);
    expect(still.status).toBe(200);

    const ok = await call('POST', `/auth/join/${token}/accept`, { mode: 'EXISTING', password: EXISTING_TENANT.password });
    expect(ok.status).toBe(201);
    const samira = await prisma.user.findUnique({ where: { email: EXISTING_TENANT.email } });
    const memberships = await prisma.tenancyMember.findMany({ where: { userId: samira!.id } });
    expect(memberships.some((m) => m.tenancyId === ok.body.tenancyId)).toBe(true);

    // Old password still works, the attempted "Hijack" password does not.
    expect((await login(EXISTING_TENANT.email, EXISTING_TENANT.password, 'TENANT')).status).toBe(200);
    expect((await login(EXISTING_TENANT.email, 'Hijack12345!', 'TENANT')).status).toBe(401);
  });

  it('revoked, replaced, expired and unknown links stop working', async () => {
    const unitId = await newUnit('E');

    const r1 = await invite(unitId, newEmail('revoke'));
    const t1 = encodeURIComponent(tokenOf(r1.body.devInviteUrl));
    expect((await call('POST', `/homeowner/invitations/${r1.body.invitationId}/revoke`, {}, ownerToken)).status).toBe(200);
    const g1 = await call('GET', `/auth/join/${t1}`);
    expect(g1.status).toBe(410);
    expect(g1.body.error).toBe('INVITATION_REVOKED');
    expect((await call('POST', `/homeowner/invitations/${r1.body.invitationId}/revoke`, {}, ownerToken)).status).toBe(409);

    // Resend makes a fresh link and kills the old one.
    const r2 = await invite(unitId, newEmail('resend'));
    const t2 = encodeURIComponent(tokenOf(r2.body.devInviteUrl));
    const re = await call('POST', `/homeowner/invitations/${r2.body.invitationId}/reissue`, {}, ownerToken);
    expect(re.status).toBe(200);
    expect(re.body.status).toBe('REISSUED');
    expect((await call('GET', `/auth/join/${t2}`)).body.error).toBe('INVITATION_REVOKED');
    expect((await call('GET', `/auth/join/${encodeURIComponent(tokenOf(re.body.devInviteUrl))}`)).status).toBe(200);

    // Inviting the same email again also replaces the earlier pending link.
    const r3a = await invite(unitId, newEmail('again'));
    const r3b = await invite(unitId, newEmail('again'));
    expect((await call('GET', `/auth/join/${encodeURIComponent(tokenOf(r3a.body.devInviteUrl))}`)).status).toBe(410);
    expect((await call('GET', `/auth/join/${encodeURIComponent(tokenOf(r3b.body.devInviteUrl))}`)).status).toBe(200);

    const r4 = await invite(unitId, newEmail('expire'));
    await prisma.tenantInvitation.update({ where: { id: r4.body.invitationId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const g4 = await call('GET', `/auth/join/${encodeURIComponent(tokenOf(r4.body.devInviteUrl))}`);
    expect(g4.status).toBe(410);
    expect(g4.body.error).toBe('INVITATION_EXPIRED');
    expect((await prisma.tenantInvitation.findUnique({ where: { id: r4.body.invitationId } }))?.status).toBe('EXPIRED');
    const a4 = await call('POST', `/auth/join/${encodeURIComponent(tokenOf(r4.body.devInviteUrl))}/accept`, { mode: 'NEW', fullName: 'Late Person', password: 'LatePerson123!' });
    expect(a4.status).toBe(410);
    // An expired invite can be re-sent.
    const re4 = await call('POST', `/homeowner/invitations/${r4.body.invitationId}/reissue`, {}, ownerToken);
    expect(re4.status).toBe(200);

    expect((await call('GET', '/auth/join/not-a-real-token')).status).toBe(404);
  });

  it("another homeowner cannot see, revoke or resend someone else's invites", async () => {
    const unitId = await newUnit('F');
    const inv = await invite(unitId, newEmail('mine'));
    const otherEmail = `other-owner-${run}@example.test`;
    const reg = await call('POST', '/auth/register/homeowner', {
      fullName: 'Other Owner',
      email: otherEmail,
      phone: `0171${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
      password: 'OtherOwner123!',
      language: 'EN',
    });
    expect(reg.status).toBe(201);
    const otherToken = reg.body.token as string;
    expect((await call('POST', `/homeowner/invitations/${inv.body.invitationId}/revoke`, {}, otherToken)).status).toBe(404);
    expect((await call('POST', `/homeowner/invitations/${inv.body.invitationId}/reissue`, {}, otherToken)).status).toBe(404);
    expect((await invite(unitId, newEmail('steal'), vacantTerms, otherToken)).status).toBe(404);
  });

  it('two people accepting invites for one empty unit at the same moment create one tenancy', async () => {
    const unitId = await newUnit('G');
    const x = await invite(unitId, newEmail('race1'));
    const y = await invite(unitId, newEmail('race2'));
    const [rx, ry] = await Promise.all([
      call('POST', `/auth/join/${encodeURIComponent(tokenOf(x.body.devInviteUrl))}/accept`, { mode: 'NEW', fullName: 'Racer One', password: 'RacerOne123!' }),
      call('POST', `/auth/join/${encodeURIComponent(tokenOf(y.body.devInviteUrl))}/accept`, { mode: 'NEW', fullName: 'Racer Two', password: 'RacerTwo123!' }),
    ]);
    expect(rx.status).toBe(201);
    expect(ry.status).toBe(201);
    const tenancies = await prisma.tenancy.findMany({ where: { unitId, status: 'ACTIVE' } });
    expect(tenancies).toHaveLength(1);
    expect(rx.body.tenancyId).toBe(ry.body.tenancyId);
  });

  it('the same link accepted twice at once is only used once', async () => {
    const unitId = await newUnit('H');
    const inv = await invite(unitId, newEmail('double'));
    const t = encodeURIComponent(tokenOf(inv.body.devInviteUrl));
    const results = await Promise.all([
      call('POST', `/auth/join/${t}/accept`, { mode: 'NEW', fullName: 'Double One', password: 'DoubleOne123!' }),
      call('POST', `/auth/join/${t}/accept`, { mode: 'NEW', fullName: 'Double Two', password: 'DoubleTwo123!' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.count({ where: { email: newEmail('double') } })).toBe(1);
  });
});
