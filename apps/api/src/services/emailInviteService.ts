import { z } from 'zod';
import { AccountStatus, InvitationMethod, InvitationStatus, LanguageCode, TenancyStatus, UserRole } from '@prisma/client';
import { bdPhoneSchema, bdtToPaisa, normalizeBangladeshPhone } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from '../lib/crypto.ts';
import { isDevModeEnabled } from '../lib/devMode.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { createUserSession } from './authService.ts';
import { appBaseUrl } from './notificationService.ts';
import { sendEmail } from './emailGatewayService.ts';

/** How long an emailed invite link stays valid. */
export const EMAIL_INVITE_TTL_HOURS = 48;

const optionalMoney = (max: number) => z.number().nonnegative().max(max).optional();

export const emailInviteSchema = z.object({
  unitId: z.string().min(1),
  tenantName: z.string().trim().min(2).max(120),
  tenantEmail: z.string().trim().toLowerCase().email().max(180),
  tenantPhone: bdPhoneSchema.optional().or(z.literal('')),
  /** Rent terms. Required when the unit is vacant; ignored when the tenant joins an existing tenancy as a roommate. */
  monthlyRentBdt: z.number().positive().max(10_000_000).optional(),
  fixedServiceChargeBdt: optionalMoney(1_000_000),
  securityDepositBdt: optionalMoney(50_000_000),
  advanceRentBdt: optionalMoney(50_000_000),
  openingArrearsBdt: optionalMoney(50_000_000),
  moveInDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dueDay: z.number().int().min(1).max(28).optional(),
  language: z.nativeEnum(LanguageCode).default(LanguageCode.EN),
});

export const emailInviteAcceptSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('NEW'),
    fullName: z.string().trim().min(2).max(120),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    language: z.nativeEnum(LanguageCode).default(LanguageCode.EN),
  }),
  z.object({
    mode: z.literal('EXISTING'),
    password: z.string().min(1).max(128),
  }),
]);

type Invite = NonNullable<Awaited<ReturnType<typeof prisma.tenantInvitation.findUnique>>>;

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  const keep = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${keep}${'•'.repeat(Math.max(2, Math.min(6, local.length - keep.length)))}@${domain}`;
}

function inviteUrl(rawToken: string): string {
  const base = appBaseUrl();
  // Deep-link base is "bashabari://" (three slashes after the path join), a web base has no trailing slash.
  return base.endsWith('://') ? `${base}/join/${rawToken}` : `${base}/join/${encodeURIComponent(rawToken)}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

async function deliverInviteEmail(params: {
  to: string;
  inviteeName: string;
  homeownerName: string;
  propertyName: string;
  unitCode: string;
  joining: boolean;
  url: string;
}): Promise<{ emailSent: boolean; emailError?: string }> {
  const heading = params.joining ? `Join your home at ${params.propertyName}` : `Your new home at ${params.propertyName}`;
  const line = `${params.homeownerName} invited you to BashaBari for ${params.propertyName}, unit ${params.unitCode}. Open the link to set your password and see your rent, invoices and receipts.`;
  try {
    await sendEmail({
      to: params.to,
      subject: `${params.homeownerName} invited you to BashaBari`,
      text: `Hi ${params.inviteeName},\n\n${line}\n\n${params.url}\n\nThe link works once and expires in ${EMAIL_INVITE_TTL_HOURS} hours.`,
      html: `<!doctype html><html><body style="margin:0;background:#fbfaf8;font-family:Segoe UI,Arial,sans-serif;">
<div style="max-width:480px;margin:24px auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 8px 24px rgba(124,45,18,.10)">
<div style="background:#c2410c;background:linear-gradient(135deg,#ea580c,#c2410c 55%,#7c2d12);padding:24px;color:#fff">
<div style="font-size:17px;font-weight:800;letter-spacing:-.3px">Basha<span style="color:#fed7aa">Bari</span></div>
<div style="font-size:22px;font-weight:800;margin-top:4px">${escapeHtml(heading)}</div></div>
<div style="padding:24px;color:#334155;font-size:15px;line-height:22px">Hi ${escapeHtml(params.inviteeName)},<br/><br/>${escapeHtml(line)}
<div style="text-align:center;margin:24px 0"><a href="${escapeHtml(params.url)}" style="background:#ea580c;color:#fff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:14px;display:inline-block">Set up my account</a></div>
<div style="font-size:12px;color:#94a3b8">This link works once and expires in ${EMAIL_INVITE_TTL_HOURS} hours. If you were not expecting it, ignore this email.</div></div></div></body></html>`,
    });
    return { emailSent: true };
  } catch (err) {
    return { emailSent: false, emailError: err instanceof Error ? err.message : 'Email could not be sent.' };
  }
}

async function loadUnitForHomeowner(homeownerId: string, unitId: string) {
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, property: { homeownerId } },
    include: { property: true },
  });
  if (!unit) throw new DomainError(404, 'UNIT_NOT_FOUND', 'Unit not found.');
  return unit;
}

async function assertEmailUsableForTenant(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  if (user && user.role !== UserRole.TENANT) {
    throw new DomainError(
      409,
      'EMAIL_NOT_TENANT',
      'This email belongs to a homeowner or administrator account. Ask the tenant for a different email address.',
    );
  }
}

interface InviteData {
  unitId: string;
  inviteeName: string;
  inviteeEmail: string;
  inviteePhone: string | null;
  language: LanguageCode;
  monthlyRentPaisa: bigint;
  fixedServicePaisa: bigint;
  securityDepositPaisa: bigint;
  advanceRentPaisa: bigint;
  openingArrearsPaisa: bigint;
  dueDay: number;
  moveInDate: Date;
}

/** Creates the invite row and emails the link. Shared by new invites and resends. */
async function createAndSend(
  homeownerId: string,
  data: InviteData,
  replaceIds: string[],
) {
  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + EMAIL_INVITE_TTL_HOURS * 60 * 60 * 1000);
  const created = await prisma.$transaction(async (tx) => {
    if (replaceIds.length) {
      await tx.tenantInvitation.updateMany({
        where: { id: { in: replaceIds }, status: { in: [InvitationStatus.PENDING, InvitationStatus.EXPIRED] } },
        data: { status: InvitationStatus.REVOKED, revokedAt: new Date() },
      });
    }
    return tx.tenantInvitation.create({
      data: {
        ...data,
        homeownerId,
        method: InvitationMethod.EMAIL_LINK,
        tokenDigest: sha256Hex(rawToken),
        // Email invites have no OTP: opening the link proves the inbox. Store an unguessable placeholder.
        otpDigest: sha256Hex(generateOpaqueToken(32)),
        status: InvitationStatus.PENDING,
        expiresAt,
      },
      include: { unit: { include: { property: true } }, homeowner: { select: { fullName: true } } },
    });
  });

  const activeTenancy = await prisma.tenancy.findFirst({ where: { unitId: created.unitId, status: TenancyStatus.ACTIVE } });
  const url = inviteUrl(rawToken);
  const delivery = await deliverInviteEmail({
    to: created.inviteeEmail!,
    inviteeName: created.inviteeName,
    homeownerName: created.homeowner.fullName,
    propertyName: created.unit.property.name,
    unitCode: created.unit.unitCode,
    joining: Boolean(activeTenancy),
    url,
  });

  return {
    invitationId: created.id,
    homeId: created.unit.homeId,
    inviteeEmail: created.inviteeEmail,
    joinsExistingTenancy: Boolean(activeTenancy),
    expiresAt: created.expiresAt.toISOString(),
    emailSent: delivery.emailSent,
    emailError: delivery.emailError,
    /** Only in local dev mode, so the flow can be tested without a working email gateway. */
    devInviteUrl: isDevModeEnabled() ? url : undefined,
  };
}

export async function issueEmailInvitation(homeownerId: string, input: z.infer<typeof emailInviteSchema>) {
  const unit = await loadUnitForHomeowner(homeownerId, input.unitId);
  const email = input.tenantEmail;
  await assertEmailUsableForTenant(email);

  const activeTenancy = await prisma.tenancy.findFirst({
    where: { unitId: unit.id, status: TenancyStatus.ACTIVE },
    include: { members: { include: { user: { select: { email: true } } } } },
  });
  if (activeTenancy?.members.some((m) => m.user.email === email)) {
    throw new DomainError(409, 'ALREADY_A_TENANT', 'This person already lives in this unit on BashaBari.');
  }
  if (!activeTenancy && (input.monthlyRentBdt === undefined || !input.moveInDate)) {
    throw new DomainError(400, 'TERMS_REQUIRED', 'This unit is vacant. Enter the monthly rent and move-in date for the new tenancy.');
  }

  const phone = input.tenantPhone ? normalizeBangladeshPhone(input.tenantPhone) : null;

  // Re-inviting the same email to the same unit replaces the earlier pending link.
  const previous = await prisma.tenantInvitation.findMany({
    where: { unitId: unit.id, inviteeEmail: email, method: InvitationMethod.EMAIL_LINK, status: InvitationStatus.PENDING },
    select: { id: true },
  });

  const terms = activeTenancy
    ? {
        monthlyRentPaisa: activeTenancy.monthlyRentPaisa,
        fixedServicePaisa: activeTenancy.fixedServiceChargePaisa,
        securityDepositPaisa: BigInt(0),
        advanceRentPaisa: BigInt(0),
        openingArrearsPaisa: BigInt(0),
        dueDay: activeTenancy.dueDay,
        moveInDate: activeTenancy.moveInDate,
      }
    : {
        monthlyRentPaisa: BigInt(bdtToPaisa(input.monthlyRentBdt!)),
        fixedServicePaisa: BigInt(bdtToPaisa(input.fixedServiceChargeBdt ?? 0)),
        securityDepositPaisa: BigInt(bdtToPaisa(input.securityDepositBdt ?? 0)),
        advanceRentPaisa: BigInt(bdtToPaisa(input.advanceRentBdt ?? 0)),
        openingArrearsPaisa: BigInt(bdtToPaisa(input.openingArrearsBdt ?? 0)),
        dueDay: input.dueDay ?? 10,
        moveInDate: new Date(`${input.moveInDate}T00:00:00+06:00`),
      };

  return createAndSend(
    homeownerId,
    {
      unitId: unit.id,
      inviteeName: input.tenantName,
      inviteeEmail: email,
      inviteePhone: phone,
      language: input.language,
      ...terms,
    },
    previous.map((p) => p.id),
  );
}

export async function resendEmailInvitation(homeownerId: string, invitationId: string) {
  const existing = await prisma.tenantInvitation.findFirst({ where: { id: invitationId, homeownerId } });
  if (!existing || existing.method !== InvitationMethod.EMAIL_LINK || !existing.inviteeEmail) {
    throw new DomainError(404, 'INVITATION_NOT_FOUND', 'Invitation not found.');
  }
  if (existing.status === InvitationStatus.ACCEPTED) {
    throw new DomainError(409, 'INVITATION_ALREADY_ACCEPTED', 'This invitation was already accepted.');
  }
  await assertEmailUsableForTenant(existing.inviteeEmail);
  const result = await createAndSend(
    homeownerId,
    {
      unitId: existing.unitId,
      inviteeName: existing.inviteeName,
      inviteeEmail: existing.inviteeEmail,
      inviteePhone: existing.inviteePhone,
      language: existing.language,
      monthlyRentPaisa: existing.monthlyRentPaisa,
      fixedServicePaisa: existing.fixedServicePaisa,
      securityDepositPaisa: existing.securityDepositPaisa,
      advanceRentPaisa: existing.advanceRentPaisa,
      openingArrearsPaisa: existing.openingArrearsPaisa,
      dueDay: existing.dueDay,
      moveInDate: existing.moveInDate,
    },
    [existing.id],
  );
  return { status: 'REISSUED' as const, ...result };
}

/** Throws a clear error for any link that can no longer be used. Marks newly expired links. */
async function loadUsableInvite(rawToken: string): Promise<Invite> {
  const inv = await prisma.tenantInvitation.findUnique({ where: { tokenDigest: sha256Hex(rawToken || '') } });
  if (!inv || inv.method !== InvitationMethod.EMAIL_LINK || !inv.inviteeEmail) {
    throw new DomainError(404, 'INVITATION_NOT_FOUND', 'This invite link is not valid. Check that you opened the full link from the email.');
  }
  if (inv.status === InvitationStatus.ACCEPTED) {
    throw new DomainError(410, 'INVITATION_USED', 'This invite link was already used. Sign in with your email and password.');
  }
  if (inv.status === InvitationStatus.REVOKED) {
    throw new DomainError(410, 'INVITATION_REVOKED', 'This invite was cancelled or replaced by a newer one. Ask your homeowner for a new invite.');
  }
  if (inv.status === InvitationStatus.EXPIRED || inv.expiresAt.getTime() <= Date.now()) {
    if (inv.status === InvitationStatus.PENDING) {
      await prisma.tenantInvitation.updateMany({ where: { id: inv.id, status: InvitationStatus.PENDING }, data: { status: InvitationStatus.EXPIRED } });
    }
    throw new DomainError(410, 'INVITATION_EXPIRED', 'This invite link has expired. Ask your homeowner to send a new one.');
  }
  return inv;
}

export async function inspectEmailInvitation(rawToken: string) {
  const inv = await loadUsableInvite(rawToken);
  const [unit, homeowner, account, activeTenancy] = await Promise.all([
    prisma.unit.findUnique({ where: { id: inv.unitId }, include: { property: true } }),
    prisma.user.findUnique({ where: { id: inv.homeownerId }, select: { fullName: true } }),
    prisma.user.findUnique({ where: { email: inv.inviteeEmail! }, select: { role: true, fullName: true } }),
    prisma.tenancy.findFirst({ where: { unitId: inv.unitId, status: TenancyStatus.ACTIVE }, select: { id: true } }),
  ]);
  return {
    id: inv.id,
    homeId: unit?.homeId ?? '',
    propertyName: unit?.property.name ?? '',
    unitCode: unit?.unitCode ?? '',
    homeownerName: homeowner?.fullName ?? 'Your homeowner',
    inviteeName: inv.inviteeName,
    emailMasked: maskEmail(inv.inviteeEmail!),
    /** The invitee already has a BashaBari tenant account: they sign in instead of creating one. */
    accountExists: account?.role === UserRole.TENANT,
    blockedAccount: Boolean(account && account.role !== UserRole.TENANT),
    joinsExistingTenancy: Boolean(activeTenancy),
    monthlyRentPaisa: Number(inv.monthlyRentPaisa),
    fixedServicePaisa: Number(inv.fixedServicePaisa),
    securityDepositPaisa: Number(inv.securityDepositPaisa),
    moveInDate: inv.moveInDate.toISOString().slice(0, 10),
    dueDay: inv.dueDay,
    expiresAt: inv.expiresAt.toISOString(),
  };
}

export async function acceptEmailInvitation(params: {
  rawToken: string;
  body: z.infer<typeof emailInviteAcceptSchema>;
  clientType: 'WEB' | 'MOBILE';
  userAgent?: string;
}) {
  const inv = await loadUsableInvite(params.rawToken);
  const email = inv.inviteeEmail!;
  const existing = await prisma.user.findUnique({ where: { email } });

  let passwordHashForNew: string | null = null;
  if (existing) {
    if (existing.role !== UserRole.TENANT) {
      throw new DomainError(409, 'EMAIL_NOT_TENANT', 'This email belongs to a homeowner or administrator account and cannot join as a tenant.');
    }
    if (params.body.mode !== 'EXISTING') {
      throw new DomainError(409, 'ACCOUNT_EXISTS', 'You already have a BashaBari account. Sign in with your password to add this home.');
    }
    // Never change an existing account's password: the person proves they own it instead.
    const ok = await verifyPassword(params.body.password, existing.passwordHash);
    if (!ok) throw new DomainError(401, 'WRONG_PASSWORD', 'That password is not right for this account.');
    if (existing.status === AccountStatus.SUSPENDED) {
      throw new DomainError(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended. Please contact platform support.');
    }
  } else {
    if (params.body.mode !== 'NEW') {
      throw new DomainError(409, 'NO_ACCOUNT', 'There is no account for this email yet. Create your password instead.');
    }
    passwordHashForNew = await hashPassword(params.body.password);
  }

  const result = await prisma.$transaction(async (tx) => {
    // Lock the unit so two invites for an empty unit cannot both create a tenancy.
    await tx.$queryRaw`SELECT "id" FROM "units" WHERE "id" = ${inv.unitId} FOR UPDATE`;

    // Claim the link exactly once.
    const claimed = await tx.tenantInvitation.updateMany({
      where: { id: inv.id, status: InvitationStatus.PENDING, expiresAt: { gt: new Date() } },
      data: { status: InvitationStatus.ACCEPTED, acceptedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new DomainError(410, 'INVITATION_USED', 'This invite link was already used. Sign in with your email and password.');
    }

    let user;
    if (existing) {
      user = await tx.user.update({ where: { id: existing.id }, data: { contactVerified: true } });
    } else {
      const body = params.body as Extract<typeof params.body, { mode: 'NEW' }>;
      const phoneFree = inv.inviteePhone ? !(await tx.user.findUnique({ where: { phoneNormalized: inv.inviteePhone } })) : false;
      user = await tx.user.create({
        data: {
          fullName: body.fullName,
          email,
          phoneNormalized: phoneFree ? inv.inviteePhone : null,
          passwordHash: passwordHashForNew!,
          role: UserRole.TENANT,
          status: AccountStatus.ACTIVE,
          language: body.language,
          contactVerified: true,
        },
      });
    }

    const active = await tx.tenancy.findFirst({ where: { unitId: inv.unitId, status: TenancyStatus.ACTIVE } });
    let tenancyId: string;
    let joined: boolean;
    if (active) {
      if (active.homeownerId !== inv.homeownerId) {
        throw new DomainError(409, 'UNIT_CHANGED_OWNER', 'This unit is no longer managed by the homeowner who invited you.');
      }
      const already = await tx.tenancyMember.findUnique({ where: { tenancyId_userId: { tenancyId: active.id, userId: user.id } } });
      if (already) {
        throw new DomainError(409, 'ALREADY_A_TENANT', 'You are already a tenant of this home. Sign in to see it.');
      }
      await tx.tenancyMember.create({ data: { tenancyId: active.id, userId: user.id, role: 'CO_TENANT' } });
      tenancyId = active.id;
      joined = true;
    } else {
      const tenancy = await tx.tenancy.create({
        data: {
          unitId: inv.unitId,
          homeownerId: inv.homeownerId,
          tenantId: user.id,
          status: TenancyStatus.ACTIVE,
          monthlyRentPaisa: inv.monthlyRentPaisa,
          fixedServiceChargePaisa: inv.fixedServicePaisa,
          securityDepositPaisa: inv.securityDepositPaisa,
          advanceRentPaisa: inv.advanceRentPaisa,
          openingArrearsPaisa: inv.openingArrearsPaisa,
          dueDay: inv.dueDay,
          moveInDate: inv.moveInDate,
          preferredLanguage: user.language,
        },
      });
      await tx.reminderSchedule.create({
        data: {
          tenancyId: tenancy.id,
          enabled: true,
          channelsJson: ['EMAIL', 'SMS', 'WHATSAPP'],
          invoiceDay: 1,
          preDueDay: 5,
          dueDay: inv.dueDay,
          firstOverdueDay: Math.min(28, inv.dueDay + 2),
          repeatOverdueIntervalDays: 5,
        },
      });
      tenancyId = tenancy.id;
      joined = false;
    }

    await tx.tenantInvitation.update({ where: { id: inv.id }, data: { tenancyId, acceptedById: user.id } });
    return { user, tenancyId, joined };
  });

  const session = await createUserSession(result.user.id, params.clientType, params.userAgent);
  return {
    session,
    tenancyId: result.tenancyId,
    joinedExistingTenancy: result.joined,
    user: {
      id: result.user.id,
      fullName: result.user.fullName,
      email: result.user.email,
      phone: result.user.phoneNormalized,
      role: result.user.role,
      status: result.user.status,
      language: result.user.language,
    },
  };
}
