import { Router } from 'express';
import {
  acceptInviteVerifySchema,
  adminBootstrapSchema,
  adminLoginSchema,
  homeownerRegisterSchema,
  loginSchema,
  recoveryRequestSchema,
  recoveryResetSchema,
} from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { clearSessionCookie, setSessionCookie } from '../lib/cookies.ts';
import {
  acceptInvitationWithOtp,
  inspectInvitation,
} from '../services/propertyService.ts';
import {
  bootstrapFirstAdmin,
  getAdminBootstrapStatus,
  loginAdmin,
  loginWithRoleCheck,
  registerHomeowner,
  requestPasswordRecovery,
  resetPasswordWithToken,
} from '../services/authService.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  confirmEmailVerificationCode,
  isEmailVerificationRequired,
  sendEmailVerificationCode,
} from '../services/emailGatewayService.ts';
import { z } from 'zod';
import { acceptEmailInvitation, emailInviteAcceptSchema, inspectEmailInvitation } from '../services/emailInviteService.ts';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';

export const authRouter = Router();

const authRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'auth' });
const verifyRateLimiter = createRateLimiter({ windowMs: 60_000, max: 15, keyPrefix: 'verify' });
// Caps guesses of a 6-digit invite OTP per invitation, no matter how many IPs an attacker uses.
const inviteOtpTokenLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 10,
  keyPrefix: 'invite-otp',
  keyBy: (req) => `token:${String(req.params.token || '')}`,
});

const emailCodeLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, keyPrefix: 'email-code' });

/** Adds `emailVerificationRequired` so the app can send unverified homeowners to the verify screen. */
async function withVerificationFlag<T extends { id: string; role: string; email?: string | null }>(user: T) {
  const full = await prisma.user.findUnique({ where: { id: user.id }, select: { contactVerified: true, email: true, role: true } });
  return { ...user, emailVerificationRequired: full ? await isEmailVerificationRequired(full) : false };
}

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.authUser) {
      res.json({ user: null });
      return;
    }
    const { contactVerified, ...user } = req.authUser;
    res.json({ user: { ...user, emailVerificationRequired: await isEmailVerificationRequired({ ...user, contactVerified }) } });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email/send', requireAuth, emailCodeLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(await sendEmailVerificationCode(req.authUser!.id));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email/confirm', requireAuth, emailCodeLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { code } = z.object({ code: z.string().trim().min(4).max(12) }).parse(req.body);
    res.json(await confirmEmailVerificationCode(req.authUser!.id, code));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await loginWithRoleCheck({
      ...parsed,
      clientType,
      userAgent: req.headers['user-agent'],
    });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    res.json({
      user: await withVerificationFlag(result.user),
      token: clientType === 'MOBILE' ? result.session.token : undefined,
      expiresAt: result.session.expiresAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register/homeowner', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = homeownerRegisterSchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await registerHomeowner({
      ...parsed,
      clientType,
      userAgent: req.headers['user-agent'],
    });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    const user = await withVerificationFlag(result.user);
    let verificationEmailSent = false;
    let verificationEmailError: string | undefined;
    if (user.emailVerificationRequired) {
      try {
        await sendEmailVerificationCode(user.id);
        verificationEmailSent = true;
      } catch (e) {
        verificationEmailError = e instanceof Error ? e.message : 'Could not send the verification email.';
      }
    }
    res.status(201).json({
      user,
      verificationEmailSent,
      verificationEmailError,
      token: clientType === 'MOBILE' ? result.session.token : undefined,
      expiresAt: result.session.expiresAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.authUser?.sessionId) {
      await prisma.session.update({
        where: { id: req.authUser.sessionId },
        data: { revokedAt: new Date() },
      });
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/recovery/request', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = recoveryRequestSchema.parse(req.body);
    const result = await requestPasswordRecovery(parsed.identifier);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/recovery/reset', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = recoveryResetSchema.parse(req.body);
    const result = await resetPasswordWithToken(parsed.token, parsed.newPassword);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Caps password guesses through an email invite link (existing-account sign-in), per link.
const joinTokenLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 10,
  keyPrefix: 'join-token',
  keyBy: (req) => `token:${String(req.params.token || '')}`,
});

authRouter.get('/join/:token', verifyRateLimiter, async (req, res, next) => {
  try {
    res.json({ invitation: await inspectEmailInvitation(req.params.token) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/join/:token/accept', verifyRateLimiter, joinTokenLimiter, async (req, res, next) => {
  try {
    const body = emailInviteAcceptSchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await acceptEmailInvitation({ rawToken: req.params.token, body, clientType, userAgent: req.headers['user-agent'] });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    res.status(201).json({
      user: { ...result.user, emailVerificationRequired: false },
      token: clientType === 'MOBILE' ? result.session.token : undefined,
      expiresAt: result.session.expiresAt.toISOString(),
      tenancyId: result.tenancyId,
      joinedExistingTenancy: result.joinedExistingTenancy,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/invite/:token', verifyRateLimiter, async (req, res, next) => {
  try {
    const data = await inspectInvitation(req.params.token);
    res.json({ invitation: data });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/invite/:token/accept', verifyRateLimiter, inviteOtpTokenLimiter, async (req, res, next) => {
  try {
    const parsed = acceptInviteVerifySchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await acceptInvitationWithOtp({
      rawToken: req.params.token,
      ...parsed,
      clientType,
      userAgent: req.headers['user-agent'],
    });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    res.status(201).json({
      user: result.user,
      tenancyId: result.tenancyId,
      homeId: result.homeId,
      token: clientType === 'MOBILE' ? result.session.token : undefined,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/admin/bootstrap-status', async (_req, res, next) => {
  try {
    const status = await getAdminBootstrapStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/admin/bootstrap', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = adminBootstrapSchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await bootstrapFirstAdmin({
      ...parsed,
      clientType,
      userAgent: req.headers['user-agent'],
    });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    res.status(201).json({ user: result.user, token: clientType === 'MOBILE' ? result.session.token : undefined });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/admin/login', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = adminLoginSchema.parse(req.body);
    const clientType = req.headers['x-client-platform'] === 'mobile' ? 'MOBILE' : 'WEB';
    const result = await loginAdmin({
      ...parsed,
      clientType,
      userAgent: req.headers['user-agent'],
    });
    if (clientType === 'WEB') {
      setSessionCookie(req, res, result.session.token, result.session.expiresAt);
    }
    res.json({ user: result.user, token: clientType === 'MOBILE' ? result.session.token : undefined });
  } catch (err) {
    next(err);
  }
});
