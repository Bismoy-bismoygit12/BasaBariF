import { Router } from 'express';
import { MaintenanceStatus, ReminderChannel, UserRole } from '@prisma/client';
import {
  createAgreementSchema,
  createPropertySchema,
  createUnitSchema,
  decidePtpSchema,
  finalizeSettlementSchema,
  generateInvoicesSchema,
  homeownerRecordPaymentSchema,
  inviteTenantSchema,
  updateMaintenanceSchema,
} from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import {
  commitExcelImport,
  createProperty,
  createUnit,
  issueTenantInvitation,
  listHomeownerProperties,
  listHomeownerTenants,
  previewExcelImport,
  revokeOrReissueInvitation,
} from '../services/propertyService.ts';
import {
  generateMonthlyInvoices,
  getHomeownerDashboard,
  getMonthlyCollectionReport,
  listInvoicesCursor,
} from '../services/billingService.ts';
import {
  decidePromiseToPay,
  homeownerRecordOfflinePayment,
  listPaymentsCursor,
  reviewOfflineProof,
} from '../services/paymentService.ts';
import { sendManualReminder } from '../services/reminderService.ts';
import {
  createAgreementVersion,
  finalizeMoveOutSettlement,
  requestOrRespondRenewal,
  updateMaintenanceRequest,
} from '../services/tenancyExtrasService.ts';
import { type AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { emailInviteSchema, issueEmailInvitation } from '../services/emailInviteService.ts';

export const homeownerRouter = Router();

homeownerRouter.use(requireAuth, requireRole(UserRole.HOMEOWNER));

homeownerRouter.get('/dashboard', async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = await getHomeownerDashboard({
      homeownerId: req.authUser!.id,
      billingPeriod: req.query.month ? String(req.query.month) : undefined,
      propertyId: req.query.propertyId ? String(req.query.propertyId) : undefined,
      unitId: req.query.unitId ? String(req.query.unitId) : undefined,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/properties', async (req: AuthenticatedRequest, res, next) => {
  try {
    const properties = await listHomeownerProperties(req.authUser!.id);
    res.json({ properties });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/properties', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createPropertySchema.parse(req.body);
    const property = await createProperty(req.authUser!.id, parsed);
    res.status(201).json({ property });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/units', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createUnitSchema.parse(req.body);
    const unit = await createUnit(req.authUser!.id, parsed);
    res.status(201).json({ unit });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/tenants', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tenancies = await listHomeownerTenants(
      req.authUser!.id,
      req.query.status ? String(req.query.status) : undefined,
    );
    res.json({ tenancies });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/invitations/email', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = emailInviteSchema.parse(req.body);
    res.status(201).json(await issueEmailInvitation(req.authUser!.id, parsed));
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/invitations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = inviteTenantSchema.parse(req.body);
    const result = await issueTenantInvitation(req.authUser!.id, parsed);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/invitations/:id/revoke', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await revokeOrReissueInvitation(req.authUser!.id, req.params.id, 'REVOKE');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/invitations/:id/reissue', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await revokeOrReissueInvitation(req.authUser!.id, req.params.id, 'REISSUE');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/import/preview', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { propertyId, fileName, fileBase64 } = req.body as {
      propertyId: string;
      fileName: string;
      fileBase64: string;
    };
    if (!propertyId || !fileName || !fileBase64) {
      throw new DomainError(400, 'MISSING_FILE', 'propertyId, fileName, and fileBase64 are required.');
    }
    const buffer = Buffer.from(fileBase64, 'base64');
    const preview = await previewExcelImport(req.authUser!.id, propertyId, fileName, buffer);
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/import/:batchId/commit', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await commitExcelImport(req.authUser!.id, req.params.batchId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/invoices', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await listInvoicesCursor({
      role: 'HOMEOWNER',
      userId: req.authUser!.id,
      tenancyId: req.query.tenancyId ? String(req.query.tenancyId) : undefined,
      billingPeriod: req.query.month ? String(req.query.month) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/invoices/generate', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = generateInvoicesSchema.parse(req.body);
    const result = await generateMonthlyInvoices({
      billingPeriod: parsed.billingPeriod,
      homeownerId: req.authUser!.id,
      propertyId: parsed.propertyId,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/payments', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await listPaymentsCursor({
      role: 'HOMEOWNER',
      userId: req.authUser!.id,
      tenancyId: req.query.tenancyId ? String(req.query.tenancyId) : undefined,
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/offline-proofs', async (req: AuthenticatedRequest, res, next) => {
  try {
    const proofs = await prisma.offlinePaymentProof.findMany({
      where: { invoice: { homeownerId: req.authUser!.id } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        invoice: {
          include: {
            tenancy: {
              include: {
                unit: { include: { property: true } },
                tenant: { select: { fullName: true } },
              },
            },
          },
        },
      },
    });
    res.json({
      proofs: proofs.map((p) => ({
        id: p.id,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoice.invoiceNumber,
        homeId: p.invoice.tenancy.unit.homeId,
        tenantName: p.invoice.tenancy.tenant?.fullName || 'Tenant',
        method: p.method,
        amountPaisa: Number(p.amountPaisa),
        externalRef: p.externalRef,
        paidDate: p.paidDate.toISOString().slice(0, 10),
        notes: p.notes,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/offline-proofs/:id/review', async (req: AuthenticatedRequest, res, next) => {
  try {
    const decision = req.body?.decision === 'REJECT' ? 'REJECT' : 'CONFIRM';
    const result = await reviewOfflineProof({
      proofId: req.params.id,
      homeownerId: req.authUser!.id,
      decision,
      reviewNote: req.body?.reviewNote ? String(req.body.reviewNote) : undefined,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/payments/record', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = homeownerRecordPaymentSchema.parse(req.body);
    const result = await homeownerRecordOfflinePayment({
      homeownerId: req.authUser!.id,
      ...parsed,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/payment-plans', async (req: AuthenticatedRequest, res, next) => {
  try {
    const plans = await prisma.promiseToPayPlan.findMany({
      where: { tenancy: { homeownerId: req.authUser!.id } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        installments: { orderBy: { installmentNo: 'asc' } },
        invoice: { select: { invoiceNumber: true, remainingAmountPaisa: true, billingPeriod: true } },
        tenancy: {
          include: {
            unit: true,
            tenant: { select: { fullName: true, phoneNormalized: true } },
          },
        },
      },
    });
    res.json({
      plans: plans.map((p) => ({
        id: p.id,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoice.invoiceNumber,
        billingPeriod: p.invoice.billingPeriod,
        invoiceRemainingPaisa: Number(p.invoice.remainingAmountPaisa),
        homeId: p.tenancy.unit.homeId,
        tenantName: p.tenancy.tenant?.fullName || 'Tenant',
        status: p.status,
        coveredAmountPaisa: Number(p.coveredAmountPaisa),
        notes: p.notes,
        homeownerNote: p.homeownerNote,
        version: p.version,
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

homeownerRouter.post('/payment-plans/:id/decide', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = decidePtpSchema.parse(req.body);
    const result = await decidePromiseToPay({
      planId: req.params.id,
      homeownerId: req.authUser!.id,
      ...parsed,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/reminders/send', async (req: AuthenticatedRequest, res, next) => {
  try {
    const invoiceId = String(req.body?.invoiceId || '');
    const channel = (req.body?.channel as ReminderChannel) || ReminderChannel.WHATSAPP;
    const result = await sendManualReminder({
      homeownerId: req.authUser!.id,
      invoiceId,
      channel,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/maintenance', async (req: AuthenticatedRequest, res, next) => {
  try {
    const items = await prisma.maintenanceRequest.findMany({
      where: { homeownerId: req.authUser!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        tenancy: {
          include: {
            unit: { include: { property: true } },
            tenant: { select: { fullName: true } },
          },
        },
        attachments: true,
      },
    });
    res.json({
      items: items.map((m) => ({
        id: m.id,
        category: m.category,
        title: m.title,
        description: m.description,
        status: m.status,
        responseNote: m.responseNote,
        homeId: m.tenancy.unit.homeId,
        propertyName: m.tenancy.unit.property.name,
        tenantName: m.tenancy.tenant?.fullName || 'Tenant',
        createdAt: m.createdAt.toISOString(),
        resolvedAt: m.resolvedAt ? m.resolvedAt.toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.patch('/maintenance/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = updateMaintenanceSchema.parse(req.body);
    const updated = await updateMaintenanceRequest({
      requestId: req.params.id,
      homeownerId: req.authUser!.id,
      status: parsed.status as MaintenanceStatus,
      responseNote: parsed.responseNote,
    });
    res.json({ item: updated });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/agreements', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tenancies = await prisma.tenancy.findMany({
      where: { homeownerId: req.authUser!.id },
      include: {
        unit: { include: { property: true } },
        tenant: { select: { fullName: true } },
        agreements: { orderBy: { version: 'desc' } },
        settlement: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      tenancies: tenancies.map((t) => ({
        id: t.id,
        homeId: t.unit.homeId,
        propertyName: t.unit.property.name,
        unitCode: t.unit.unitCode,
        tenantName: t.tenant?.fullName || 'Pending',
        status: t.status,
        securityDepositPaisa: Number(t.securityDepositPaisa),
        advanceRentPaisa: Number(t.advanceRentPaisa),
        agreements: t.agreements.map((a) => ({
          id: a.id,
          version: a.version,
          title: a.title,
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

homeownerRouter.post('/agreements', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createAgreementSchema.parse(req.body);
    const agreement = await createAgreementVersion({
      homeownerId: req.authUser!.id,
      ...parsed,
    });
    res.status(201).json({ agreement });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/agreements/:id/renewal-response', async (req: AuthenticatedRequest, res, next) => {
  try {
    const decision = req.body?.decision === 'DECLINED' ? 'DECLINED' : 'APPROVED';
    const result = await requestOrRespondRenewal({
      agreementId: req.params.id,
      actorId: req.authUser!.id,
      actorRole: 'HOMEOWNER',
      decision,
      note: req.body?.note ? String(req.body.note) : undefined,
    });
    res.json({ agreement: result });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.post('/settlements/finalize', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = finalizeSettlementSchema.parse(req.body);
    const settlement = await finalizeMoveOutSettlement({
      homeownerId: req.authUser!.id,
      ...parsed,
    });
    res.status(201).json({ settlement });
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/reports/monthly', async (req: AuthenticatedRequest, res, next) => {
  try {
    const billingPeriod = req.query.month ? String(req.query.month) : new Date().toISOString().slice(0, 7);
    const report = await getMonthlyCollectionReport({
      homeownerId: req.authUser!.id,
      billingPeriod,
      propertyId: req.query.propertyId ? String(req.query.propertyId) : undefined,
    });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

homeownerRouter.get('/reports/monthly/csv', async (req: AuthenticatedRequest, res, next) => {
  try {
    const billingPeriod = req.query.month ? String(req.query.month) : new Date().toISOString().slice(0, 7);
    const report = await getMonthlyCollectionReport({
      homeownerId: req.authUser!.id,
      billingPeriod,
      propertyId: req.query.propertyId ? String(req.query.propertyId) : undefined,
    });
    const header = 'RecordType,InvoiceNumber,InvoiceMonth,PaymentDate,HomeID,Tenant,Method,AmountBDT,RemainingBDT,Status\n';
    const lines = [
      ...report.invoiceRows.map(
        (r) =>
          `INVOICE,${r.invoiceNumber},${r.billingPeriod},,${r.homeId},"${r.tenantName}",,${(r.totalAmountPaisa / 100).toFixed(2)},${(r.remainingAmountPaisa / 100).toFixed(2)},${r.status}`,
      ),
      ...report.paymentRows.map(
        (p) =>
          `PAYMENT,${p.invoiceNumber},${p.invoiceBillingPeriod},${p.paidDate},${p.homeId},"${p.tenantName}",${p.method},${(p.amountPaisa / 100).toFixed(2)},,CONFIRMED`,
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bashabari-report-${billingPeriod}.csv"`);
    res.send(header + lines.join('\n'));
  } catch (err) {
    next(err);
  }
});
