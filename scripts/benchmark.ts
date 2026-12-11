import 'dotenv/config';
import { performance } from 'node:perf_hooks';
import { checkDbHealth, prisma } from '../apps/api/src/lib/prisma.ts';
import { getHomeownerDashboard, listInvoicesCursor } from '../apps/api/src/services/billingService.ts';
import { searchAdminUsers } from '../apps/api/src/services/adminCmsService.ts';
import { runDueWorkerBatch } from '../apps/api/src/services/workerService.ts';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function measureConcurrent(label: string, concurrency: number, iterations: number, fn: () => Promise<unknown>) {
  // Warm-up
  await fn();
  const durations: number[] = [];
  for (let round = 0; round < iterations; round++) {
    const batch = Array.from({ length: concurrency }, async () => {
      const t0 = performance.now();
      await fn();
      durations.push(performance.now() - t0);
    });
    await Promise.all(batch);
  }
  durations.sort((a, b) => a - b);
  console.log(
    `${label}: samples=${durations.length}, p50=${percentile(durations, 50)}ms, p95=${percentile(durations, 95)}ms`,
  );
}

async function main() {
  const health = await checkDbHealth();
  if (health.dbStatus !== 'connected') {
    console.log(
      JSON.stringify(
        {
          measured: false,
          reason: `PostgreSQL unavailable (${health.dbStatus}): ${health.message || ''}`,
          commands: [
            'npx prisma migrate deploy',
            'npm run db:perf-seed -- --tenancies=1000',
            'npm run perf:benchmark',
          ],
        },
        null,
        2,
      ),
    );
    return;
  }

  const versionRows = await prisma.$queryRawUnsafe<Array<{ version: string }>>('SELECT version() AS version');
  console.log('PostgreSQL Version:', versionRows[0]?.version);

  const owner = await prisma.user.findFirst({ where: { role: 'HOMEOWNER' }, select: { id: true } });
  const tenant = await prisma.user.findFirst({ where: { role: 'TENANT' }, select: { id: true } });
  if (!owner || !tenant) {
    console.log('No seeded homeowner/tenant found. Run npm run db:seed or npm run db:perf-seed first.');
    return;
  }

  // Representative EXPLAIN plans
  const explainInvoiceCursor = await prisma.$queryRawUnsafe(
    `EXPLAIN SELECT id, "issuedAt" FROM "invoices" WHERE "tenancyId" = $1 ORDER BY "issuedAt" DESC, id DESC LIMIT 26`,
    'perf-tenancy-0',
  );
  const explainAdminSearch = await prisma.$queryRawUnsafe(
    `EXPLAIN SELECT id, "fullName" FROM "users" WHERE role = 'TENANT' AND "fullName" ILIKE 'Synthetic%' ORDER BY "createdAt" DESC, id DESC LIMIT 26`,
  );
  const explainWorkerClaim = await prisma.$queryRawUnsafe(
    `EXPLAIN SELECT id FROM "worker_jobs" WHERE status = 'PENDING' AND "nextRunAt" <= NOW() ORDER BY "nextRunAt" ASC, id ASC LIMIT 25`,
  );

  console.log('EXPLAIN invoice cursor:', explainInvoiceCursor);
  console.log('EXPLAIN admin search:', explainAdminSearch);
  console.log('EXPLAIN worker due claim:', explainWorkerClaim);

  await measureConcurrent('Homeowner Dashboard (20 concurrent)', 20, 3, () =>
    getHomeownerDashboard({ homeownerId: owner.id }),
  );
  await measureConcurrent('Tenant Invoice Cursor Page 1 (20 concurrent)', 20, 3, () =>
    listInvoicesCursor({ role: 'TENANT', userId: tenant.id, limit: 25 }),
  );
  await measureConcurrent('Admin User Search (20 concurrent)', 20, 3, () =>
    searchAdminUsers({ q: 'Synthetic', role: 'TENANT', limit: 25 }),
  );

  const t0 = performance.now();
  const workerRes = await runDueWorkerBatch('benchmark-worker', 100);
  console.log(`Worker due-job batch (${workerRes.claimed} jobs): ${(performance.now() - t0).toFixed(2)}ms`);
}

main()
  .catch((err) => {
    console.error('[Benchmark Error]', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
