import 'dotenv/config';
import {
  AccountStatus,
  InvoiceLineType,
  InvoiceStatus,
  LanguageCode,
  PaymentMethod,
  PrismaClient,
  TenancyStatus,
  UserRole,
  WorkerJobStatus,
} from '@prisma/client';
import { hashPassword } from '../apps/api/src/lib/crypto.ts';

const prisma = new PrismaClient();

async function main() {
  const countArg = process.argv.find((a) => a.startsWith('--tenancies='));
  const targetTenancies = countArg ? Number(countArg.split('=')[1]) : 1000;
  const periods = 12;

  console.log(`[Perf Seed] Generating ${targetTenancies} synthetic tenancies × ${periods} invoice periods...`);
  const passHash = await hashPassword('PerfTest2026!');

  const owner = await prisma.user.upsert({
    where: { email: 'perf.owner@bashabari.local' },
    update: {},
    create: {
      fullName: 'Synthetic Portfolio Owner',
      email: 'perf.owner@bashabari.local',
      phoneNormalized: '+8801799000001',
      passwordHash: passHash,
      role: UserRole.HOMEOWNER,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.EN,
      contactVerified: true,
    },
  });

  const prop = await prisma.property.upsert({
    where: { id: 'perf-prop-main' },
    update: {},
    create: {
      id: 'perf-prop-main',
      homeownerId: owner.id,
      name: 'Synthetic Benchmark Towers',
      addressLine: 'Sector 11, Uttara',
      area: 'Uttara',
      city: 'Dhaka',
    },
  });

  const batchSize = 100;
  for (let start = 0; start < targetTenancies; start += batchSize) {
    const end = Math.min(start + batchSize, targetTenancies);
    const ops = [];
    for (let i = start; i < end; i++) {
      const unitId = `perf-unit-${i}`;
      const homeId = `BD-PERF-${String(i).padStart(5, '0')}`;
      const tenantId = `perf-tenant-${i}`;
      const tenancyId = `perf-tenancy-${i}`;

      ops.push(
        prisma.user.upsert({
          where: { id: tenantId },
          update: {},
          create: {
            id: tenantId,
            fullName: `Synthetic Tenant ${i}`,
            email: `perf.tenant.${i}@bashabari.local`,
            phoneNormalized: `+88018${String(10000000 + i).slice(0, 8)}`,
            passwordHash: passHash,
            role: UserRole.TENANT,
            status: AccountStatus.ACTIVE,
            contactVerified: true,
          },
        }),
      );

      ops.push(
        prisma.unit.upsert({
          where: { id: unitId },
          update: {},
          create: {
            id: unitId,
            propertyId: prop.id,
            homeId,
            unitCode: `U-${i}`,
            defaultRentPaisa: 1_500_000n,
            defaultServicePaisa: 300_000n,
          },
        }),
      );

      ops.push(
        prisma.tenancy.upsert({
          where: { id: tenancyId },
          update: {},
          create: {
            id: tenancyId,
            unitId,
            homeownerId: owner.id,
            tenantId,
            status: TenancyStatus.ACTIVE,
            monthlyRentPaisa: 1_500_000n,
            fixedServiceChargePaisa: 300_000n,
            moveInDate: new Date('2025-01-01T00:00:00Z'),
          },
        }),
      );
    }
    await prisma.$transaction(ops);

    // Create 12 months of invoices with tied timestamps and mixed paid/partial/unpaid statuses
    for (let i = start; i < end; i++) {
      const tenancyId = `perf-tenancy-${i}`;
      for (let m = 1; m <= periods; m++) {
        const period = `2026-${String(m).padStart(2, '0')}`;
        const status = m <= 8 ? InvoiceStatus.PAID : m <= 10 ? InvoiceStatus.PARTIALLY_PAID : InvoiceStatus.UNPAID;
        const paid = status === InvoiceStatus.PAID ? 1_800_000n : status === InvoiceStatus.PARTIALLY_PAID ? 600_000n : 0n;
        const rem = 1_800_000n - paid;
        const invId = `perf-inv-${i}-${m}`;
        await prisma.invoice.upsert({
          where: { id: invId },
          update: {},
          create: {
            id: invId,
            invoiceNumber: `INV-${period.replace('-', '')}-${i}`,
            tenancyId,
            homeownerId: owner.id,
            billingPeriod: period,
            status,
            totalAmountPaisa: 1_800_000n,
            paidAmountPaisa: paid,
            remainingAmountPaisa: rem,
            issuedAt: new Date(`2026-${String(m).padStart(2, '0')}-01T00:00:00Z`),
            dueAt: new Date(`2026-${String(m).padStart(2, '0')}-10T17:59:59Z`),
            lines: {
              create: [
                { lineType: InvoiceLineType.RENT, description: 'Rent', amountPaisa: 1_500_000n, paidPaisa: paid > 300_000n ? paid - 300_000n : 0n, sortOrder: 1 },
                { lineType: InvoiceLineType.SERVICE_CHARGE, description: 'Service', amountPaisa: 300_000n, paidPaisa: paid >= 300_000n ? 300_000n : paid, sortOrder: 2 },
              ],
            },
          },
        });
        if (paid > 0n) {
          await prisma.paymentLedger.upsert({
            where: { referenceKey: `PERF:${invId}` },
            update: {},
            create: {
              invoiceId: invId,
              tenancyId,
              homeownerId: owner.id,
              method: PaymentMethod.BKASH,
              provider: 'bkash',
              providerTxnId: `PERF-TXN-${invId}`,
              referenceKey: `PERF:${invId}`,
              amountPaisa: paid,
              paidDate: new Date(`2026-${String(m).padStart(2, '0')}-08T00:00:00Z`),
            },
          });
        }
      }
    }

    // Seed future & 100 due worker jobs
    if (start === 0) {
      const jobOps = [];
      for (let j = 0; j < 100; j++) {
        jobOps.push(
          prisma.workerJob.upsert({
            where: { occurrenceKey: `PERF_DUE_${j}` },
            update: {},
            create: {
              jobType: 'NOTIFY_PAYMENT_CONFIRMED',
              occurrenceKey: `PERF_DUE_${j}`,
              payloadJson: { synthetic: true, j },
              status: WorkerJobStatus.PENDING,
              nextRunAt: new Date(Date.now() - 60_000),
            },
          }),
        );
      }
      for (let j = 0; j < 1000; j++) {
        jobOps.push(
          prisma.workerJob.upsert({
            where: { occurrenceKey: `PERF_FUTURE_${j}` },
            update: {},
            create: {
              jobType: 'NOTIFY_PAYMENT_CONFIRMED',
              occurrenceKey: `PERF_FUTURE_${j}`,
              payloadJson: { synthetic: true, j },
              status: WorkerJobStatus.PENDING,
              nextRunAt: new Date(Date.now() + 3600_000 * 24),
            },
          }),
        );
      }
      await prisma.$transaction(jobOps);
    }

    console.log(`[Perf Seed] Seeded tenancies ${start + 1}..${end}`);
  }
  console.log('[Perf Seed] Complete.');
}

main()
  .catch((e) => {
    console.error('[Perf Seed] Failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
