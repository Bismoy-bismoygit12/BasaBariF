import {
  InvoiceStatus,
  LanguageCode,
  PtpStatus,
  ReminderChannel,
  ReminderDeliveryStatus,
} from '@prisma/client';
import { formatBdt, normalizeBangladeshPhone } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { appBaseUrl } from './notificationService.ts';
import { generateOpaqueToken, sha256Hex } from '../lib/crypto.ts';
import { dispatchMessageViaProvider, renderTemplateString } from '../lib/providers/messagingProviders.ts';
import { DomainError } from '../middleware/errorHandler.ts';

const DEFAULT_FALLBACK_BODY: Record<LanguageCode, string> = {
  EN: 'Hello {{tenantName}}, invoice {{invoiceNumber}} ({{homeId}}) has remaining balance {{remainingAmountBdt}} due {{dueDate}}. Manage or pay securely: {{actionUrl}}',
  BN: 'প্রিয় {{tenantName}}, {{homeId}} ইউনিটের ইনভয়েস {{invoiceNumber}}-এর বকেয়া {{remainingAmountBdt}} (শেষ তারিখ {{dueDate}})। পরিশোধ বা তারিখ প্রস্তাব করতে দেখুন: {{actionUrl}}',
};

export async function sendManualReminder(params: {
  homeownerId: string;
  invoiceId: string;
  channel?: ReminderChannel;
}) {
  const inv = await prisma.invoice.findFirst({
    where: { id: params.invoiceId, homeownerId: params.homeownerId },
    include: {
      tenancy: {
        include: {
          unit: { include: { property: true } },
          tenant: true,
          homeowner: { select: { fullName: true } },
        },
      },
      promisePlans: {
        where: { status: PtpStatus.APPROVED },
        include: { installments: { orderBy: { dueDate: 'asc' } } },
      },
    },
  });

  if (!inv) {
    throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }
  if (inv.status === InvoiceStatus.PAID || inv.remainingAmountPaisa <= 0n) {
    return { skipped: true, reason: 'INVOICE_ALREADY_PAID' };
  }

  const tenant = inv.tenancy.tenant;
  if (!tenant) {
    throw new DomainError(400, 'NO_TENANT_LINKED', 'No verified tenant linked to this tenancy.');
  }

  const channel = params.channel || ReminderChannel.WHATSAPP;
  const language = inv.tenancy.preferredLanguage || tenant.language || LanguageCode.EN;
  const templateKey = new Date() > inv.dueAt ? 'OVERDUE_REMINDER' : 'DUE_DATE_REMINDER';

  const rawToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const actionUrl = `${appBaseUrl()}/reminder/${rawToken}`;

  await prisma.reminderLink.create({
    data: {
      invoiceId: inv.id,
      tenancyId: inv.tenancyId,
      tokenDigest: sha256Hex(rawToken),
      expiresAt,
    },
  });

  const template = await prisma.notificationTemplate.findUnique({
    where: {
      templateKey_channel_language: {
        templateKey,
        channel,
        language,
      },
    },
  });

  const bodyPattern = template?.body || DEFAULT_FALLBACK_BODY[language];
  const renderedBody = renderTemplateString(bodyPattern, {
    tenantName: tenant.fullName,
    homeownerName: inv.tenancy.homeowner.fullName,
    homeId: inv.tenancy.unit.homeId,
    propertyName: inv.tenancy.unit.property.name,
    unitCode: inv.tenancy.unit.unitCode,
    billingPeriod: inv.billingPeriod,
    invoiceNumber: inv.invoiceNumber,
    totalAmountBdt: formatBdt(Number(inv.totalAmountPaisa)),
    remainingAmountBdt: formatBdt(Number(inv.remainingAmountPaisa)),
    dueDate: inv.dueAt.toISOString().slice(0, 10),
    actionUrl,
    receiptNumber: '',
  });

  const occurrenceKey = `MANUAL:${inv.id}:${channel}:${Date.now()}`;
  const recipient = channel === ReminderChannel.EMAIL ? tenant.email || '' : tenant.phoneNormalized || '';

  const dispatchRes = await dispatchMessageViaProvider({
    channel: channel as unknown as import('@bashabari/shared').ReminderChannel,
    language: language as unknown as import('@bashabari/shared').LanguageCode,
    recipient,
    subject: template?.subject || `Rent Reminder — ${inv.invoiceNumber}`,
    body: renderedBody,
    idempotencyKey: occurrenceKey,
  });

  const log = await prisma.reminderLog.create({
    data: {
      occurrenceKey,
      invoiceId: inv.id,
      tenancyId: inv.tenancyId,
      channel,
      language,
      templateKey,
      renderedBody,
      status:
        dispatchRes.status === 'DELIVERED'
          ? ReminderDeliveryStatus.DELIVERED
          : dispatchRes.status === 'SENT'
            ? ReminderDeliveryStatus.SENT
            : dispatchRes.status === 'AMBIGUOUS_RECONCILE'
              ? ReminderDeliveryStatus.AMBIGUOUS_RECONCILE
              : ReminderDeliveryStatus.FAILED,
      providerMessageId: dispatchRes.providerMessageId || null,
      failureReason: dispatchRes.failureReason || null,
      scheduledFor: new Date(),
      sentAt: dispatchRes.status === 'FAILED' ? null : new Date(),
    },
  });

  await prisma.invoice.update({
    where: { id: inv.id },
    data: { lastReminderAt: new Date() },
  });

  return {
    skipped: false,
    logId: log.id,
    channel: log.channel,
    language: log.language,
    deliveryStatus: log.status,
    reminderPath: `/reminder/${rawToken}`,
    rawToken,
  };
}

export async function inspectReminderLink(rawToken: string) {
  const link = await prisma.reminderLink.findUnique({
    where: { tokenDigest: sha256Hex(rawToken) },
    include: {
      invoice: {
        include: {
          tenancy: {
            include: {
              unit: { include: { property: true } },
              tenant: { select: { phoneNormalized: true } },
            },
          },
        },
      },
    },
  });

  if (!link) {
    throw new DomainError(404, 'REMINDER_LINK_NOT_FOUND', 'Reminder link is invalid.');
  }

  const expired = link.expiresAt.getTime() <= Date.now();
  return {
    expired,
    expiresAt: link.expiresAt.toISOString(),
    invoiceNumber: link.invoice.invoiceNumber,
    homeId: link.invoice.tenancy.unit.homeId,
    propertyName: link.invoice.tenancy.unit.property.name,
    maskedPhone: link.invoice.tenancy.tenant?.phoneNormalized
      ? `${link.invoice.tenancy.tenant.phoneNormalized.slice(0, 6)}****${link.invoice.tenancy.tenant.phoneNormalized.slice(-3)}`
      : '',
  };
}

export async function verifyReminderLinkPhone(rawToken: string, phoneInput: string) {
  const link = await prisma.reminderLink.findUnique({
    where: { tokenDigest: sha256Hex(rawToken) },
    include: {
      invoice: {
        include: {
          lines: { orderBy: { sortOrder: 'asc' } },
          receipts: { orderBy: { issuedAt: 'desc' }, take: 3 },
          tenancy: {
            include: {
              unit: { include: { property: true } },
              tenant: { select: { id: true, fullName: true, phoneNormalized: true } },
              homeowner: { select: { fullName: true } },
            },
          },
        },
      },
    },
  });

  if (!link) {
    throw new DomainError(404, 'REMINDER_LINK_NOT_FOUND', 'Reminder link is invalid.');
  }
  if (link.expiresAt.getTime() <= Date.now()) {
    throw new DomainError(410, 'REMINDER_LINK_EXPIRED', 'This reminder link has expired. Sign in or request a fresh reminder link.');
  }

  const normalized = normalizeBangladeshPhone(phoneInput);
  const expectedPhone = link.invoice.tenancy.tenant?.phoneNormalized;
  if (!expectedPhone || normalized !== expectedPhone) {
    throw new DomainError(403, 'PHONE_VERIFICATION_FAILED', 'Phone number does not match the tenant assigned to this invoice.');
  }

  await prisma.reminderLink.update({
    where: { id: link.id },
    data: { verifiedAt: new Date() },
  });

  const inv = link.invoice;
  return {
    verified: true,
    tenancyId: inv.tenancyId,
    tenantUserId: inv.tenancy.tenant?.id || '',
    invoice: {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      totalAmountPaisa: Number(inv.totalAmountPaisa),
      paidAmountPaisa: Number(inv.paidAmountPaisa),
      remainingAmountPaisa: Number(inv.remainingAmountPaisa),
      dueAt: inv.dueAt.toISOString(),
      homeId: inv.tenancy.unit.homeId,
      propertyName: inv.tenancy.unit.property.name,
      unitCode: inv.tenancy.unit.unitCode,
      tenantName: inv.tenancy.tenant?.fullName || 'Tenant',
      homeownerName: inv.tenancy.homeowner.fullName,
      lines: inv.lines.map((l) => ({
        description: l.description,
        lineType: l.lineType,
        amountPaisa: Number(l.amountPaisa),
      })),
      receipts: inv.receipts.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        issuedAt: r.issuedAt.toISOString(),
      })),
    },
  };
}

export async function reportPaymentProblemFromReminder(params: {
  rawToken: string;
  phone: string;
  issueSummary: string;
  transactionRef?: string;
}) {
  const verified = await verifyReminderLinkPhone(params.rawToken, params.phone);
  const report = await prisma.paymentProblemReport.create({
    data: {
      invoiceId: verified.invoice.id,
      tenancyId: verified.tenancyId,
      reportedPhone: normalizeBangladeshPhone(params.phone),
      issueSummary: params.issueSummary.trim(),
      transactionRef: params.transactionRef?.trim() || null,
    },
  });
  return { id: report.id, status: report.status, invoiceId: verified.invoice.id };
}
