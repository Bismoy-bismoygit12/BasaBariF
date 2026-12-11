import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { AccountStatus, InvitationMethod, InvitationStatus, TenancyStatus, UserRole } from '@prisma/client';
import { bdtToPaisa, isValidBangladeshPhone, normalizeBangladeshPhone } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { generateOpaqueToken, generateOtpCode, hashPassword, sha256Hex, verifyPassword } from '../lib/crypto.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { createUserSession } from './authService.ts';
import { isDevModeEnabled } from '../lib/devMode.ts';
import { sendTenantInvitationMessage } from './notificationService.ts';

function generateHomeId(area: string, unitCode: string): string {
  const areaPrefix = area
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'X');
  const unitClean = unitCode
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BD-${areaPrefix}-${unitClean}-${suffix}`;
}

async function getHomeownerName(homeownerId: string): Promise<string> {
  const owner = await prisma.user.findUnique({ where: { id: homeownerId }, select: { fullName: true } });
  return owner?.fullName || 'Your homeowner';
}

export async function listHomeownerProperties(homeownerId: string) {
  const properties = await prisma.property.findMany({
    where: { homeownerId },
    orderBy: { createdAt: 'desc' },
    include: {
      units: {
        orderBy: { unitCode: 'asc' },
        include: {
          tenancies: {
            where: { status: { in: [TenancyStatus.ACTIVE, TenancyStatus.INVITED] } },
            include: {
              tenant: {
                select: { id: true, fullName: true, phoneNormalized: true, email: true, status: true },
              },
              members: {
                orderBy: { joinedAt: 'asc' },
                include: { user: { select: { id: true, fullName: true, email: true, phoneNormalized: true, status: true } } },
              },
            },
          },
          invitations: {
            where: { status: InvitationStatus.PENDING, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
          },
        },
      },
    },
  });

  return properties.map((p) => ({
    id: p.id,
    name: p.name,
    addressLine: p.addressLine,
    area: p.area,
    city: p.city,
    units: p.units.map((u) => ({
      id: u.id,
      homeId: u.homeId,
      unitCode: u.unitCode,
      floorLabel: u.floorLabel,
      defaultRentPaisa: Number(u.defaultRentPaisa),
      defaultServicePaisa: Number(u.defaultServicePaisa),
      activeTenancy: u.tenancies[0]
        ? {
            id: u.tenancies[0].id,
            status: u.tenancies[0].status,
            monthlyRentPaisa: Number(u.tenancies[0].monthlyRentPaisa),
            fixedServiceChargePaisa: Number(u.tenancies[0].fixedServiceChargePaisa),
            tenant: u.tenancies[0].tenant,
            members: u.tenancies[0].members.map((m) => ({
              userId: m.userId,
              role: m.role,
              fullName: m.user.fullName,
              email: m.user.email,
              phone: m.user.phoneNormalized,
              status: m.user.status,
              joinedAt: m.joinedAt.toISOString(),
            })),
          }
        : null,
      pendingInvites: u.invitations.map((i) => ({
        id: i.id,
        method: i.method,
        inviteeName: i.inviteeName,
        inviteeEmail: i.inviteeEmail,
        inviteePhone: i.inviteePhone,
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      })),
      pendingInvite: u.invitations[0]
        ? {
            id: u.invitations[0].id,
            inviteeName: u.invitations[0].inviteeName,
            inviteePhone: u.invitations[0].inviteePhone,
            expiresAt: u.invitations[0].expiresAt.toISOString(),
          }
        : null,
    })),
  }));
}

export async function createProperty(homeownerId: string, input: { name: string; addressLine: string; area: string; city: string }) {
  return prisma.property.create({
    data: {
      homeownerId,
      name: input.name,
      addressLine: input.addressLine,
      area: input.area,
      city: input.city,
    },
  });
}

export async function createUnit(
  homeownerId: string,
  input: { propertyId: string; unitCode: string; floorLabel?: string; defaultRentBdt: number; defaultServiceChargeBdt: number },
) {
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, homeownerId },
  });
  if (!property) {
    throw new DomainError(404, 'PROPERTY_NOT_FOUND', 'Property not found for this homeowner.');
  }

  const homeId = generateHomeId(property.area, input.unitCode);
  const unit = await prisma.unit.create({
    data: {
      propertyId: property.id,
      homeId,
      unitCode: input.unitCode,
      floorLabel: input.floorLabel || null,
      defaultRentPaisa: BigInt(bdtToPaisa(input.defaultRentBdt)),
      defaultServicePaisa: BigInt(bdtToPaisa(input.defaultServiceChargeBdt)),
    },
  });

  return {
    id: unit.id,
    homeId: unit.homeId,
    unitCode: unit.unitCode,
    floorLabel: unit.floorLabel,
    defaultRentPaisa: Number(unit.defaultRentPaisa),
    defaultServicePaisa: Number(unit.defaultServicePaisa),
  };
}

export async function issueTenantInvitation(
  homeownerId: string,
  input: {
    unitId: string;
    tenantName: string;
    tenantPhone: string;
    tenantEmail?: string;
    monthlyRentBdt: number;
    fixedServiceChargeBdt: number;
    securityDepositBdt: number;
    advanceRentBdt: number;
    openingArrearsBdt: number;
    moveInDate: string;
    dueDay: number;
    language: 'EN' | 'BN';
  },
) {
  const unit = await prisma.unit.findFirst({
    where: { id: input.unitId, property: { homeownerId } },
    include: { property: true },
  });
  if (!unit) {
    throw new DomainError(404, 'UNIT_NOT_FOUND', 'Unit not found.');
  }

  const activeTenancy = await prisma.tenancy.findFirst({
    where: { unitId: unit.id, status: TenancyStatus.ACTIVE },
  });
  if (activeTenancy) {
    throw new DomainError(409, 'UNIT_OCCUPIED', 'This unit already has an active tenancy. Finalize move-out before inviting a new tenant.');
  }

  const rawToken = generateOpaqueToken(24);
  const otpCode = generateOtpCode();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const normalizedPhone = normalizeBangladeshPhone(input.tenantPhone);

  const result = await prisma.$transaction(async (tx) => {
    // Revoke prior pending phone invitations for this unit (email invites are per person and stay).
    await tx.tenantInvitation.updateMany({
      where: { unitId: unit.id, status: InvitationStatus.PENDING, method: InvitationMethod.PHONE_OTP },
      data: { status: InvitationStatus.REVOKED, revokedAt: new Date() },
    });

    const invitation = await tx.tenantInvitation.create({
      data: {
        unitId: unit.id,
        homeownerId,
        tokenDigest: sha256Hex(rawToken),
        otpDigest: sha256Hex(otpCode),
        inviteeName: input.tenantName,
        inviteePhone: normalizedPhone,
        inviteeEmail: input.tenantEmail ? input.tenantEmail.trim().toLowerCase() : null,
        monthlyRentPaisa: BigInt(bdtToPaisa(input.monthlyRentBdt)),
        fixedServicePaisa: BigInt(bdtToPaisa(input.fixedServiceChargeBdt)),
        securityDepositPaisa: BigInt(bdtToPaisa(input.securityDepositBdt)),
        advanceRentPaisa: BigInt(bdtToPaisa(input.advanceRentBdt)),
        openingArrearsPaisa: BigInt(bdtToPaisa(input.openingArrearsBdt)),
        dueDay: input.dueDay,
        moveInDate: new Date(`${input.moveInDate}T00:00:00+06:00`),
        language: input.language,
        status: InvitationStatus.PENDING,
        expiresAt,
      },
    });
    return invitation;
  });

  const delivery = await sendTenantInvitationMessage({
    inviteeName: result.inviteeName,
    inviteePhone: normalizedPhone,
    inviteeEmail: result.inviteeEmail,
    homeownerName: await getHomeownerName(homeownerId),
    homeId: unit.homeId,
    rawToken,
    otpCode,
    language: result.language,
  });

  return {
    invitationId: result.id,
    homeId: unit.homeId,
    invitePath: `/invite/${rawToken}`,
    rawToken,
    devOtpCode: isDevModeEnabled() ? otpCode : undefined,
    delivery,
    expiresAt: result.expiresAt.toISOString(),
  };
}

export async function revokeOrReissueInvitation(homeownerId: string, invitationId: string, action: 'REVOKE' | 'REISSUE') {
  const existing = await prisma.tenantInvitation.findFirst({
    where: { id: invitationId, homeownerId },
    include: { unit: true },
  });
  if (!existing) {
    throw new DomainError(404, 'INVITATION_NOT_FOUND', 'Invitation not found.');
  }

  if (action === 'REVOKE') {
    if (existing.status !== InvitationStatus.PENDING) {
      throw new DomainError(409, 'INVITATION_NOT_PENDING', `This invitation was already ${existing.status.toLowerCase()}.`);
    }
    await prisma.tenantInvitation.update({
      where: { id: existing.id },
      data: { status: InvitationStatus.REVOKED, revokedAt: new Date() },
    });
    return { status: 'REVOKED' };
  }

  if (existing.status === InvitationStatus.ACCEPTED) {
    throw new DomainError(409, 'INVITATION_ALREADY_ACCEPTED', 'This invitation was already accepted.');
  }
  if (existing.method === InvitationMethod.EMAIL_LINK) {
    const { resendEmailInvitation } = await import('./emailInviteService.ts');
    return resendEmailInvitation(homeownerId, existing.id);
  }
  if (!existing.inviteePhone) {
    throw new DomainError(409, 'INVITATION_NO_PHONE', 'This invitation has no phone number to resend to.');
  }
  const inviteePhone = existing.inviteePhone;

  const rawToken = generateOpaqueToken(24);
  const otpCode = generateOtpCode();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  const created = await prisma.$transaction(async (tx) => {
    await tx.tenantInvitation.update({
      where: { id: existing.id },
      data: { status: InvitationStatus.REVOKED, revokedAt: new Date() },
    });
    return tx.tenantInvitation.create({
      data: {
        unitId: existing.unitId,
        homeownerId: existing.homeownerId,
        tokenDigest: sha256Hex(rawToken),
        otpDigest: sha256Hex(otpCode),
        inviteeName: existing.inviteeName,
        inviteePhone: existing.inviteePhone,
        inviteeEmail: existing.inviteeEmail,
        monthlyRentPaisa: existing.monthlyRentPaisa,
        fixedServicePaisa: existing.fixedServicePaisa,
        securityDepositPaisa: existing.securityDepositPaisa,
        advanceRentPaisa: existing.advanceRentPaisa,
        openingArrearsPaisa: existing.openingArrearsPaisa,
        dueDay: existing.dueDay,
        moveInDate: existing.moveInDate,
        language: existing.language,
        status: InvitationStatus.PENDING,
        expiresAt,
      },
    });
  });

  const delivery = await sendTenantInvitationMessage({
    inviteeName: created.inviteeName,
    inviteePhone,
    inviteeEmail: created.inviteeEmail,
    homeownerName: await getHomeownerName(homeownerId),
    homeId: existing.unit.homeId,
    rawToken,
    otpCode,
    language: created.language,
  });

  return {
    status: 'REISSUED',
    invitationId: created.id,
    invitePath: `/invite/${rawToken}`,
    rawToken,
    devOtpCode: isDevModeEnabled() ? otpCode : undefined,
    delivery,
    expiresAt: created.expiresAt.toISOString(),
  };
}

export async function inspectInvitation(rawToken: string) {
  const inv = await prisma.tenantInvitation.findUnique({
    where: { tokenDigest: sha256Hex(rawToken) },
    include: {
      unit: { include: { property: true } },
      homeowner: { select: { fullName: true } },
    },
  });
  if (!inv || inv.method !== InvitationMethod.PHONE_OTP || !inv.inviteePhone) {
    throw new DomainError(404, 'INVITATION_NOT_FOUND', 'Invitation link is invalid.');
  }
  const invitePhone = inv.inviteePhone;
  if (inv.status !== InvitationStatus.PENDING) {
    throw new DomainError(410, 'INVITATION_UNAVAILABLE', `This invitation has already been ${inv.status.toLowerCase()}.`);
  }
  if (inv.expiresAt.getTime() <= Date.now()) {
    throw new DomainError(410, 'INVITATION_EXPIRED', 'This invitation has expired. Ask your homeowner to reissue a fresh invite.');
  }

  return {
    id: inv.id,
    homeId: inv.unit.homeId,
    propertyName: inv.unit.property.name,
    unitCode: inv.unit.unitCode,
    homeownerName: inv.homeowner.fullName,
    inviteeName: inv.inviteeName,
    inviteePhoneMasked: `${invitePhone.slice(0, 6)}****${invitePhone.slice(-3)}`,
    monthlyRentPaisa: Number(inv.monthlyRentPaisa),
    fixedServicePaisa: Number(inv.fixedServicePaisa),
    securityDepositPaisa: Number(inv.securityDepositPaisa),
    advanceRentPaisa: Number(inv.advanceRentPaisa),
    openingArrearsPaisa: Number(inv.openingArrearsPaisa),
    moveInDate: inv.moveInDate.toISOString().slice(0, 10),
    expiresAt: inv.expiresAt.toISOString(),
  };
}

export async function acceptInvitationWithOtp(params: {
  rawToken: string;
  otpCode: string;
  fullName: string;
  email?: string;
  password: string;
  language: 'EN' | 'BN';
  clientType: 'WEB' | 'MOBILE';
  userAgent?: string;
}) {
  const inv = await prisma.tenantInvitation.findUnique({
    where: { tokenDigest: sha256Hex(params.rawToken) },
    include: { unit: true },
  });

  if (!inv || inv.method !== InvitationMethod.PHONE_OTP || !inv.inviteePhone || inv.status !== InvitationStatus.PENDING || inv.expiresAt.getTime() <= Date.now()) {
    throw new DomainError(410, 'INVITATION_INVALID', 'Invitation is invalid, revoked, or expired.');
  }
  const invitePhone = inv.inviteePhone;

  if (sha256Hex(params.otpCode.trim()) !== inv.otpDigest) {
    throw new DomainError(400, 'OTP_INVALID', 'Contact verification code does not match.');
  }

  const emailClean = params.email?.trim() ? params.email.trim().toLowerCase() : inv.inviteeEmail;

  // An invitation must never change the credentials of an account that already exists.
  // If the invited phone already belongs to a tenant, they prove ownership with their current password.
  const existingByPhone = await prisma.user.findUnique({ where: { phoneNormalized: invitePhone } });
  if (existingByPhone) {
    if (existingByPhone.role !== UserRole.TENANT) {
      throw new DomainError(409, 'PHONE_CONFLICT', 'Phone belongs to a non-tenant account.');
    }
    const ownsAccount = await verifyPassword(params.password, existingByPhone.passwordHash);
    if (!ownsAccount) {
      throw new DomainError(
        409,
        'EXISTING_ACCOUNT_PASSWORD_REQUIRED',
        'This phone number already has a BashaBari account. Enter your existing account password to link this home.',
      );
    }
    if (existingByPhone.status === AccountStatus.SUSPENDED) {
      throw new DomainError(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended. Please contact platform support.');
    }
  } else if (emailClean) {
    const emailTaken = await prisma.user.findUnique({ where: { email: emailClean } });
    if (emailTaken) {
      throw new DomainError(409, 'EMAIL_IN_USE', 'This email is already used by another account.');
    }
  }
  const passwordHash = existingByPhone ? existingByPhone.passwordHash : await hashPassword(params.password);

  const { user, tenancy } = await prisma.$transaction(async (tx) => {
    const existingActive = await tx.tenancy.findFirst({
      where: { unitId: inv.unitId, status: TenancyStatus.ACTIVE },
    });
    if (existingActive) {
      throw new DomainError(409, 'UNIT_OCCUPIED', 'Unit already has an active tenant.');
    }

    let tenantUser = await tx.user.findUnique({
      where: { phoneNormalized: invitePhone },
    });

    if (tenantUser) {
      if (tenantUser.id !== existingByPhone?.id || tenantUser.role !== UserRole.TENANT) {
        throw new DomainError(409, 'PHONE_CONFLICT', 'Account changed during invitation acceptance. Please retry.');
      }
      // Existing account: keep its name, email, password and status untouched; only mark the contact verified.
      tenantUser = await tx.user.update({
        where: { id: tenantUser.id },
        data: { contactVerified: true },
      });
    } else {
      tenantUser = await tx.user.create({
        data: {
          fullName: params.fullName.trim(),
          email: emailClean || null,
          phoneNormalized: invitePhone,
          passwordHash,
          role: UserRole.TENANT,
          status: AccountStatus.ACTIVE,
          language: params.language,
          contactVerified: true,
        },
      });
    }

    const createdTenancy = await tx.tenancy.create({
      data: {
        unitId: inv.unitId,
        homeownerId: inv.homeownerId,
        tenantId: tenantUser.id,
        status: TenancyStatus.ACTIVE,
        monthlyRentPaisa: inv.monthlyRentPaisa,
        fixedServiceChargePaisa: inv.fixedServicePaisa,
        securityDepositPaisa: inv.securityDepositPaisa,
        advanceRentPaisa: inv.advanceRentPaisa,
        openingArrearsPaisa: inv.openingArrearsPaisa,
        dueDay: inv.dueDay,
        moveInDate: inv.moveInDate,
        preferredLanguage: params.language,
      },
    });

    await tx.reminderSchedule.create({
      data: {
        tenancyId: createdTenancy.id,
        enabled: true,
        channelsJson: ['EMAIL', 'SMS', 'WHATSAPP'],
        invoiceDay: 1,
        preDueDay: 5,
        dueDay: inv.dueDay,
        firstOverdueDay: Math.min(28, inv.dueDay + 2),
        repeatOverdueIntervalDays: 5,
      },
    });

    await tx.tenantInvitation.update({
      where: { id: inv.id },
      data: {
        status: InvitationStatus.ACCEPTED,
        acceptedAt: new Date(),
        tenancyId: createdTenancy.id,
      },
    });

    return { user: tenantUser, tenancy: createdTenancy };
  });

  const session = await createUserSession(user.id, params.clientType, params.userAgent);
  return {
    session,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phoneNormalized,
      role: user.role,
      status: user.status,
      language: user.language,
    },
    tenancyId: tenancy.id,
    homeId: inv.unit.homeId,
  };
}

export async function listHomeownerTenants(homeownerId: string, statusFilter?: string) {
  const where: Record<string, unknown> = { homeownerId };
  if (statusFilter && statusFilter !== 'ALL') {
    where.status = statusFilter;
  }

  const tenancies = await prisma.tenancy.findMany({
    where,
    orderBy: [{ status: 'asc' }, { moveInDate: 'desc' }],
    include: {
      unit: { include: { property: true } },
      tenant: { select: { id: true, fullName: true, email: true, phoneNormalized: true, status: true, language: true } },
    },
  });

  return tenancies.map((t) => ({
    id: t.id,
    homeId: t.unit.homeId,
    unitCode: t.unit.unitCode,
    propertyName: t.unit.property.name,
    status: t.status,
    monthlyRentPaisa: Number(t.monthlyRentPaisa),
    fixedServiceChargePaisa: Number(t.fixedServiceChargePaisa),
    securityDepositPaisa: Number(t.securityDepositPaisa),
    openingArrearsPaisa: Number(t.openingArrearsPaisa),
    moveInDate: t.moveInDate.toISOString().slice(0, 10),
    moveOutDate: t.moveOutDate ? t.moveOutDate.toISOString().slice(0, 10) : null,
    tenant: t.tenant,
  }));
}

export async function previewExcelImport(homeownerId: string, propertyId: string, fileName: string, buffer: Buffer) {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, homeownerId },
  });
  if (!property) {
    throw new DomainError(404, 'PROPERTY_NOT_FOUND', 'Property not found.');
  }

  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new DomainError(400, 'EMPTY_WORKBOOK', 'The uploaded Excel/CSV file has no sheets.');
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: '' });
  if (rows.length > 5000) {
    throw new DomainError(400, 'IMPORT_TOO_LARGE', 'Maximum 5,000 rows per import batch.');
  }

  const CHUNK_SIZE = 200;
  const seenKeys = new Set<string>();
  const existingUnits = await prisma.unit.findMany({
    where: { propertyId },
    select: { unitCode: true },
  });
  const existingUnitCodes = new Set(existingUnits.map((u) => u.unitCode.toUpperCase()));

  const stagedRows: Array<{
    rowNumber: number;
    normalizedKey: string;
    payloadJson: Record<string, unknown>;
    isValid: boolean;
    errorMessage: string | null;
  }> = [];

  for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
    const chunk = rows.slice(start, start + CHUNK_SIZE);
    for (let idx = 0; idx < chunk.length; idx++) {
      const rowNumber = start + idx + 2;
      const r = chunk[idx];
      const unitCode = String(r.unitCode || r['Unit Code'] || r.unit || '').trim();
      const tenantName = String(r.tenantName || r['Tenant Name'] || r.name || '').trim();
      const rawPhone = String(r.tenantPhone || r['Phone'] || r.phone || '').trim();
      const phone = normalizeBangladeshPhone(rawPhone);
      const monthlyRentBdt = Number(r.monthlyRentBdt ?? r['Monthly Rent'] ?? r.rent ?? 0);
      const fixedServiceChargeBdt = Number(r.fixedServiceChargeBdt ?? r['Service Charge'] ?? r.serviceCharge ?? 0);
      const openingArrearsBdt = Number(r.openingArrearsBdt ?? r['Opening Arrears'] ?? r.openingArrears ?? 0);

      const errors: string[] = [];
      if (!unitCode) errors.push('Missing unitCode');
      if (!tenantName) errors.push('Missing tenantName');
      if (!isValidBangladeshPhone(phone)) errors.push('Invalid Bangladesh phone');
      if (!Number.isFinite(monthlyRentBdt) || monthlyRentBdt <= 0) errors.push('Monthly rent must be > 0');
      if (!Number.isFinite(fixedServiceChargeBdt) || fixedServiceChargeBdt < 0) errors.push('Invalid service charge');
      if (!Number.isFinite(openingArrearsBdt) || openingArrearsBdt < 0) errors.push('Invalid opening arrears');

      const key = `${unitCode.toUpperCase()}:${phone || rowNumber}`;
      if (seenKeys.has(key)) {
        errors.push('Duplicate row in file');
      } else {
        seenKeys.add(key);
      }

      if (unitCode && existingUnitCodes.has(unitCode.toUpperCase())) {
        errors.push(`Unit ${unitCode} already exists in this property`);
      }

      stagedRows.push({
        rowNumber,
        normalizedKey: `${rowNumber}:${key}`.slice(0, 120),
        payloadJson: {
          unitCode,
          tenantName,
          tenantPhone: phone,
          monthlyRentBdt,
          fixedServiceChargeBdt,
          openingArrearsBdt,
        },
        isValid: errors.length === 0,
        errorMessage: errors.length > 0 ? errors.join('; ') : null,
      });
    }
  }

  const validCount = stagedRows.filter((r) => r.isValid).length;
  const batch = await prisma.importBatch.create({
    data: {
      homeownerId,
      propertyId,
      fileName: fileName.slice(0, 180),
      totalRows: stagedRows.length,
      validRows: validCount,
      invalidRows: stagedRows.length - validCount,
      rows: {
        create: stagedRows.map((s) => ({
          rowNumber: s.rowNumber,
          normalizedKey: s.normalizedKey,
          payloadJson: s.payloadJson as object,
          isValid: s.isValid,
          errorMessage: s.errorMessage,
        })),
      },
    },
    include: {
      rows: { orderBy: { rowNumber: 'asc' }, take: 200 },
    },
  });

  return {
    batchId: batch.id,
    totalRows: batch.totalRows,
    validRows: batch.validRows,
    invalidRows: batch.invalidRows,
    rows: batch.rows,
  };
}

export async function commitExcelImport(homeownerId: string, batchId: string) {
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, homeownerId },
    include: {
      rows: { where: { isValid: true, committed: false }, orderBy: { rowNumber: 'asc' } },
    },
  });
  if (!batch) {
    throw new DomainError(404, 'BATCH_NOT_FOUND', 'Import batch not found.');
  }
  if (batch.committed) {
    return { alreadyCommitted: true, importedCount: 0, invites: [] };
  }

  const property = await prisma.property.findUnique({ where: { id: batch.propertyId } });
  if (!property) {
    throw new DomainError(404, 'PROPERTY_NOT_FOUND', 'Property not found.');
  }

  const homeownerName = await getHomeownerName(homeownerId);
  const invites: Array<{
    rowNumber: number;
    unitCode: string;
    homeId: string;
    tenantName: string;
    invitePath: string;
    devOtpCode?: string;
    deliveryStatus: string;
  }> = [];
  let importedCount = 0;
  for (const row of batch.rows) {
    const data = row.payloadJson as {
      unitCode: string;
      tenantName: string;
      tenantPhone: string;
      monthlyRentBdt: number;
      fixedServiceChargeBdt: number;
      openingArrearsBdt: number;
    };

    const existingUnit = await prisma.unit.findFirst({
      where: { propertyId: property.id, unitCode: data.unitCode },
    });
    if (existingUnit) continue;

    const unit = await prisma.unit.create({
      data: {
        propertyId: property.id,
        homeId: generateHomeId(property.area, data.unitCode),
        unitCode: data.unitCode,
        defaultRentPaisa: BigInt(bdtToPaisa(data.monthlyRentBdt)),
        defaultServicePaisa: BigInt(bdtToPaisa(data.fixedServiceChargeBdt)),
      },
    });

    const rawToken = generateOpaqueToken(24);
    const otpCode = generateOtpCode();
    const invitation = await prisma.tenantInvitation.create({
      data: {
        unitId: unit.id,
        homeownerId,
        tokenDigest: sha256Hex(rawToken),
        otpDigest: sha256Hex(otpCode),
        inviteeName: data.tenantName,
        inviteePhone: data.tenantPhone,
        monthlyRentPaisa: BigInt(bdtToPaisa(data.monthlyRentBdt)),
        fixedServicePaisa: BigInt(bdtToPaisa(data.fixedServiceChargeBdt)),
        openingArrearsPaisa: BigInt(bdtToPaisa(data.openingArrearsBdt)),
        moveInDate: new Date(),
        status: InvitationStatus.PENDING,
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });

    await prisma.importStagingRow.update({
      where: { id: row.id },
      data: { committed: true },
    });
    importedCount += 1;

    // Each imported tenant gets their own invite link and OTP, sent through the messaging provider.
    const delivery = await sendTenantInvitationMessage({
      inviteeName: invitation.inviteeName,
      inviteePhone: data.tenantPhone,
      inviteeEmail: invitation.inviteeEmail,
      homeownerName,
      homeId: unit.homeId,
      rawToken,
      otpCode,
      language: invitation.language,
    });
    invites.push({
      rowNumber: row.rowNumber,
      unitCode: unit.unitCode,
      homeId: unit.homeId,
      tenantName: invitation.inviteeName,
      invitePath: `/invite/${rawToken}`,
      devOtpCode: isDevModeEnabled() ? otpCode : undefined,
      deliveryStatus: delivery.map((d) => `${d.channel}:${d.status}`).join(', '),
    });
  }

  await prisma.importBatch.update({
    where: { id: batch.id },
    data: { committed: true },
  });

  return { alreadyCommitted: false, importedCount, invites };
}
