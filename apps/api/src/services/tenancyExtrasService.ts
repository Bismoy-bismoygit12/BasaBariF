import {
  AutoPayStatus,
  InvoiceStatus,
  MaintenanceCategory,
  MaintenanceStatus,
  TenancyStatus,
} from '@prisma/client';
import { bdtToPaisa } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';

export async function createMaintenanceRequest(params: {
  tenantUserId: string;
  category: MaintenanceCategory;
  title: string;
  description: string;
  attachments?: Array<{ fileName: string; mimeType: string; storagePath: string }>;
}) {
  const tenancy = await prisma.tenancy.findFirst({
    where: { ...tenancyMemberWhere(params.tenantUserId), status: TenancyStatus.ACTIVE },
  });
  if (!tenancy) {
    throw new DomainError(404, 'ACTIVE_TENANCY_NOT_FOUND', 'No active tenancy found for your account.');
  }

  return prisma.maintenanceRequest.create({
    data: {
      tenancyId: tenancy.id,
      homeownerId: tenancy.homeownerId,
      category: params.category,
      title: params.title.trim(),
      description: params.description.trim(),
      status: MaintenanceStatus.OPEN,
      attachments: params.attachments?.length
        ? {
            create: params.attachments.map((a) => ({
              fileName: a.fileName.slice(0, 180),
              mimeType: a.mimeType.slice(0, 80),
              storagePath: a.storagePath,
            })),
          }
        : undefined,
    },
    include: { attachments: true },
  });
}

export async function updateMaintenanceRequest(params: {
  requestId: string;
  homeownerId: string;
  status: MaintenanceStatus;
  responseNote: string;
}) {
  const existing = await prisma.maintenanceRequest.findFirst({
    where: { id: params.requestId, homeownerId: params.homeownerId },
  });
  if (!existing) {
    throw new DomainError(404, 'MAINTENANCE_NOT_FOUND', 'Maintenance request not found.');
  }

  return prisma.maintenanceRequest.update({
    where: { id: existing.id },
    data: {
      status: params.status,
      responseNote: params.responseNote.trim(),
      responderId: params.homeownerId,
      resolvedAt: params.status === MaintenanceStatus.RESOLVED ? new Date() : null,
    },
  });
}

export async function createAgreementVersion(params: {
  homeownerId: string;
  tenancyId: string;
  title: string;
  termsSummary: string;
  effectiveFrom: string;
  expiresAt: string;
  scheduledIncreaseBdt?: number;
  scheduledIncreaseDate?: string;
  noticePeriodDays: number;
}) {
  const tenancy = await prisma.tenancy.findFirst({
    where: { id: params.tenancyId, homeownerId: params.homeownerId },
  });
  if (!tenancy) {
    throw new DomainError(404, 'TENANCY_NOT_FOUND', 'Tenancy not found.');
  }

  const prevCount = await prisma.agreement.count({ where: { tenancyId: tenancy.id } });
  const agreement = await prisma.agreement.create({
    data: {
      tenancyId: tenancy.id,
      version: prevCount + 1,
      title: params.title.trim(),
      termsSummary: params.termsSummary.trim(),
      monthlyRentPaisa: tenancy.monthlyRentPaisa,
      fixedServicePaisa: tenancy.fixedServiceChargePaisa,
      securityDepositPaisa: tenancy.securityDepositPaisa,
      effectiveFrom: new Date(`${params.effectiveFrom}T00:00:00+06:00`),
      expiresAt: new Date(`${params.expiresAt}T23:59:59+06:00`),
      scheduledIncreasePaisa:
        params.scheduledIncreaseBdt !== undefined ? BigInt(bdtToPaisa(params.scheduledIncreaseBdt)) : null,
      scheduledIncreaseDate: params.scheduledIncreaseDate
        ? new Date(`${params.scheduledIncreaseDate}T00:00:00+06:00`)
        : null,
      noticePeriodDays: params.noticePeriodDays,
    },
  });

  return {
    id: agreement.id,
    version: agreement.version,
    title: agreement.title,
    effectiveFrom: agreement.effectiveFrom.toISOString().slice(0, 10),
    expiresAt: agreement.expiresAt.toISOString().slice(0, 10),
  };
}

export async function requestOrRespondRenewal(params: {
  agreementId: string;
  actorId: string;
  actorRole: 'TENANT' | 'HOMEOWNER';
  decision?: 'APPROVED' | 'DECLINED';
  note?: string;
}) {
  const agreement = await prisma.agreement.findUnique({
    where: { id: params.agreementId },
    include: { tenancy: true },
  });
  if (!agreement) {
    throw new DomainError(404, 'AGREEMENT_NOT_FOUND', 'Agreement not found.');
  }

  if (params.actorRole === 'TENANT') {
    if (!(await isTenancyMember(agreement.tenancy.id, params.actorId))) {
      throw new DomainError(403, 'FORBIDDEN', 'Unauthorized agreement access.');
    }
    return prisma.agreement.update({
      where: { id: agreement.id },
      data: {
        renewalRequestedAt: new Date(),
        renewalStatus: 'REQUESTED',
        renewalResponseNote: params.note || 'Tenant requested renewal.',
      },
    });
  }

  if (agreement.tenancy.homeownerId !== params.actorId) {
    throw new DomainError(403, 'FORBIDDEN', 'Unauthorized agreement access.');
  }
  return prisma.agreement.update({
    where: { id: agreement.id },
    data: {
      renewalStatus: params.decision || 'APPROVED',
      renewalResponseNote: params.note || null,
    },
  });
}

export async function finalizeMoveOutSettlement(params: {
  homeownerId: string;
  tenancyId: string;
  moveOutDate: string;
  adjustmentBdt: number;
  adjustmentReason?: string;
}) {
  const tenancy = await prisma.tenancy.findFirst({
    where: { id: params.tenancyId, homeownerId: params.homeownerId },
    include: {
      invoices: {
        where: { status: { in: [InvoiceStatus.UNPAID, InvoiceStatus.PARTIALLY_PAID] } },
        include: { lines: true },
      },
    },
  });

  if (!tenancy) {
    throw new DomainError(404, 'TENANCY_NOT_FOUND', 'Tenancy not found.');
  }

  let unpaidRentPaisa = 0n;
  let unpaidServicePaisa = 0n;

  for (const inv of tenancy.invoices) {
    for (const line of inv.lines) {
      const rem = line.amountPaisa - line.paidPaisa;
      if (rem <= 0n) continue;
      if (line.lineType === 'SERVICE_CHARGE') {
        unpaidServicePaisa += rem;
      } else {
        unpaidRentPaisa += rem;
      }
    }
  }

  const adjustmentPaisa = BigInt(bdtToPaisa(params.adjustmentBdt));
  const totalCredits = tenancy.securityDepositPaisa + tenancy.advanceRentPaisa;
  const totalCharges = unpaidRentPaisa + unpaidServicePaisa + adjustmentPaisa;
  const netDiff = totalCredits - totalCharges;

  const netRefundToTenantPaisa = netDiff > 0n ? netDiff : 0n;
  const netPayableByTenantPaisa = netDiff < 0n ? -netDiff : 0n;

  const settlement = await prisma.$transaction(async (tx) => {
    const created = await tx.moveOutSettlement.upsert({
      where: { tenancyId: tenancy.id },
      create: {
        tenancyId: tenancy.id,
        moveOutDate: new Date(`${params.moveOutDate}T23:59:59+06:00`),
        securityDepositPaisa: tenancy.securityDepositPaisa,
        advanceRentPaisa: tenancy.advanceRentPaisa,
        unpaidRentPaisa,
        unpaidServicePaisa,
        adjustmentPaisa,
        adjustmentReason: params.adjustmentReason || null,
        netPayableByTenantPaisa,
        netRefundToTenantPaisa,
        finalizedById: params.homeownerId,
      },
      update: {
        moveOutDate: new Date(`${params.moveOutDate}T23:59:59+06:00`),
        unpaidRentPaisa,
        unpaidServicePaisa,
        adjustmentPaisa,
        adjustmentReason: params.adjustmentReason || null,
        netPayableByTenantPaisa,
        netRefundToTenantPaisa,
        finalizedById: params.homeownerId,
        finalizedAt: new Date(),
      },
    });

    // Closing tenancy stops future billing and safely cancels Auto-Pay mandates
    await tx.tenancy.update({
      where: { id: tenancy.id },
      data: {
        status: TenancyStatus.MOVED_OUT,
        moveOutDate: new Date(`${params.moveOutDate}T23:59:59+06:00`),
      },
    });

    await tx.autoPayMandate.updateMany({
      where: { tenancyId: tenancy.id, status: { not: AutoPayStatus.CANCELLED } },
      data: { status: AutoPayStatus.CANCELLED, nextAttemptAt: null },
    });

    await tx.adminAuditLog.create({
      data: {
        actorId: params.homeownerId,
        action: 'FINALIZE_SETTLEMENT',
        targetType: 'TENANCY',
        targetId: tenancy.id,
        reason: params.adjustmentReason || 'Move-out settlement finalized',
        metadataJson: {
          netRefundToTenantPaisa: Number(netRefundToTenantPaisa),
          netPayableByTenantPaisa: Number(netPayableByTenantPaisa),
        },
      },
    });

    return created;
  });

  return {
    id: settlement.id,
    tenancyId: settlement.tenancyId,
    securityDepositPaisa: Number(settlement.securityDepositPaisa),
    advanceRentPaisa: Number(settlement.advanceRentPaisa),
    unpaidRentPaisa: Number(settlement.unpaidRentPaisa),
    unpaidServicePaisa: Number(settlement.unpaidServicePaisa),
    adjustmentPaisa: Number(settlement.adjustmentPaisa),
    netRefundToTenantPaisa: Number(settlement.netRefundToTenantPaisa),
    netPayableByTenantPaisa: Number(settlement.netPayableByTenantPaisa),
  };
}
