import {
  AutoPayStatus,
  InvoiceStatus,
  OfflineProofStatus,
  PaymentAttemptStatus,
  PaymentMethod,
  Prisma,
  PtpInstallmentStatus,
  PtpStatus,
  ReminderDeliveryStatus,
} from '@prisma/client';
import { bdtToPaisa } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { DEFAULT_PLATFORM_POLICY } from '../lib/policy.ts';
import { initiateProviderCheckout } from '../lib/providers/paymentProviders.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';

function formatPtpSummary(status: string, installmentsCount: number, coveredPaisa: bigint): string {
  const bdt = Number(coveredPaisa) / 100;
  return `${status} · ${installmentsCount} inst. · BDT ${bdt.toLocaleString('en-BD')}`;
}

export async function listPaymentsCursor(params: {
  role: 'HOMEOWNER' | 'TENANT';
  userId: string;
  tenancyId?: string;
  cursor?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const where: Prisma.PaymentLedgerWhereInput = {};
  if (params.role === 'HOMEOWNER') {
    where.homeownerId = params.userId;
  } else {
    where.tenancy = tenancyMemberWhere(params.userId);
  }
  if (params.tenancyId) where.tenancyId = params.tenancyId;

  if (params.cursor) {
    const [confirmedIso, cursorId] = params.cursor.split('|');
    const confirmedDate = new Date(confirmedIso);
    if (!Number.isNaN(confirmedDate.getTime()) && cursorId) {
      where.OR = [
        { confirmedAt: { lt: confirmedDate } },
        { confirmedAt: confirmedDate, id: { lt: cursorId } },
      ];
    }
  }

  const rows = await prisma.paymentLedger.findMany({
    where,
    orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: {
      receipt: true,
      tenancy: {
        include: {
          unit: { include: { property: true } },
          tenant: { select: { fullName: true } },
        },
      },
    },
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];

  const invoiceIds = Array.from(new Set(items.map((r) => r.invoiceId)));
  const invoices = invoiceIds.length
    ? await prisma.invoice.findMany({
        where: { id: { in: invoiceIds } },
        select: { id: true, invoiceNumber: true, billingPeriod: true },
      })
    : [];
  const invMap = new Map(invoices.map((i) => [i.id, i]));

  return {
    items: items.map((p) => {
      const inv = invMap.get(p.invoiceId);
      return {
        id: p.id,
        invoiceId: p.invoiceId,
        invoiceNumber: inv?.invoiceNumber || p.invoiceId,
        billingPeriod: inv?.billingPeriod || '',
        homeId: p.tenancy.unit.homeId,
        propertyName: p.tenancy.unit.property.name,
        unitCode: p.tenancy.unit.unitCode,
        tenantName: p.tenancy.tenant?.fullName || 'Tenant',
        method: p.method,
        provider: p.provider,
        providerTxnId: p.providerTxnId,
        referenceKey: p.referenceKey,
        amountPaisa: Number(p.amountPaisa),
        paidDate: p.paidDate.toISOString().slice(0, 10),
        confirmedAt: p.confirmedAt.toISOString(),
        reconciliationFlag: p.reconciliationFlag,
        excessPaisa: Number(p.excessPaisa),
        receiptId: p.receipt?.id || null,
        receiptNumber: p.receipt?.receiptNumber || null,
      };
    }),
    nextCursor: hasMore && last ? `${last.confirmedAt.toISOString()}|${last.id}` : null,
    hasMore,
  };
}

export async function initiateOnlineCheckout(params: {
  invoiceId: string;
  tenantUserId?: string;
  verifiedTenancyId?: string;
  method: PaymentMethod;
  amountBdt: number;
  idempotencyKey: string;
  returnUrl?: string;
}) {
  const existingByKey = await prisma.paymentAttempt.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existingByKey) {
    return {
      attemptId: existingByKey.id,
      status: existingByKey.status,
      checkoutUrl: existingByKey.checkoutUrl,
      providerTxnId: existingByKey.providerTxnId,
      amountPaisa: Number(existingByKey.amountPaisa),
      idempotentReplay: true,
    };
  }

  const amountPaisa = BigInt(bdtToPaisa(params.amountBdt));
  if (amountPaisa <= 0n) {
    throw new DomainError(400, 'INVALID_AMOUNT', 'Payment amount must be greater than zero.');
  }

  const attempt = await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id: params.invoiceId },
      include: { tenancy: true },
    });
    if (!inv) {
      throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    }
    if (params.tenantUserId && !(await isTenancyMember(inv.tenancy.id, params.tenantUserId))) {
      throw new DomainError(403, 'FORBIDDEN', 'You do not have permission to pay this invoice.');
    }
    if (params.verifiedTenancyId && inv.tenancyId !== params.verifiedTenancyId) {
      throw new DomainError(403, 'FORBIDDEN', 'Reminder link does not match this invoice.');
    }
    if (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.VOID || inv.remainingAmountPaisa <= 0n) {
      throw new DomainError(409, 'INVOICE_ALREADY_CLEARED', 'This invoice is already fully paid.');
    }
    if (amountPaisa > inv.remainingAmountPaisa) {
      throw new DomainError(400, 'AMOUNT_EXCEEDS_BALANCE', 'Payment amount exceeds remaining invoice balance.');
    }

    // Check active Auto-Pay retry that can still debit the tenant
    const activeAutoPay = await tx.autoPayMandate.findFirst({
      where: {
        tenancyId: inv.tenancyId,
        status: { in: [AutoPayStatus.ACTIVE, AutoPayStatus.RETRYING] },
      },
    });
    if (activeAutoPay && activeAutoPay.status === AutoPayStatus.RETRYING && activeAutoPay.nextAttemptAt && activeAutoPay.nextAttemptAt > new Date()) {
      throw new DomainError(
        409,
        'AUTOPAY_RETRY_PENDING',
        `An automatic debit retry is scheduled for ${activeAutoPay.nextAttemptAt.toISOString()}. Wait for retry completion or cancel Auto-Pay first.`,
      );
    }

    // Prevent competing live checkout attempt
    const activeAttempt = await tx.paymentAttempt.findFirst({
      where: {
        invoiceId: inv.id,
        status: { in: [PaymentAttemptStatus.INITIATED, PaymentAttemptStatus.PENDING_PROVIDER, PaymentAttemptStatus.UNKNOWN_RECONCILE] },
        expiresAt: { gt: new Date() },
      },
    });
    if (activeAttempt) {
      throw new DomainError(
        409,
        'CONCURRENT_PAYMENT_ATTEMPT',
        'A payment attempt is already in progress for this invoice. Complete or resolve it before starting another.',
        { activeAttemptId: activeAttempt.id },
      );
    }

    return tx.paymentAttempt.create({
      data: {
        invoiceId: inv.id,
        tenancyId: inv.tenancyId,
        method: params.method,
        provider: params.method.toLowerCase(),
        idempotencyKey: params.idempotencyKey,
        amountPaisa,
        status: PaymentAttemptStatus.INITIATED,
        expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      },
      include: { invoice: { select: { invoiceNumber: true } } },
    });
  });

  // External provider initiation occurs outside DB lock
  const initRes = initiateProviderCheckout({
    method: params.method as unknown as import('@bashabari/shared').PaymentMethod,
    attemptId: attempt.id,
    invoiceNumber: attempt.invoice.invoiceNumber,
    amountPaisa: Number(attempt.amountPaisa),
    returnUrl: params.returnUrl,
  });

  const updated = await prisma.paymentAttempt.update({
    where: { id: attempt.id },
    data: {
      provider: initRes.provider,
      providerTxnId: initRes.providerTxnId,
      checkoutUrl: initRes.checkoutUrl,
      status: PaymentAttemptStatus.PENDING_PROVIDER,
    },
  });

  return {
    attemptId: updated.id,
    status: updated.status,
    checkoutUrl: updated.checkoutUrl,
    providerTxnId: updated.providerTxnId,
    amountPaisa: Number(updated.amountPaisa),
    simulated: initRes.simulated,
    idempotentReplay: false,
  };
}

export async function confirmVerifiedPayment(params: {
  invoiceId: string;
  method: PaymentMethod;
  provider: string;
  providerTxnId: string;
  amountPaisa: bigint;
  currency?: string;
  paidDate?: Date;
  attemptId?: string;
  recordedById?: string;
  notes?: string;
}) {
  if ((params.currency || 'BDT') !== 'BDT') {
    throw new DomainError(400, 'CURRENCY_MISMATCH', 'Only BDT payments are accepted.');
  }
  if (params.amountPaisa <= 0n) {
    throw new DomainError(400, 'INVALID_AMOUNT', 'Payment amount must be positive.');
  }

  return prisma.$transaction(async (tx) => {
    // 1. Check idempotency via unique (provider, providerTxnId)
    const existingLedger = await tx.paymentLedger.findFirst({
      where: {
        provider: params.provider,
        providerTxnId: params.providerTxnId,
      },
      include: { receipt: true },
    });

    if (existingLedger) {
      const currentInvoice = await tx.invoice.findUnique({ where: { id: existingLedger.invoiceId } });
      return {
        idempotentReplay: true,
        paymentId: existingLedger.id,
        receiptNumber: existingLedger.receipt?.receiptNumber || null,
        remainingAmountPaisa: Number(currentInvoice?.remainingAmountPaisa ?? 0n),
        invoiceStatus: currentInvoice?.status || InvoiceStatus.UNPAID,
        reconciliationFlag: existingLedger.reconciliationFlag,
      };
    }

    // 2. Serialize concurrent writes on this invoice using row-level lock
    await tx.$queryRawUnsafe('SELECT id FROM "invoices" WHERE id = $1 FOR UPDATE', params.invoiceId);

    const invoice = await tx.invoice.findUnique({
      where: { id: params.invoiceId },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!invoice) {
      throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    }

    if (params.attemptId) {
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: params.attemptId } });
      // Re-checked under the invoice row lock so two concurrent callbacks for one attempt cannot both post.
      if (attempt && attempt.status === PaymentAttemptStatus.CONFIRMED) {
        const currentLedger = await tx.paymentLedger.findFirst({
          where: { invoiceId: invoice.id, provider: attempt.provider },
          orderBy: { confirmedAt: 'desc' },
          include: { receipt: true },
        });
        return {
          idempotentReplay: true,
          paymentId: currentLedger?.id || '',
          receiptNumber: currentLedger?.receipt?.receiptNumber || null,
          remainingAmountPaisa: Number(invoice.remainingAmountPaisa),
          invoiceStatus: invoice.status,
          reconciliationFlag: currentLedger?.reconciliationFlag ?? false,
        };
      }
      if (attempt && attempt.amountPaisa !== params.amountPaisa) {
        throw new DomainError(400, 'AMOUNT_MISMATCH', 'Verified payment amount does not match payment attempt.');
      }
      if (attempt) {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { status: PaymentAttemptStatus.CONFIRMED, confirmedAt: new Date() },
        });
      }
    }

    const applicablePaisa =
      params.amountPaisa > invoice.remainingAmountPaisa ? invoice.remainingAmountPaisa : params.amountPaisa;
    const excessPaisa = params.amountPaisa - applicablePaisa;
    const reconciliationFlag = excessPaisa > 0n;

    const referenceKey = `${params.provider.toUpperCase()}:${params.providerTxnId}`;
    const confirmedAt = new Date();
    const paidDate = params.paidDate || confirmedAt;

    const ledger = await tx.paymentLedger.create({
      data: {
        invoiceId: invoice.id,
        tenancyId: invoice.tenancyId,
        homeownerId: invoice.homeownerId,
        method: params.method,
        provider: params.provider,
        providerTxnId: params.providerTxnId,
        referenceKey,
        amountPaisa: params.amountPaisa,
        currency: 'BDT',
        paidDate,
        confirmedAt,
        recordedById: params.recordedById || null,
        reconciliationFlag,
        excessPaisa,
        notes: reconciliationFlag
          ? `${params.notes ? `${params.notes} | ` : ''}Excess funds of ${Number(excessPaisa) / 100} BDT flagged for reconciliation.`
          : params.notes || null,
      },
    });

    // 3. Allocate applicable funds across invoice lines in policy order
    let unallocated = applicablePaisa;
    const order = DEFAULT_PLATFORM_POLICY.partialPaymentAllocationOrder;
    const sortedLines = [...invoice.lines].sort((a, b) => order.indexOf(a.lineType) - order.indexOf(b.lineType));

    for (const line of sortedLines) {
      if (unallocated <= 0n) break;
      const lineRemaining = line.amountPaisa - line.paidPaisa;
      if (lineRemaining <= 0n) continue;
      const alloc = unallocated > lineRemaining ? lineRemaining : unallocated;
      await tx.invoiceLine.update({
        where: { id: line.id },
        data: { paidPaisa: line.paidPaisa + alloc },
      });
      await tx.paymentAllocation.create({
        data: {
          paymentId: ledger.id,
          invoiceId: invoice.id,
          invoiceLineId: line.id,
          amountPaisa: alloc,
        },
      });
      unallocated -= alloc;
    }

    const newPaid = invoice.paidAmountPaisa + applicablePaisa;
    const newRemaining = invoice.totalAmountPaisa - newPaid;
    const newStatus = newRemaining <= 0n ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

    const updatedInvoice = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmountPaisa: newPaid,
        remainingAmountPaisa: newRemaining < 0n ? 0n : newRemaining,
        status: newStatus,
        paidAt: newStatus === InvoiceStatus.PAID ? confirmedAt : null,
      },
    });

    // 4. Issue one logical receipt
    const receiptNumber = `RCP-${invoice.billingPeriod.replace('-', '')}-${ledger.id.slice(-6).toUpperCase()}`;
    await tx.receipt.create({
      data: {
        receiptNumber,
        paymentId: ledger.id,
        invoiceId: invoice.id,
        tenancyId: invoice.tenancyId,
        pdfStatus: 'READY',
        issuedAt: confirmedAt,
      },
    });

    // 5. Update approved Promise-to-Pay installments & close plan if cleared
    const approvedPtp = await tx.promiseToPayPlan.findFirst({
      where: { invoiceId: invoice.id, status: PtpStatus.APPROVED },
      include: { installments: { orderBy: { installmentNo: 'asc' } } },
    });

    if (approvedPtp) {
      let remForPtp = applicablePaisa;
      for (const inst of approvedPtp.installments) {
        if (remForPtp <= 0n) break;
        const instDue = inst.amountPaisa - inst.paidPaisa;
        if (instDue <= 0n) continue;
        const apply = remForPtp > instDue ? instDue : remForPtp;
        const instPaid = inst.paidPaisa + apply;
        await tx.promiseInstallment.update({
          where: { id: inst.id },
          data: {
            paidPaisa: instPaid,
            status: instPaid >= inst.amountPaisa ? PtpInstallmentStatus.PAID : PtpInstallmentStatus.PENDING,
            paidAt: instPaid >= inst.amountPaisa ? confirmedAt : null,
          },
        });
        remForPtp -= apply;
      }

      const refreshedInstallments = await tx.promiseInstallment.findMany({
        where: { planId: approvedPtp.id },
      });
      const allInstPaid = refreshedInstallments.every((i) => i.status === PtpInstallmentStatus.PAID);
      if (newStatus === InvoiceStatus.PAID || allInstPaid) {
        await tx.promiseToPayPlan.update({
          where: { id: approvedPtp.id },
          data: { status: PtpStatus.COMPLETED },
        });
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { activePtpSummary: 'COMPLETED' },
        });
      }
    }

    // 6. Suppress pending scheduled reminders if invoice is now PAID
    if (newStatus === InvoiceStatus.PAID) {
      await tx.reminderLog.updateMany({
        where: { invoiceId: invoice.id, status: ReminderDeliveryStatus.QUEUED },
        data: { status: ReminderDeliveryStatus.SKIPPED_PAID },
      });
    }

    // 7. Enqueue durable payment notification job
    await tx.workerJob.upsert({
      where: { occurrenceKey: `NOTIFY_PAYMENT:${ledger.id}` },
      create: {
        jobType: 'NOTIFY_PAYMENT_CONFIRMED',
        occurrenceKey: `NOTIFY_PAYMENT:${ledger.id}`,
        payloadJson: { paymentId: ledger.id, invoiceId: invoice.id, receiptNumber },
      },
      update: {},
    });

    return {
      idempotentReplay: false,
      paymentId: ledger.id,
      receiptNumber,
      remainingAmountPaisa: Number(updatedInvoice.remainingAmountPaisa),
      paidAmountPaisa: Number(updatedInvoice.paidAmountPaisa),
      invoiceStatus: updatedInvoice.status,
      reconciliationFlag,
    };
  });
}

export async function processProviderCallback(params: {
  provider: string;
  providerTxnId: string;
  attemptId: string;
  outcome: 'SUCCESS' | 'FAILED';
  failureReason?: string;
}) {
  const attempt = await prisma.paymentAttempt.findUnique({ where: { id: params.attemptId } });
  if (!attempt) {
    throw new DomainError(404, 'ATTEMPT_NOT_FOUND', 'Payment attempt not found.');
  }

  if (attempt.provider.toLowerCase() !== params.provider.toLowerCase()) {
    throw new DomainError(400, 'PROVIDER_MISMATCH', 'Callback provider does not match the payment attempt.');
  }

  // Reorder protection: if already confirmed, ignore late failure notification & flag for reconciliation
  if (attempt.status === PaymentAttemptStatus.CONFIRMED) {
    return {
      alreadyConfirmed: true,
      note: params.outcome === 'FAILED' ? 'Conflicting late failure callback ignored; payment already confirmed.' : 'Duplicate confirmation ignored.',
    };
  }

  if (params.outcome === 'FAILED') {
    await prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        status: PaymentAttemptStatus.FAILED,
        failureReason: params.failureReason || 'Provider declined payment.',
      },
    });
    return { status: 'FAILED' };
  }

  return confirmVerifiedPayment({
    invoiceId: attempt.invoiceId,
    method: attempt.method,
    provider: params.provider,
    providerTxnId: params.providerTxnId,
    amountPaisa: attempt.amountPaisa,
    attemptId: attempt.id,
  });
}

export async function submitOfflinePaymentProof(params: {
  invoiceId: string;
  tenantUserId: string;
  method: PaymentMethod;
  amountBdt: number;
  externalRef: string;
  paidDate: string;
  notes?: string;
}) {
  const inv = await prisma.invoice.findUnique({
    where: { id: params.invoiceId },
    include: { tenancy: true },
  });
  if (!inv || !(await isTenancyMember(inv.tenancy.id, params.tenantUserId))) {
    throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }
  if (inv.status === InvoiceStatus.PAID) {
    throw new DomainError(409, 'INVOICE_ALREADY_CLEARED', 'Invoice is already paid.');
  }

  // Important invariant: submitting proof does NOT alter invoice balance until homeowner confirms!
  const proof = await prisma.offlinePaymentProof.create({
    data: {
      invoiceId: inv.id,
      tenancyId: inv.tenancyId,
      submittedById: params.tenantUserId,
      method: params.method,
      amountPaisa: BigInt(bdtToPaisa(params.amountBdt)),
      externalRef: params.externalRef.trim(),
      paidDate: new Date(`${params.paidDate}T12:00:00+06:00`),
      notes: params.notes || null,
      status: OfflineProofStatus.PENDING_CONFIRMATION,
    },
  });

  return {
    id: proof.id,
    status: proof.status,
    amountPaisa: Number(proof.amountPaisa),
    invoiceRemainingUnchangedPaisa: Number(inv.remainingAmountPaisa),
  };
}

export async function reviewOfflineProof(params: {
  proofId: string;
  homeownerId: string;
  decision: 'CONFIRM' | 'REJECT';
  reviewNote?: string;
}) {
  const proof = await prisma.offlinePaymentProof.findUnique({
    where: { id: params.proofId },
    include: { invoice: true },
  });
  if (!proof || proof.invoice.homeownerId !== params.homeownerId) {
    throw new DomainError(404, 'PROOF_NOT_FOUND', 'Payment proof not found.');
  }
  if (proof.status !== OfflineProofStatus.PENDING_CONFIRMATION) {
    throw new DomainError(409, 'PROOF_ALREADY_REVIEWED', 'This payment proof has already been reviewed.');
  }

  if (params.decision === 'REJECT') {
    await prisma.offlinePaymentProof.update({
      where: { id: proof.id },
      data: {
        status: OfflineProofStatus.REJECTED,
        reviewedById: params.homeownerId,
        reviewedAt: new Date(),
        reviewNote: params.reviewNote || 'Rejected by homeowner',
      },
    });
    return { status: 'REJECTED' };
  }

  const confirmed = await confirmVerifiedPayment({
    invoiceId: proof.invoiceId,
    method: proof.method,
    provider: 'offline_proof',
    providerTxnId: `PROOF-${proof.id}`,
    amountPaisa: proof.amountPaisa,
    paidDate: proof.paidDate,
    recordedById: params.homeownerId,
    notes: `Confirmed tenant proof (${proof.externalRef})`,
  });

  await prisma.offlinePaymentProof.update({
    where: { id: proof.id },
    data: {
      status: OfflineProofStatus.CONFIRMED,
      reviewedById: params.homeownerId,
      reviewedAt: new Date(),
      reviewNote: params.reviewNote || 'Confirmed by homeowner',
    },
  });

  return { status: 'CONFIRMED', ...confirmed };
}

export async function homeownerRecordOfflinePayment(params: {
  homeownerId: string;
  invoiceId: string;
  method: PaymentMethod;
  amountBdt: number;
  externalRef: string;
  paidDate: string;
  notes?: string;
}) {
  const inv = await prisma.invoice.findFirst({
    where: { id: params.invoiceId, homeownerId: params.homeownerId },
  });
  if (!inv) {
    throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }
  if (inv.status === InvoiceStatus.PAID) {
    throw new DomainError(409, 'INVOICE_ALREADY_CLEARED', 'Invoice is already paid.');
  }

  return confirmVerifiedPayment({
    invoiceId: inv.id,
    method: params.method,
    provider: 'homeowner_manual',
    providerTxnId: `${params.method}-${params.externalRef}-${Date.now()}`,
    amountPaisa: BigInt(bdtToPaisa(params.amountBdt)),
    paidDate: new Date(`${params.paidDate}T12:00:00+06:00`),
    recordedById: params.homeownerId,
    notes: params.notes,
  });
}

export async function proposePromiseToPay(params: {
  invoiceId: string;
  proposedById: string;
  verifiedTenancyId?: string;
  notes?: string;
  installments: Array<{ dueDate: string; amountBdt: number }>;
}) {
  const inv = await prisma.invoice.findUnique({
    where: { id: params.invoiceId },
    include: { tenancy: true },
  });
  if (!inv) {
    throw new DomainError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }
  if (params.verifiedTenancyId && inv.tenancyId !== params.verifiedTenancyId) {
    throw new DomainError(403, 'FORBIDDEN', 'Unauthorized tenancy.');
  }
  if (!params.verifiedTenancyId && !(await isTenancyMember(inv.tenancy.id, params.proposedById))) {
    throw new DomainError(403, 'FORBIDDEN', 'You cannot propose a plan for this invoice.');
  }
  if (inv.status === InvoiceStatus.PAID || inv.remainingAmountPaisa <= 0n) {
    throw new DomainError(409, 'INVOICE_ALREADY_CLEARED', 'Cannot create a Promise-to-Pay plan for a cleared invoice.');
  }

  const installmentRows = params.installments.map((inst, idx) => ({
    installmentNo: idx + 1,
    dueDate: new Date(`${inst.dueDate}T23:59:59+06:00`),
    amountPaisa: BigInt(bdtToPaisa(inst.amountBdt)),
  }));
  const coveredAmountPaisa = installmentRows.reduce((s, i) => s + i.amountPaisa, 0n);

  if (coveredAmountPaisa > inv.remainingAmountPaisa) {
    throw new DomainError(400, 'EXCEEDS_REMAINING', 'Total Promise-to-Pay installments exceed remaining invoice balance.');
  }

  const latestVersion = await prisma.promiseToPayPlan.count({ where: { invoiceId: inv.id } });

  const plan = await prisma.promiseToPayPlan.create({
    data: {
      invoiceId: inv.id,
      tenancyId: inv.tenancyId,
      proposedById: params.proposedById,
      status: PtpStatus.PROPOSED,
      coveredAmountPaisa,
      notes: params.notes || null,
      version: latestVersion + 1,
      installments: {
        create: installmentRows,
      },
    },
    include: { installments: { orderBy: { installmentNo: 'asc' } } },
  });

  // Note: proposed/revised plans do NOT take effect until homeowner approves!
  return {
    id: plan.id,
    status: plan.status,
    coveredAmountPaisa: Number(plan.coveredAmountPaisa),
    uncoveredAmountPaisa: Number(inv.remainingAmountPaisa - plan.coveredAmountPaisa),
    installments: plan.installments.map((i) => ({
      id: i.id,
      installmentNo: i.installmentNo,
      dueDate: i.dueDate.toISOString().slice(0, 10),
      amountPaisa: Number(i.amountPaisa),
      status: i.status,
    })),
  };
}

export async function decidePromiseToPay(params: {
  planId: string;
  homeownerId: string;
  decision: 'APPROVE' | 'DECLINE' | 'REQUEST_REVISION';
  homeownerNote?: string;
}) {
  const plan = await prisma.promiseToPayPlan.findUnique({
    where: { id: params.planId },
    include: {
      invoice: true,
      installments: true,
    },
  });
  if (!plan || plan.invoice.homeownerId !== params.homeownerId) {
    throw new DomainError(404, 'PTP_NOT_FOUND', 'Promise-to-Pay plan not found.');
  }
  if (plan.invoice.status === InvoiceStatus.PAID) {
    throw new DomainError(409, 'INVOICE_ALREADY_CLEARED', 'Invoice is already cleared.');
  }

  const nextStatus =
    params.decision === 'APPROVE'
      ? PtpStatus.APPROVED
      : params.decision === 'DECLINE'
        ? PtpStatus.DECLINED
        : PtpStatus.REVISION_REQUESTED;

  await prisma.$transaction(async (tx) => {
    if (nextStatus === PtpStatus.APPROVED) {
      await tx.promiseToPayPlan.updateMany({
        where: { invoiceId: plan.invoiceId, id: { not: plan.id }, status: PtpStatus.APPROVED },
        data: { status: PtpStatus.CANCELLED },
      });
    }

    await tx.promiseToPayPlan.update({
      where: { id: plan.id },
      data: {
        status: nextStatus,
        homeownerNote: params.homeownerNote || null,
        decidedById: params.homeownerId,
        decidedAt: new Date(),
      },
    });

    await tx.invoice.update({
      where: { id: plan.invoiceId },
      data: {
        activePtpSummary:
          nextStatus === PtpStatus.APPROVED
            ? formatPtpSummary('APPROVED', plan.installments.length, plan.coveredAmountPaisa)
            : nextStatus === PtpStatus.REVISION_REQUESTED
              ? 'REVISION_REQUESTED'
              : null,
      },
    });
  });

  return { id: plan.id, status: nextStatus };
}

export async function getAuthorizedReceiptForPdf(receiptId: string, user: { id: string; role: string }) {
  const receipt = await prisma.receipt.findUnique({
    where: { id: receiptId },
    include: {
      payment: true,
      invoice: {
        include: {
          tenancy: {
            include: {
              unit: { include: { property: true } },
              homeowner: { select: { fullName: true } },
              tenant: { select: { id: true, fullName: true } },
            },
          },
        },
      },
    },
  });

  if (!receipt) {
    throw new DomainError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found.');
  }

  const isOwner = user.role === 'HOMEOWNER' && receipt.invoice.homeownerId === user.id;
  const isTenant = user.role === 'TENANT' && (await isTenancyMember(receipt.invoice.tenancy.id, user.id));
  const isAdmin = user.role === 'ADMIN';
  if (!isOwner && !isTenant && !isAdmin) {
    throw new DomainError(403, 'FORBIDDEN', 'Unauthorized receipt access.');
  }

  return receipt;
}
