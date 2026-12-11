import 'dotenv/config';
import crypto from 'node:crypto';
import { getDhakaBillingPeriod } from '@bashabari/shared';
import { checkDbHealth } from './lib/prisma.ts';
import { enqueueWorkerJob, runDueWorkerBatch } from './services/workerService.ts';

const WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS || 5000);

async function tick() {
  const health = await checkDbHealth();
  if (health.dbStatus !== 'connected') {
    console.warn(`[BashaBari Worker] Waiting for PostgreSQL (${health.dbStatus}): ${health.message || ''}`);
    return;
  }

  const period = getDhakaBillingPeriod();
  await enqueueWorkerJob({
    jobType: 'GENERATE_MONTHLY_INVOICES',
    occurrenceKey: `MONTHLY_INVOICE:${period}`,
    payload: { billingPeriod: period },
  });

  const res = await runDueWorkerBatch(WORKER_ID, 25);
  if (res.claimed > 0) {
    console.log(`[BashaBari Worker] processed batch:`, res);
  }
}

/** Runs the job loop inside the current process (used by server.ts when RUN_WORKER_IN_PROCESS=true). */
export function startWorkerLoop() {
  const run = () => tick().catch((err) => console.error('[BashaBari Worker Error]', err));
  void run();
  return setInterval(run, POLL_MS);
}

async function main() {
  const once = process.argv.includes('--once');
  await tick();
  if (once) {
    process.exit(0);
  }
  setInterval(() => {
    tick().catch((err) => console.error('[BashaBari Worker Error]', err));
  }, POLL_MS);
}

// Only start on its own when run directly (`npm run worker`), not when imported by server.ts.
if (/worker\.ts$/.test(process.argv[1] || '')) {
  main().catch((err) => {
    console.error('[BashaBari Worker Fatal]', err);
    process.exit(1);
  });
}
