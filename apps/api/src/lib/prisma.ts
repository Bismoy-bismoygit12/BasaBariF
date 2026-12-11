import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export function getDatabaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL?.trim();
  return url && url.length > 0 ? url : undefined;
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export interface DbHealthResult {
  dbStatus: 'connected' | 'unconfigured' | 'unreachable';
  message?: string;
}

export async function checkDbHealth(): Promise<DbHealthResult> {
  const url = getDatabaseUrl();
  if (!url) {
    return {
      dbStatus: 'unconfigured',
      message: 'DATABASE_URL is not configured. Set it to a PostgreSQL connection string, e.g. postgresql://user:pass@localhost:5432/bashabari.',
    };
  }
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
    return { dbStatus: 'connected' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to connect to PostgreSQL';
    return {
      dbStatus: 'unreachable',
      message: msg,
    };
  }
}

export function isPrismaConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; name?: string; message?: string };
  if (e.name === 'PrismaClientInitializationError') return true;
  if (e.code === 'P1001' || e.code === 'P1002' || e.code === 'P1003' || e.code === 'P1017') return true;
  if (typeof e.message === 'string' && (e.message.includes('ECONNREFUSED') || e.message.includes("Can't reach database server") || e.message.includes('Environment variable not found: DATABASE_URL'))) {
    return true;
  }
  return false;
}
