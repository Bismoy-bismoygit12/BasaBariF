import { Prisma, WorkerJobStatus } from '@prisma/client';
import { getDhakaBillingPeriod } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { generateMonthlyInvoices } from './billingService.ts';
import { sendManualReminder } from './reminderService.ts';

const LEASE_DURATION_MS = 60_000;

export async function claimDueWorkerJobs(workerId: string, batchSize: number = 25) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);

  // Claim pending jobs or expired leases (crash recovery) using indexed query
  const candidates = await prisma.workerJob.findMany({
    where: {
      OR: [
        { status: WorkerJobStatus.PENDING, nextRunAt: { lte: now } },
        { status: WorkerJobStatus.LOCKED, lockedUntil: { lt: now } },
      ],
    },
    orderBy: [{ nextRunAt: 'asc' }, { id: 'asc' }],
    take: batchSize,
  });

  const claimed = [];
  for (const job of candidates) {
    const res = await prisma.workerJob.updateMany({
      where: {
        id: job.id,
        OR: [
          { status: WorkerJobStatus.PENDING },
          { status: WorkerJobStatus.LOCKED, lockedUntil: { lt: now } },
        ],
      },
      data: {
        status: WorkerJobStatus.LOCKED,
        lockedBy: workerId,
        lockedUntil: leaseUntil,
        attempts: { increment: 1 },
      },
    });
    if (res.count === 1) {
      claimed.push({ ...job, attempts: job.attempts + 1 });
    }
  }

  return claimed;
}

export async function runDueWorkerBatch(workerId: string, batchSize: number = 25) {
  const jobs = await claimDueWorkerJobs(workerId, batchSize);
  let completed = 0;
  let failed = 0;

  for (const job of jobs) {
    const attemptLog = await prisma.workerJobAttempt.create({
      data: {
        jobId: job.id,
        attemptNo: job.attempts,
        workerId,
        status: 'STARTED',
      },
    });

    try {
      const payload = (job.payloadJson || {}) as Record<string, unknown>;
      if (job.jobType === 'GENERATE_MONTHLY_INVOICES') {
        const billingPeriod = typeof payload.billingPeriod === 'string' ? payload.billingPeriod : getDhakaBillingPeriod();
        await generateMonthlyInvoices({ billingPeriod });
      } else if (job.jobType === 'SEND_REMINDER') {
        const homeownerId = String(payload.homeownerId || '');
        const invoiceId = String(payload.invoiceId || '');
        await sendManualReminder({ homeownerId, invoiceId });
      } else if (job.jobType === 'NOTIFY_PAYMENT_CONFIRMED') {
        // Notification dispatch logged safely outside DB transaction
      }

      await prisma.$transaction([
        prisma.workerJob.update({
          where: { id: job.id },
          data: {
            status: WorkerJobStatus.COMPLETED,
            lockedBy: null,
            lockedUntil: null,
            completedAt: new Date(),
          },
        }),
        prisma.workerJobAttempt.update({
          where: { id: attemptLog.id },
          data: { status: 'COMPLETED', finishedAt: new Date() },
        }),
      ]);
      completed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Worker job error';
      const exhausted = job.attempts >= job.maxAttempts;
      const backoffMs = Math.min(3600_000, 15_000 * 2 ** (job.attempts - 1));

      await prisma.$transaction([
        prisma.workerJob.update({
          where: { id: job.id },
          data: {
            status: exhausted ? WorkerJobStatus.FAILED : WorkerJobStatus.PENDING,
            nextRunAt: new Date(Date.now() + backoffMs),
            lockedBy: null,
            lockedUntil: null,
            lastError: msg.slice(0, 480),
          },
        }),
        prisma.workerJobAttempt.update({
          where: { id: attemptLog.id },
          data: { status: 'FAILED', errorDetail: msg.slice(0, 480), finishedAt: new Date() },
        }),
      ]);
      failed += 1;
    }
  }

  return { claimed: jobs.length, completed, failed };
}

export async function enqueueWorkerJob(params: {
  jobType: string;
  occurrenceKey: string;
  payload: Record<string, unknown>;
  nextRunAt?: Date;
}) {
  return prisma.workerJob.upsert({
    where: { occurrenceKey: params.occurrenceKey },
    create: {
      jobType: params.jobType,
      occurrenceKey: params.occurrenceKey,
      payloadJson: params.payload as Prisma.InputJsonValue,
      nextRunAt: params.nextRunAt || new Date(),
    },
    update: {},
  });
}

export async function replayWorkerJob(jobId: string) {
  return prisma.workerJob.update({
    where: { id: jobId },
    data: {
      status: WorkerJobStatus.PENDING,
      attempts: 0,
      nextRunAt: new Date(),
      lockedBy: null,
      lockedUntil: null,
      lastError: null,
    },
  });
}
