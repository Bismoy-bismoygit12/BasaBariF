import { Router } from 'express';
import { AutoPayStatus, LanguageCode, MaintenanceCategory, TenancyStatus, UserRole } from '@prisma/client';
import {
  bdtToPaisa,
  createMaintenanceSchema,
  createPaymentAttemptSchema,
  createPtpSchema,
  submitOfflineProofSchema,
} from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { getGatewayCapabilities } from '../lib/providers/paymentProviders.ts';
import { listInvoicesCursor } from '../services/billingService.ts';
import {
  initiateOnlineCheckout,
  listPaymentsCursor,
  proposePromiseToPay,
  submitOfflinePaymentProof,
} from '../services/paymentService.ts';
import { createMaintenanceRequest, requestOrRespondRenewal } from '../services/tenancyExtrasService.ts';
import { type AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';

export const tenantRouter = Router();

tenantRouter.use(requireAuth, requireRole(UserRole.TENANT));

tenantRouter.get('/dashboard', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tenancies = await prisma.tenancy.findMany({
      where: tenancyMemberWhere(req.authUser!.id),
      orderBy: [{ status: 'asc' }, { moveInDate: 'desc' }],
      include: {
        unit: { include: { property: true } },
        homeowner: { select: { fullName: true } },
        autopayMandates: true,
        agreements: { orderBy: { version: 'desc' }, take: 1 },
        settlement: true,
      },
    });

    const active = tenancies.find((t) => t.status === TenancyStatus.ACTIVE) || tenancies[0] || null;
    const pendingInvoices = active
      ? await prisma.invoice.findMany({
          where: { tenancyId: active.id, status: { in: ['UNPAID', 'PARTIALLY_PAID'] } },
          orderBy: { dueAt: 'asc' },
          include: { lines: { orderBy: { sortOrder: 'asc' } } },
        })
      : [];

    const recentNotifications = active
      ? await prisma.reminderLog.findMany({
          where: { tenancyId: active.id },
          orderBy: { createdAt: 'desc' },
          take: 5,
        })
      : [];

    const openMaintenanceCount = active
      ? await prisma.maintenanceRequest.count({
          where: { tenancyId: active.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        })
      : 0;

    res.json({
      tenancy: active
        ? {
            id: active.id,
            status: active.status,
            homeId: active.unit.homeId,
            propertyName: active.unit.property.name,
            unitCode: active.unit.unitCode,
            homeownerName: active.homeowner.fullName,
            monthlyRentPaisa: Number(active.monthlyRentPaisa),
            fixedServiceChargePaisa: Number(active.fixedServiceChargePaisa),
            securityDepositPaisa: Number(active.securityDepositPaisa),
            advanceRentPaisa: Number(active.advanceRentPaisa),
            dueDay: active.dueDay,
            moveInDate: active.moveInDate.toISOString().slice(0, 10),
            moveOutDate: active.moveOutDate ? active.moveOutDate.toISOString().slice(0, 10) : null,
            preferredLanguage: active.preferredLanguage,
            autopay: active.autopayMandates.map((m) => ({
              id: m.id,
              provider: m.provider,
              status: m.status,
              authorizedMaxPaisa: Number(m.authorizedMaxPaisa),
              scheduleDay: m.scheduleDay,
              nextAttemptAt: m.nextAttemptAt ? m.nextAttemptAt.toISOString() : null,
              retryCount: m.retryCount,
              maxRetries: m.maxRetries,
              lastFailureReason: m.lastFailureReason,
              requiresReauthReason: m.requiresReauthReason,
            })),
            latestAgreementId: active.agreements[0]?.id || null,
            hasSettlement: Boolean(active.settlement),
          }
        : null,
      pendingInvoices: pendingInvoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        billingPeriod: i.billingPeriod,
        status: i.status,
        totalAmountPaisa: Number(i.totalAmountPaisa),
        paidAmountPaisa: Number(i.paidAmountPaisa),
        remainingAmountPaisa: Number(i.remainingAmountPaisa),
        dueAt: i.dueAt.toISOString(),
        activePtpSummary: i.activePtpSummary,
      })),
      recentNotifications: recentNotifications.map((n) => ({
        id: n.id,
        channel: n.channel,
        language: n.language,
        renderedBody: n.renderedBody,
        status: n.status,
        createdAt: n.createdAt.toISOString(),
      })),
      openMaintenanceCount,
      gateways: getGatewayCapabilities(),
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/invoices', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await listInvoicesCursor({
      role: 'TENANT',
      userId: req.authUser!.id,
      status: req.query.status ? String(req.query.status) : undefined,
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/payments', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await listPaymentsCursor({
      role: 'TENANT',
      userId: req.authUser!.id,
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/payments/checkout', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createPaymentAttemptSchema.parse(req.body);
    const result = await initiateOnlineCheckout({
      ...parsed,
      tenantUserId: req.authUser!.id,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/payments/offline-proof', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = submitOfflineProofSchema.parse(req.body);
    const proof = await submitOfflinePaymentProof({
      ...parsed,
      tenantUserId: req.authUser!.id,
    });
    res.status(201).json({ proof });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/payment-plans', async (req: AuthenticatedRequest, res, next) => {
  try {
    const plans = await prisma.promiseToPayPlan.findMany({
      where: { tenancy: tenancyMemberWhere(req.authUser!.id) },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        installments: { orderBy: { installmentNo: 'asc' } },
        invoice: { select: { invoiceNumber: true, remainingAmountPaisa: true, billingPeriod: true } },
      },
    });
    res.json({
      plans: plans.map((p) => ({
        id: p.id,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoice.invoiceNumber,
        billingPeriod: p.invoice.billingPeriod,
        invoiceRemainingPaisa: Number(p.invoice.remainingAmountPaisa),
        status: p.status,
        coveredAmountPaisa: Number(p.coveredAmountPaisa),
        notes: p.notes,
        homeownerNote: p.homeownerNote,
        installments: p.installments.map((i) => ({
          id: i.id,
          installmentNo: i.installmentNo,
          dueDate: i.dueDate.toISOString().slice(0, 10),
          amountPaisa: Number(i.amountPaisa),
          paidPaisa: Number(i.paidPaisa),
          status: i.status,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/payment-plans', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createPtpSchema.parse(req.body);
    const plan = await proposePromiseToPay({
      ...parsed,
      proposedById: req.authUser!.id,
    });
    res.status(201).json({ plan });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/autopay/consent', async (req: AuthenticatedRequest, res, next) => {
  try {
    const provider = String(req.body?.provider || 'bkash').toLowerCase();
    const maxBdt = Number(req.body?.authorizedMaxBdt || 0);
    const scheduleDay = Number(req.body?.scheduleDay || 10);
    const caps = getGatewayCapabilities().find((g) => g.provider === provider);
    if (!caps || !caps.recurringSupported) {
      throw new DomainError(
        400,
        'RECURRING_UNSUPPORTED',
        `Recurring Auto-Pay is not currently enabled for ${provider.toUpperCase()}.`,
      );
    }
    const tenancy = await prisma.tenancy.findFirst({
      where: { ...tenancyMemberWhere(req.authUser!.id), status: TenancyStatus.ACTIVE },
    });
    if (!tenancy) {
      throw new DomainError(404, 'ACTIVE_TENANCY_NOT_FOUND', 'No active tenancy found.');
    }

    const mandate = await prisma.autoPayMandate.upsert({
      where: { tenancyId_provider: { tenancyId: tenancy.id, provider } },
      create: {
        tenancyId: tenancy.id,
        provider,
        status: AutoPayStatus.ACTIVE,
        authorizedMaxPaisa: BigInt(bdtToPaisa(maxBdt)),
        scheduleDay,
        consentReference: `CONSENT-${provider.toUpperCase()}-${tenancy.id.slice(-6).toUpperCase()}`,
      },
      update: {
        status: AutoPayStatus.ACTIVE,
        authorizedMaxPaisa: BigInt(bdtToPaisa(maxBdt)),
        scheduleDay,
        retryCount: 0,
        lastFailureReason: null,
        requiresReauthReason: null,
      },
    });
    res.json({
      mandate: {
        id: mandate.id,
        provider: mandate.provider,
        status: mandate.status,
        authorizedMaxPaisa: Number(mandate.authorizedMaxPaisa),
        scheduleDay: mandate.scheduleDay,
      },
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/autopay/cancel', async (req: AuthenticatedRequest, res, next) => {
  try {
    const provider = String(req.body?.provider || 'bkash').toLowerCase();
    const tenancy = await prisma.tenancy.findFirst({
      where: { ...tenancyMemberWhere(req.authUser!.id), status: TenancyStatus.ACTIVE },
    });
    if (!tenancy) {
      throw new DomainError(404, 'ACTIVE_TENANCY_NOT_FOUND', 'No active tenancy found.');
    }
    await prisma.autoPayMandate.updateMany({
      where: { tenancyId: tenancy.id, provider },
      data: { status: AutoPayStatus.CANCELLED, nextAttemptAt: null },
    });
    res.json({ cancelled: true });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/notifications', async (req: AuthenticatedRequest, res, next) => {
  try {
    const logs = await prisma.reminderLog.findMany({
      where: { tenancy: tenancyMemberWhere(req.authUser!.id) },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    res.json({ items: logs });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/maintenance', async (req: AuthenticatedRequest, res, next) => {
  try {
    const items = await prisma.maintenanceRequest.findMany({
      where: { tenancy: tenancyMemberWhere(req.authUser!.id) },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { attachments: true },
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/maintenance', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createMaintenanceSchema.parse(req.body);
    const item = await createMaintenanceRequest({
      tenantUserId: req.authUser!.id,
      category: parsed.category as MaintenanceCategory,
      title: parsed.title,
      description: parsed.description,
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/agreements', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tenancies = await prisma.tenancy.findMany({
      where: tenancyMemberWhere(req.authUser!.id),
      include: {
        unit: { include: { property: true } },
        agreements: { orderBy: { version: 'desc' } },
        settlement: true,
      },
      orderBy: { moveInDate: 'desc' },
    });
    res.json({
      tenancies: tenancies.map((t) => ({
        id: t.id,
        homeId: t.unit.homeId,
        propertyName: t.unit.property.name,
        unitCode: t.unit.unitCode,
        status: t.status,
        securityDepositPaisa: Number(t.securityDepositPaisa),
        advanceRentPaisa: Number(t.advanceRentPaisa),
        agreements: t.agreements.map((a) => ({
          id: a.id,
          version: a.version,
          title: a.title,
          termsSummary: a.termsSummary,
          effectiveFrom: a.effectiveFrom.toISOString().slice(0, 10),
          expiresAt: a.expiresAt.toISOString().slice(0, 10),
          scheduledIncreasePaisa: a.scheduledIncreasePaisa ? Number(a.scheduledIncreasePaisa) : null,
          scheduledIncreaseDate: a.scheduledIncreaseDate ? a.scheduledIncreaseDate.toISOString().slice(0, 10) : null,
          renewalStatus: a.renewalStatus,
          renewalResponseNote: a.renewalResponseNote,
        })),
        settlement: t.settlement
          ? {
              id: t.settlement.id,
              moveOutDate: t.settlement.moveOutDate.toISOString().slice(0, 10),
              netRefundToTenantPaisa: Number(t.settlement.netRefundToTenantPaisa),
              netPayableByTenantPaisa: Number(t.settlement.netPayableByTenantPaisa),
            }
          : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/agreements/:id/renewal-request', async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await requestOrRespondRenewal({
      agreementId: req.params.id,
      actorId: req.authUser!.id,
      actorRole: 'TENANT',
      note: req.body?.note ? String(req.body.note) : undefined,
    });
    res.json({ agreement: updated });
  } catch (err) {
    next(err);
  }
});

tenantRouter.patch('/settings', async (req: AuthenticatedRequest, res, next) => {
  try {
    const lang = req.body?.language === 'BN' ? LanguageCode.BN : LanguageCode.EN;
    await prisma.$transaction([
      prisma.user.update({
        where: { id: req.authUser!.id },
        data: { language: lang },
      }),
      prisma.tenancy.updateMany({
        where: { ...tenancyMemberWhere(req.authUser!.id), status: TenancyStatus.ACTIVE },
        data: { preferredLanguage: lang },
      }),
    ]);
    res.json({ language: lang });
  } catch (err) {
    next(err);
  }
});
