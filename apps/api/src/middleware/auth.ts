import type { NextFunction, Request, Response } from 'express';
import { AccountStatus, UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { extractSessionToken, verifyCsrfForCookieMutation } from '../lib/cookies.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: {
    id: string;
    fullName: string;
    email: string | null;
    phoneNormalized: string | null;
    role: UserRole;
    status: AccountStatus;
    language: 'EN' | 'BN';
    contactVerified: boolean;
    sessionId: string;
  };
}

export function csrfProtectionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!verifyCsrfForCookieMutation(req)) {
    res.status(403).json({
      error: 'CSRF_FAILED',
      message: 'Cross-site request rejected. Include a valid Origin or X-Requested-With header.',
    });
    return;
  }
  next();
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token } = extractSessionToken(req);
    if (!token) {
      res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Authentication required.' });
      return;
    }

    const digest = sha256Hex(token);
    const session = await prisma.session.findUnique({
      where: { tokenDigest: digest },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phoneNormalized: true,
            role: true,
            status: true,
            language: true,
            contactVerified: true,
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Session is invalid or expired. Please sign in again.' });
      return;
    }

    if (session.user.status === 'SUSPENDED') {
      res.status(403).json({
        error: 'ACCOUNT_SUSPENDED',
        message: 'Your account has been suspended by an administrator. Contact support for assistance.',
      });
      return;
    }

    req.authUser = {
      ...session.user,
      sessionId: session.id,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'FORBIDDEN_ROLE',
        message: `This endpoint requires ${roles.join(' or ')} permissions.`,
      });
      return;
    }
    next();
  };
}
