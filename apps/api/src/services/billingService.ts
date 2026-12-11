import { InvoiceLineType, InvoiceStatus, Prisma, TenancyStatus } from '@prisma/client';
import {
  getDhakaBillingPeriod,
  getDhakaDueDate,
  getDhakaMonthBounds,
  isInvoiceOverdue,
} from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { DEFAULT_PLATFORM_POLICY } from '../lib/policy.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';

export async function generateMonthlyInvoices(params: {
  billingPeriod: string;
  homeownerId?: string;
  propertyId?: string;
}) {
  const { billingPeriod, homeownerId, propertyId } = params;
  const dueYearMonth = billingPeriod;

  const where: Prisma.TenancyWhereInput = {
    status: TenancyStatus.ACTIVE,
  };
  if (homeownerId) where.homeownerId = homeownerId;
  if (propertyId) where.unit = { propertyId };

  const tenancies = await prisma.tenancy.findMany({
    where,
    include: {
      unit: true,
    },
  });

  let createdCount = 0;
  let skippedExisting = 0;

  for (const t of tenancies) {
    const existing = await prisma.invoice.findUnique({
      where: {
        tenancyId_billingPeriod: {
          tenancyId: t.id,
          billingPeriod,
        },
      },
      select: { id: true },
    });

    if (existing) {
      skippedExisting += 1;
      continue;
    }

    const lines: Array<{ lineType: InvoiceLineType; description: string; amountPaisa: bigint; sortOrder: number }> = [
      {
        lineType: InvoiceLineType.RENT,
        description: `Monthly Residential Rent (${billingPeriod})`,
        amountPaisa: t.monthlyRentPaisa,
        sortOrder: 1,
      },
      {
        lineType: InvoiceLineType.SERVICE_CHARGE,
        description: 'Fixed All-Inclusive Service Charge (Gas, Water, Electricity, Wi-Fi)',
        amountPaisa: t.fixedServiceChargePaisa,
        sortOrder: 2,
      },
    ];

    const includeOpeningArrears = !t.openingArrearsBilled && t.openingArrearsPaisa > 0n;
    if (includeOpeningArrears) {
      lines.push({
        lineType: InvoiceLineType.OPENING_ARREARS,
        description: 'Opening Arrears Brought Forward',
        amountPaisa: t.openingArrearsPaisa,
        sortOrder: 3,
      });
    }

    const totalPaisa = lines.reduce((acc, l) => acc + l.amountPaisa, 0n);
    const dueAt = getDhakaDueDate(dueYearMonth, t.dueDay);
    const invoiceNumber = `INV-${billingPeriod.replace('-', '')}-${t.unit.homeId}-${t.id.slice(-4).toUpperCase()}`;

    try {
      await prisma.$transaction(async (tx) => {
        await tx.invoice.create({
          data: {
            invoiceNumber,
            tenancyId: t.id,
            homeownerId: t.homeownerId,
            billingPeriod,
            status: InvoiceStatus.UNPAID,
            totalAmountPaisa: totalPaisa,
            paidAmountPaisa: 0n,
            remainingAmountPaisa: totalPaisa,
            dueAt,
            lines: {
              create: lines,
            },
          },
        });

        if (includeOpeningArrears) {
          await tx.tenancy.update({
            where: { id: t.id },
            data: { openingArrearsBilled: true },
          });
        }
      });
      createdCount += 1;
    } catch (err) {
      // Unique constraint (tenancyId, billingPeriod) prevents concurrent duplicates
      if ((err as { code?: string })?.code === 'P2002') {
        skippedExisting += 1;
      } else {
        throw err;
      }
    }
  }

  return { billingPeriod, createdCount, skippedExisting, totalEvaluated: tenancies.length };
}

export async function listInvoicesCursor(params: {
  role: 'HOMEOWNER' | 'TENANT';
  userId: string;
  tenancyId?: string;
  billingPeriod?: string;
  status?: string;
  cursor?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const where: Prisma.InvoiceWhereInput = {};

  if (params.role === 'HOMEOWNER') {
    where.homeownerId = params.userId;
  } else {
    where.tenancy = tenancyMemberWhere(params.userId);
  }

  if (params.tenancyId) where.tenancyId = params.tenancyId;
  if (params.billingPeriod) where.billingPeriod = params.billingPeriod;
  if (params.status && params.status !== 'ALL' && params.status !== 'OVERDUE') {
    where.status = params.status as InvoiceStatus;
  }
  if (params.status === 'OVERDUE') {
    where.status = { in: [InvoiceStatus.UNPAID, InvoiceStatus.PARTIALLY_PAID] };
    where.dueAt = { lt: new Date() };
  }

  if (params.cursor) {
    const [cursorIssuedIso, cursorId] = params.cursor.split('|');
    const cursorIssuedAt = new Date(cursorIssuedIso);
    if (!Number.isNaN(cursorIssuedAt.getTime()) && cursorId) {
      where.OR = [
        { issuedAt: { lt: cursorIssuedAt } },
        { issuedAt: cursorIssuedAt, id: { lt: cursorId } },
      ];
    }
  }

  const rows = await prisma.invoice.findMany({
    where,
    orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: {
      lines: { orderBy: { sortOrder: 'asc' } },
      tenancy: {
        include: {
          unit: { include: { property: true } },
          tenant: { select: { id: true, fullName: true, phoneNormalized: true } },
        },
      },
      promisePlans: {
        where: { status: { in: ['PROPOSED', 'APPROVED', 'REVISION_REQUESTED'] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { installments: { orderBy: { installmentNo: 'asc' } } },
      },
      offlineProofs: {
        where: { status: 'PENDING_CONFIRMATION' },
        select: { id: true, amountPaisa: true, method: true, externalRef: true, createdAt: true },
      },
    },
  });

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && last ? `${last.issuedAt.toISOString()}|${last.id}` : null;
  const now = new Date();

  return {
    items: pageRows.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      tenancyId: inv.tenancyId,
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      isOverdue: isInvoiceOverdue({ status: inv.status, dueAt: inv.dueAt }, now),
      totalAmountPaisa: Number(inv.totalAmountPaisa),
      paidAmountPaisa: Number(inv.paidAmountPaisa),
      remainingAmountPaisa: Number(inv.remainingAmountPaisa),
      issuedAt: inv.issuedAt.toISOString(),
      dueAt: inv.dueAt.toISOString(),
      paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
      lastReminderAt: inv.lastReminderAt ? inv.lastReminderAt.toISOString() : null,
      activePtpSummary: inv.activePtpSummary,
      homeId: inv.tenancy.unit.homeId,
      unitCode: inv.tenancy.unit.unitCode,
      propertyName: inv.tenancy.unit.property.name,
      tenantName: inv.tenancy.tenant?.fullName || 'Pending Tenant',
      tenantPhone: inv.tenancy.tenant?.phoneNormalized || null,
      lines: inv.lines.map((l) => ({
        id: l.id,
        lineType: l.lineType,
        description: l.description,
        amountPaisa: Number(l.amountPaisa),
        paidPaisa: Number(l.paidPaisa),
      })),
      activePtp: inv.promisePlans[0]
        ? {
            id: inv.promisePlans[0].id,
            status: inv.promisePlans[0].status,
            coveredAmountPaisa: Number(inv.promisePlans[0].coveredAmountPaisa),
            installments: inv.promisePlans[0].installments.map((inst) => ({
              id: inst.id,
              installmentNo: inst.installmentNo,
              dueDate: inst.dueDate.toISOString().slice(0, 10),
              amountPaisa: Number(inst.amountPaisa),
              paidPaisa: Number(inst.paidPaisa),
              status: inst.status,
            })),
          }
        : null,
      pendingProofsCount: inv.offlineProofs.length,
    })),
    nextCursor,
    hasMore,
  };
}

export async function getHomeownerDashboard(params: {
  homeownerId: string;
  billingPeriod?: string;
  propertyId?: string;
  unitId?: string;
}) {
  const billingPeriod = params.billingPeriod || getDhakaBillingPeriod();
  const { startUtc, endUtc } = getDhakaMonthBounds(billingPeriod);

  const invoiceWhere: Prisma.InvoiceWhereInput = {
    homeownerId: params.homeownerId,
    billingPeriod,
    status: { not: InvoiceStatus.VOID },
  };
  if (params.propertyId || params.unitId) {
    invoiceWhere.tenancy = {
      unit: {
        ...(params.propertyId ? { propertyId: params.propertyId } : {}),
        ...(params.unitId ? { id: params.unitId } : {}),
      },
    };
  }

  // Aggregate invoice headers and lines at their own grain (never join-multiply!)
  const [invoiceAgg, lineSums, paymentCollectedInPeriod, overdueInvoices, pendingProofsCount, pendingPtpCount] =
    await Promise.all([
      prisma.invoice.aggregate({
        where: invoiceWhere,
        _sum: {
          totalAmountPaisa: true,
          paidAmountPaisa: true,
          remainingAmountPaisa: true,
        },
        _count: { id: true },
      }),
      prisma.invoiceLine.groupBy({
        by: ['lineType'],
        where: { invoice: invoiceWhere },
        _sum: { amountPaisa: true, paidPaisa: true },
      }),
      prisma.paymentLedger.aggregate({
        where: {
          homeownerId: params.homeownerId,
          paidDate: { gte: startUtc, lt: endUtc },
          ...(params.propertyId || params.unitId
            ? {
                tenancy: {
                  unit: {
                    ...(params.propertyId ? { propertyId: params.propertyId } : {}),
                    ...(params.unitId ? { id: params.unitId } : {}),
                  },
                },
              }
            : {}),
        },
        _sum: { amountPaisa: true },
        _count: { id: true },
      }),
      prisma.invoice.findMany({
        where: {
          homeownerId: params.homeownerId,
          status: { in: [InvoiceStatus.UNPAID, InvoiceStatus.PARTIALLY_PAID] },
          dueAt: { lt: new Date() },
          ...(params.propertyId || params.unitId
            ? {
                tenancy: {
                  unit: {
                    ...(params.propertyId ? { propertyId: params.propertyId } : {}),
                    ...(params.unitId ? { id: params.unitId } : {}),
                  },
                },
              }
            : {}),
        },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: 25,
        include: {
          tenancy: {
            include: {
              unit: { include: { property: true } },
              tenant: { select: { id: true, fullName: true, phoneNormalized: true } },
            },
          },
        },
      }),
      prisma.offlinePaymentProof.count({
        where: {
          status: 'PENDING_CONFIRMATION',
          invoice: { homeownerId: params.homeownerId },
        },
      }),
      prisma.promiseToPayPlan.count({
        where: {
          status: 'PROPOSED',
          tenancy: { homeownerId: params.homeownerId },
        },
      }),
    ]);

  const byLineType: Record<string, { totalPaisa: number; paidPaisa: number }> = {};
  for (const row of lineSums) {
    byLineType[row.lineType] = {
      totalPaisa: Number(row._sum.amountPaisa ?? 0n),
      paidPaisa: Number(row._sum.paidPaisa ?? 0n),
    };
  }

  return {
    billingPeriod,
    summary: {
      invoiceCount: invoiceAgg._count.id,
      expectedTotalPaisa: Number(invoiceAgg._sum.totalAmountPaisa ?? 0n),
      confirmedForPeriodPaisa: Number(invoiceAgg._sum.paidAmountPaisa ?? 0n),
      outstandingBalancePaisa: Number(invoiceAgg._sum.remainingAmountPaisa ?? 0n),
      collectedByPaymentDatePaisa: Number(paymentCollectedInPeriod._sum.amountPaisa ?? 0n),
      collectedPaymentsCount: paymentCollectedInPeriod._count.id,
      expectedRentPaisa: byLineType.RENT?.totalPaisa ?? 0,
      expectedServiceChargePaisa: byLineType.SERVICE_CHARGE?.totalPaisa ?? 0,
      openingArrearsPaisa: byLineType.OPENING_ARREARS?.totalPaisa ?? 0,
      pendingProofsCount,
      pendingPtpCount,
    },
    overdueList: overdueInvoices.map((inv) => ({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      billingPeriod: inv.billingPeriod,
      homeId: inv.tenancy.unit.homeId,
      propertyName: inv.tenancy.unit.property.name,
      unitCode: inv.tenancy.unit.unitCode,
      tenantName: inv.tenancy.tenant?.fullName || 'Tenant',
      tenantPhone: inv.tenancy.tenant?.phoneNormalized || '',
      totalAmountPaisa: Number(inv.totalAmountPaisa),
      paidAmountPaisa: Number(inv.paidAmountPaisa),
      remainingAmountPaisa: Number(inv.remainingAmountPaisa),
      dueAt: inv.dueAt.toISOString(),
      lastReminderAt: inv.lastReminderAt ? inv.lastReminderAt.toISOString() : null,
      activePtpSummary: inv.activePtpSummary,
    })),
    policy: DEFAULT_PLATFORM_POLICY,
  };
}

export async function getMonthlyCollectionReport(params: {
  homeownerId: string;
  billingPeriod: string;
  propertyId?: string;
}) {
  const { startUtc, endUtc } = getDhakaMonthBounds(params.billingPeriod);
  const propertyFilter = params.propertyId ? { unit: { propertyId: params.propertyId } } : undefined;

  const [invoicesInMonth, paymentsInMonth] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        homeownerId: params.homeownerId,
        billingPeriod: params.billingPeriod,
        status: { not: InvoiceStatus.VOID },
        ...(propertyFilter ? { tenancy: propertyFilter } : {}),
      },
      include: {
        lines: true,
        tenancy: {
          include: {
            unit: { include: { property: true } },
            tenant: { select: { fullName: true } },
          },
        },
      },
      orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.paymentLedger.findMany({
      where: {
        homeownerId: params.homeownerId,
        paidDate: { gte: startUtc, lt: endUtc },
        ...(propertyFilter ? { tenancy: propertyFilter } : {}),
      },
      include: {
        tenancy: {
          include: {
            unit: { include: { property: true } },
            tenant: { select: { fullName: true } },
          },
        },
        receipt: { select: { receiptNumber: true } },
      },
      orderBy: [{ paidDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  // Fetch invoice billingPeriod for payments collected in this month to distinguish invoice month vs payment date
  const invoiceIds = Array.from(new Set(paymentsInMonth.map((p) => p.invoiceId)));
  const paidInvoices = invoiceIds.length
    ? await prisma.invoice.findMany({
        where: { id: { in: invoiceIds } },
        select: { id: true, invoiceNumber: true, billingPeriod: true },
      })
    : [];
  const invoiceMap = new Map(paidInvoices.map((i) => [i.id, i]));

  const byMethod: Record<string, number> = {};
  for (const p of paymentsInMonth) {
    byMethod[p.method] = (byMethod[p.method] ?? 0) + Number(p.amountPaisa);
  }

  let totalInvoicedPaisa = 0;
  let totalOpeningArrearsPaisa = 0;
  let totalAppliedToPeriodInvoicesPaisa = 0;
  let totalOutstandingOnPeriodInvoicesPaisa = 0;

  const invoiceRows = invoicesInMonth.map((inv) => {
    const openingArrears = inv.lines
      .filter((l) => l.lineType === InvoiceLineType.OPENING_ARREARS)
      .reduce((sum, l) => sum + Number(l.amountPaisa), 0);

    totalInvoicedPaisa += Number(inv.totalAmountPaisa);
    totalOpeningArrearsPaisa += openingArrears;
    totalAppliedToPeriodInvoicesPaisa += Number(inv.paidAmountPaisa);
    totalOutstandingOnPeriodInvoicesPaisa += Number(inv.remainingAmountPaisa);

    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      billingPeriod: inv.billingPeriod,
      homeId: inv.tenancy.unit.homeId,
      propertyName: inv.tenancy.unit.property.name,
      unitCode: inv.tenancy.unit.unitCode,
      tenantName: inv.tenancy.tenant?.fullName || 'Tenant',
      status: inv.status,
      openingArrearsPaisa: openingArrears,
      totalAmountPaisa: Number(inv.totalAmountPaisa),
      paidAmountPaisa: Number(inv.paidAmountPaisa),
      remainingAmountPaisa: Number(inv.remainingAmountPaisa),
    };
  });

  const paymentRows = paymentsInMonth.map((p) => {
    const linkedInv = invoiceMap.get(p.invoiceId);
    return {
      paymentId: p.id,
      receiptNumber: p.receipt?.receiptNumber || null,
      invoiceNumber: linkedInv?.invoiceNumber || p.invoiceId,
      invoiceBillingPeriod: linkedInv?.billingPeriod || 'N/A',
      paymentMonth: params.billingPeriod,
      paidDate: p.paidDate.toISOString().slice(0, 10),
      confirmedAt: p.confirmedAt.toISOString(),
      homeId: p.tenancy.unit.homeId,
      tenantName: p.tenancy.tenant?.fullName || 'Tenant',
      method: p.method,
      referenceKey: p.referenceKey,
      amountPaisa: Number(p.amountPaisa),
    };
  });

  const totalCollectedByPaymentDatePaisa = paymentRows.reduce((s, r) => s + r.amountPaisa, 0);

  return {
    billingPeriod: params.billingPeriod,
    totals: {
      totalInvoicedPaisa,
      totalOpeningArrearsPaisa,
      totalAppliedToPeriodInvoicesPaisa,
      totalOutstandingOnPeriodInvoicesPaisa,
      totalCollectedByPaymentDatePaisa,
      byMethodPaisa: byMethod,
    },
    invoiceRows,
    paymentRows,
  };
}

export async function getAuthorizedInvoiceForPdf(invoiceId: string, user: { id: string; role: string }) {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      lines: { orderBy: { sortOrder: 'asc' } },
      tenancy: {
        include: {
          unit: { include: { property: true } },
          homeowner: { select: { fullName: true } },
          tenant: { select: { id: true, fullName: true } },
        },
      },
    },
  });

  if (!inv) {
    throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }

  const isOwner = user.role === 'HOMEOWNER' && inv.homeownerId === user.id;
  const isTenant = user.role === 'TENANT' && (await isTenancyMember(inv.tenancy.id, user.id));
  const isAdmin = user.role === 'ADMIN';

  if (!isOwner && !isTenant && !isAdmin) {
    throw new DomainError(403, 'FORBIDDEN', 'You do not have permission to access this invoice.');
  }

  const payments = await prisma.paymentLedger.findMany({
    where: { invoiceId: inv.id },
    orderBy: { confirmedAt: 'asc' },
    select: { referenceKey: true, method: true, amountPaisa: true, paidDate: true },
  });

  return { inv, payments };
}
