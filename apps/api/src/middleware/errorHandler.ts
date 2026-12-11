import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { isPrismaConnectionError } from '../lib/prisma.ts';
import { isDevModeEnabled } from '../lib/devMode.ts';

export class DomainError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof DomainError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      details: err.details,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: err.issues[0]?.message || 'Invalid request input.',
      details: err.issues,
    });
    return;
  }

  if (isPrismaConnectionError(err)) {
    res.status(503).json({
      error: 'DATABASE_UNAVAILABLE',
      setupRequired: true,
      message: 'PostgreSQL database is not reachable. Configure DATABASE_URL and run Prisma migrations to continue.',
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Unexpected server error';
  console.error('[API Error]', err);
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: isDevModeEnabled() ? message : 'Internal server error',
  });
}
