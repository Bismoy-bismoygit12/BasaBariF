import { Router } from 'express';
import { LanguageCode, UserRole } from '@prisma/client';
import {
  createPaymentAttemptSchema,
  createPtpSchema,
  reminderVerifyPhoneSchema,
  reportPaymentProblemSchema,
} from '@bashabari/shared';
import { checkDbHealth, prisma } from '../lib/prisma.ts';
import {
  getGatewayCapabilities,
  getPaymentProviderMode,
  isPaymentSimulatorEnabled,
  verifyProviderCallbackSignature,
} from '../lib/providers/paymentProviders.ts';
import { getMessagingProviderMode } from '../lib/providers/messagingProviders.ts';
import {
  generateAgreementPdf,
  generateInvoicePdf,
  generateReceiptPdf,
  generateSettlementPdf,
} from '../lib/pdf.ts';
import { extractSessionToken } from '../lib/cookies.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { getPublicCmsPageBySlug, getPublicCmsPayload } from '../services/adminCmsService.ts';
import { getAuthorizedInvoiceForPdf } from '../services/billingService.ts';
import {
  getAuthorizedReceiptForPdf,
  initiateOnlineCheckout,
  processProviderCallback,
  proposePromiseToPay,
} from '../services/paymentService.ts';
import {
  inspectReminderLink,
  reportPaymentProblemFromReminder,
  verifyReminderLinkPhone,
} from '../services/reminderService.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { getAllowedCorsOrigins } from '../lib/cors.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';


function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Returns a redirect target that is the app deep link, a same-host URL, or an allow-listed web origin. */
function resolveSafeReturnUrl(candidate: unknown, req: { headers: Record<string, unknown> }): string {
  const fallback = 'bashabari://payment-return';
  if (typeof candidate !== 'string' || !candidate) return fallback;
  if (candidate.startsWith('bashabari://')) return candidate;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fallback;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    if (url.host === host || getAllowedCorsOrigins().has(url.origin)) return url.toString();
  } catch {
    // fall through
  }
  return fallback;
}

export const publicRouter = Router();
const reminderRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'reminder' });
// Phone checks on a reminder link are capped per link across all IPs to stop phone-number guessing.
const reminderTokenLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 20,
  keyPrefix: 'reminder-token',
  keyBy: (req) => `token:${String(req.params.token || '')}`,
});

publicRouter.get('/health', async (_req, res) => {
  const db = await checkDbHealth();
  res.json({
    ok: db.dbStatus === 'connected',
    service: 'bashabari-api',
    dbStatus: db.dbStatus,
    dbMessage: db.message,
    paymentProviderMode: getPaymentProviderMode(),
    messagingProviderMode: getMessagingProviderMode(),
    setupCommands: [
      'createdb bashabari  # local PostgreSQL 14+',
      'cp .env.example .env',
      'npx prisma migrate deploy',
      'npm run db:seed',
      'npm run dev',
    ],
  });
});

publicRouter.get('/public/cms', async (req, res, next) => {
  try {
    const lang = req.query.lang === 'BN' ? LanguageCode.BN : LanguageCode.EN;
    const sections = await getPublicCmsPayload(lang);
    res.json({ language: lang, sections });
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/public/cms/:slug', async (req, res, next) => {
  try {
    const lang = req.query.lang === 'BN' ? LanguageCode.BN : LanguageCode.EN;
    const preview = req.query.preview === '1' || req.query.preview === 'true';
    let isAdmin = false;
    if (preview) {
      const { token } = extractSessionToken(req);
      if (token) {
        const session = await prisma.session.findUnique({
          where: { tokenDigest: sha256Hex(token) },
          include: { user: { select: { role: true, status: true } } },
        });
        isAdmin = Boolean(session && !session.revokedAt && session.expiresAt > new Date() && session.user.role === UserRole.ADMIN && session.user.status === 'ACTIVE');
      }
    }
    const page = await getPublicCmsPageBySlug(req.params.slug, lang, preview, isAdmin);
    if (!page) {
      res.status(404).json({ error: 'CMS_PAGE_NOT_FOUND', message: 'Page not found.' });
      return;
    }
    res.json({ page });
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/payments/capabilities', (_req, res) => {
  res.json({
    mode: getPaymentProviderMode(),
    gateways: getGatewayCapabilities(),
  });
});

publicRouter.get('/payments/:attemptId/status', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { id: req.params.attemptId },
      include: {
        invoice: {
          include: { tenancy: true },
        },
      },
    });
    if (!attempt) {
      throw new DomainError(404, 'ATTEMPT_NOT_FOUND', 'Payment attempt not found.');
    }
    const isOwner = attempt.invoice.homeownerId === req.authUser!.id;
    const isTenant = await isTenancyMember(attempt.invoice.tenancy.id, req.authUser!.id);
    if (!isOwner && !isTenant && req.authUser!.role !== UserRole.ADMIN) {
      throw new DomainError(403, 'FORBIDDEN', 'Unauthorized payment attempt access.');
    }

    res.json({
      attemptId: attempt.id,
      status: attempt.status,
      provider: attempt.provider,
      providerTxnId: attempt.providerTxnId,
      amountPaisa: Number(attempt.amountPaisa),
      invoiceRemainingPaisa: Number(attempt.invoice.remainingAmountPaisa),
      invoiceStatus: attempt.invoice.status,
      failureReason: attempt.failureReason,
    });
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/payments/callback/:provider', async (req, res, next) => {
  try {
    const { provider } = req.params;
    const { attemptId, providerTxnId, outcome, failureReason } = req.body as {
      attemptId: string;
      providerTxnId: string;
      outcome: 'SUCCESS' | 'FAILED';
      failureReason?: string;
    };
    if (!attemptId || !providerTxnId || !outcome) {
      throw new DomainError(400, 'INVALID_CALLBACK', 'attemptId, providerTxnId, and outcome are required.');
    }
    if (outcome !== 'SUCCESS' && outcome !== 'FAILED') {
      throw new DomainError(400, 'INVALID_CALLBACK', 'outcome must be SUCCESS or FAILED.');
    }
    // Callbacks must be signed with WEBHOOK_SIGNING_SECRET; unsigned or forged callbacks never touch the ledger.
    const signatureHeader = req.headers['x-bashabari-signature'];
    const signatureCheck = verifyProviderCallbackSignature(
      { provider, attemptId: String(attemptId), providerTxnId: String(providerTxnId), outcome },
      typeof signatureHeader === 'string' ? signatureHeader : undefined,
    );
    if (signatureCheck === 'NOT_CONFIGURED') {
      throw new DomainError(503, 'CALLBACK_SIGNING_NOT_CONFIGURED', 'Payment callbacks are disabled until WEBHOOK_SIGNING_SECRET is configured.');
    }
    if (signatureCheck === 'INVALID') {
      throw new DomainError(401, 'INVALID_CALLBACK_SIGNATURE', 'Payment callback signature is missing or invalid.');
    }
    const result = await processProviderCallback({
      provider: provider.toLowerCase(),
      providerTxnId: String(providerTxnId),
      attemptId: String(attemptId),
      outcome,
      failureReason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/payments/simulator/checkout', async (req, res, next) => {
  try {
    if (!isPaymentSimulatorEnabled()) {
      res.status(403).json({ error: 'SIMULATOR_DISABLED', message: 'Payment simulator is disabled on this server.' });
      return;
    }
    const attemptId = String(req.query.attemptId || '');
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { id: attemptId },
      include: { invoice: true },
    });
    if (!attempt) {
      res.status(404).send('Payment attempt not found.');
      return;
    }
    const bdt = (Number(attempt.amountPaisa) / 100).toLocaleString('en-BD');
    const returnUrl = typeof req.query.returnUrl === 'string' ? req.query.returnUrl.slice(0, 300) : '';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // helmet's default "no-referrer" makes browsers send `Origin: null` on form posts, which the CSRF check
    // (rightly) rejects for cookie sessions. Same-origin keeps the real Origin on this page's own form.
    res.setHeader('Referrer-Policy', 'same-origin');
    res.send(`<!doctype html>
<html><head><title>Bashabari ${attempt.provider.toUpperCase()} Development Simulator</title>
<style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:32px;max-width:520px;margin:auto}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px}
button{padding:10px 16px;border-radius:8px;border:0;font-weight:600;cursor:pointer;margin-right:8px}
.ok{background:#ea580c;color:#fff}.fail{background:#dc2626;color:#fff}</style></head>
<body><div class="card">
<h2>Development Payment Simulator (${attempt.provider.toUpperCase()})</h2>
<p><strong>Simulated gateway only</strong> — never enabled in production live mode.</p>
<p>Invoice: ${attempt.invoice.invoiceNumber}<br/>Amount: BDT ${bdt}<br/>Txn Ref: ${attempt.providerTxnId}</p>
<form method="POST" action="/api/v1/payments/simulator/complete">
<input type="hidden" name="attemptId" value="${attempt.id}"/>
<input type="hidden" name="provider" value="${attempt.provider}"/>
<input type="hidden" name="providerTxnId" value="${attempt.providerTxnId}"/>
<input type="hidden" name="returnUrl" value="${escapeHtml(returnUrl)}"/>
<button class="ok" name="outcome" value="SUCCESS" type="submit">Simulate Confirmed Payment</button>
<button class="fail" name="outcome" value="FAILED" type="submit">Simulate Failed Debit</button>
</form></div></body></html>`);
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/payments/simulator/complete', async (req, res, next) => {
  try {
    if (!isPaymentSimulatorEnabled()) {
      res.status(403).json({ error: 'SIMULATOR_DISABLED', message: 'Payment simulator is disabled on this server.' });
      return;
    }
    const { attemptId, outcome, returnUrl } = req.body as {
      attemptId: string;
      outcome: 'SUCCESS' | 'FAILED';
      returnUrl?: string;
    };
    const attempt = await prisma.paymentAttempt.findUnique({ where: { id: String(attemptId || '') } });
    if (!attempt || !attempt.providerTxnId) {
      throw new DomainError(404, 'ATTEMPT_NOT_FOUND', 'Payment attempt not found.');
    }
    const result = await processProviderCallback({
      provider: attempt.provider,
      providerTxnId: attempt.providerTxnId,
      attemptId: attempt.id,
      outcome: outcome === 'FAILED' ? 'FAILED' : 'SUCCESS',
      failureReason: outcome === 'FAILED' ? 'Simulated user/provider decline' : undefined,
    });
    if (req.headers.accept?.includes('application/json')) {
      res.json(result);
      return;
    }
    // Hand control back to the app: the native in-app browser closes on the bashabari:// deep link,
    // and the web app lands on its /payment-return screen. Only trusted return targets are followed.
    const target = resolveSafeReturnUrl(returnUrl, req);
    const sep = target.includes('?') ? '&' : '?';
    res.redirect(`${target}${sep}attemptId=${encodeURIComponent(attempt.id)}&outcome=${outcome === 'FAILED' ? 'FAILED' : 'SUCCESS'}`);
  } catch (err) {
    next(err);
  }
});

// Reminder short-lived action link routes
publicRouter.get('/reminder/:token', reminderRateLimiter, async (req, res, next) => {
  try {
    const info = await inspectReminderLink(req.params.token);
    res.json(info);
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/reminder/:token/verify', reminderRateLimiter, reminderTokenLimiter, async (req, res, next) => {
  try {
    const parsed = reminderVerifyPhoneSchema.parse(req.body);
    const verified = await verifyReminderLinkPhone(req.params.token, parsed.phone);
    res.json(verified);
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/reminder/:token/checkout', reminderRateLimiter, reminderTokenLimiter, async (req, res, next) => {
  try {
    const phoneCheck = reminderVerifyPhoneSchema.parse({ phone: req.body?.phone });
    const verified = await verifyReminderLinkPhone(req.params.token, phoneCheck.phone);
    const payload = createPaymentAttemptSchema.parse({
      ...req.body,
      invoiceId: verified.invoice.id,
    });
    const resAttempt = await initiateOnlineCheckout({
      ...payload,
      verifiedTenancyId: verified.tenancyId,
    });
    res.json(resAttempt);
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/reminder/:token/ptp', reminderRateLimiter, reminderTokenLimiter, async (req, res, next) => {
  try {
    const phoneCheck = reminderVerifyPhoneSchema.parse({ phone: req.body?.phone });
    const verified = await verifyReminderLinkPhone(req.params.token, phoneCheck.phone);
    const payload = createPtpSchema.parse({
      ...req.body,
      invoiceId: verified.invoice.id,
    });
    const plan = await proposePromiseToPay({
      ...payload,
      proposedById: verified.tenantUserId,
      verifiedTenancyId: verified.tenancyId,
    });
    res.status(201).json({ plan });
  } catch (err) {
    next(err);
  }
});

publicRouter.post('/reminder/:token/report-problem', reminderRateLimiter, reminderTokenLimiter, async (req, res, next) => {
  try {
    const parsed = reportPaymentProblemSchema.parse(req.body);
    const report = await reportPaymentProblemFromReminder({
      rawToken: req.params.token,
      ...parsed,
    });
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
});

// Authorized PDF download routes
publicRouter.get('/files/invoice/:id/pdf', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { inv, payments } = await getAuthorizedInvoiceForPdf(req.params.id, req.authUser!);
    const pdf = await generateInvoicePdf({
      invoiceNumber: inv.invoiceNumber,
      billingPeriod: inv.billingPeriod,
      homeId: inv.tenancy.unit.homeId,
      propertyName: inv.tenancy.unit.property.name,
      unitCode: inv.tenancy.unit.unitCode,
      homeownerName: inv.tenancy.homeowner.fullName,
      tenantName: inv.tenancy.tenant?.fullName || 'Tenant',
      status: inv.status,
      issuedAt: inv.issuedAt,
      dueAt: inv.dueAt,
      lines: inv.lines.map((l) => ({
        description: l.description,
        lineType: l.lineType,
        amountPaisa: Number(l.amountPaisa),
      })),
      payments: payments.map((p) => ({
        referenceKey: p.referenceKey,
        method: p.method,
        amountPaisa: Number(p.amountPaisa),
        paidDate: p.paidDate,
      })),
      totalAmountPaisa: Number(inv.totalAmountPaisa),
      paidAmountPaisa: Number(inv.paidAmountPaisa),
      remainingAmountPaisa: Number(inv.remainingAmountPaisa),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNumber}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/files/receipt/:id/pdf', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const receipt = await getAuthorizedReceiptForPdf(req.params.id, req.authUser!);
    const pdf = await generateReceiptPdf({
      receiptNumber: receipt.receiptNumber,
      invoiceNumber: receipt.invoice.invoiceNumber,
      billingPeriod: receipt.invoice.billingPeriod,
      homeId: receipt.invoice.tenancy.unit.homeId,
      propertyName: receipt.invoice.tenancy.unit.property.name,
      unitCode: receipt.invoice.tenancy.unit.unitCode,
      homeownerName: receipt.invoice.tenancy.homeowner.fullName,
      tenantName: receipt.invoice.tenancy.tenant?.fullName || 'Tenant',
      method: receipt.payment.method,
      providerRef: receipt.payment.referenceKey,
      paidAmountPaisa: Number(receipt.payment.amountPaisa),
      remainingBalancePaisa: Number(receipt.invoice.remainingAmountPaisa),
      paidDate: receipt.payment.paidDate,
      confirmedAt: receipt.payment.confirmedAt,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${receipt.receiptNumber}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/files/agreement/:id/pdf', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const agreement = await prisma.agreement.findUnique({
      where: { id: req.params.id },
      include: {
        tenancy: {
          include: {
            unit: { include: { property: true } },
            homeowner: { select: { fullName: true } },
            tenant: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!agreement) {
      throw new DomainError(404, 'AGREEMENT_NOT_FOUND', 'Agreement not found.');
    }
    const isOwner = req.authUser!.role === UserRole.HOMEOWNER && agreement.tenancy.homeownerId === req.authUser!.id;
    const isTenant = req.authUser!.role === UserRole.TENANT && (await isTenancyMember(agreement.tenancy.id, req.authUser!.id));
    const isAdmin = req.authUser!.role === UserRole.ADMIN;
    if (!isOwner && !isTenant && !isAdmin) {
      throw new DomainError(403, 'FORBIDDEN', 'Unauthorized agreement access.');
    }

    const pdf = await generateAgreementPdf({
      title: agreement.title,
      version: agreement.version,
      homeId: agreement.tenancy.unit.homeId,
      propertyName: agreement.tenancy.unit.property.name,
      unitCode: agreement.tenancy.unit.unitCode,
      homeownerName: agreement.tenancy.homeowner.fullName,
      tenantName: agreement.tenancy.tenant?.fullName || 'Tenant',
      monthlyRentPaisa: Number(agreement.monthlyRentPaisa),
      fixedServicePaisa: Number(agreement.fixedServicePaisa),
      securityDepositPaisa: Number(agreement.securityDepositPaisa),
      effectiveFrom: agreement.effectiveFrom,
      expiresAt: agreement.expiresAt,
      termsSummary: agreement.termsSummary,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="agreement-v${agreement.version}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/files/settlement/:tenancyId/pdf', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const settlement = await prisma.moveOutSettlement.findUnique({
      where: { tenancyId: req.params.tenancyId },
      include: {
        tenancy: {
          include: {
            unit: { include: { property: true } },
            homeowner: { select: { fullName: true } },
            tenant: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!settlement) {
      throw new DomainError(404, 'SETTLEMENT_NOT_FOUND', 'Move-out settlement not found.');
    }
    const isOwner = req.authUser!.role === UserRole.HOMEOWNER && settlement.tenancy.homeownerId === req.authUser!.id;
    const isTenant = req.authUser!.role === UserRole.TENANT && (await isTenancyMember(settlement.tenancy.id, req.authUser!.id));
    const isAdmin = req.authUser!.role === UserRole.ADMIN;
    if (!isOwner && !isTenant && !isAdmin) {
      throw new DomainError(403, 'FORBIDDEN', 'Unauthorized settlement access.');
    }

    const pdf = await generateSettlementPdf({
      homeId: settlement.tenancy.unit.homeId,
      propertyName: settlement.tenancy.unit.property.name,
      unitCode: settlement.tenancy.unit.unitCode,
      homeownerName: settlement.tenancy.homeowner.fullName,
      tenantName: settlement.tenancy.tenant?.fullName || 'Tenant',
      moveOutDate: settlement.moveOutDate,
      securityDepositPaisa: Number(settlement.securityDepositPaisa),
      advanceRentPaisa: Number(settlement.advanceRentPaisa),
      unpaidRentPaisa: Number(settlement.unpaidRentPaisa),
      unpaidServicePaisa: Number(settlement.unpaidServicePaisa),
      adjustmentPaisa: Number(settlement.adjustmentPaisa),
      adjustmentReason: settlement.adjustmentReason,
      netPayableByTenantPaisa: Number(settlement.netPayableByTenantPaisa),
      netRefundToTenantPaisa: Number(settlement.netRefundToTenantPaisa),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="settlement-${settlement.tenancy.unit.homeId}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});
