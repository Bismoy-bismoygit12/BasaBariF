import { AccountStatus, UserRole } from '@prisma/client';
import { normalizeBangladeshPhone } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../lib/crypto.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isDevModeEnabled } from '../lib/devMode.ts';
import { sendPasswordRecoveryMessage } from './notificationService.ts';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function createUserSession(userId: string, clientType: 'WEB' | 'MOBILE', userAgent?: string) {
  const token = generateOpaqueToken(32);
  const digest = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId,
      tokenDigest: digest,
      clientType,
      userAgent: userAgent?.slice(0, 250) || null,
      expiresAt,
    },
  });

  return { token, expiresAt };
}

export async function loginWithRoleCheck(params: {
  identifier: string;
  password: string;
  selectedRole: 'HOMEOWNER' | 'TENANT';
  clientType: 'WEB' | 'MOBILE';
  userAgent?: string;
}) {
  const raw = params.identifier.trim();
  const isEmail = raw.includes('@');
  const normalizedPhone = !isEmail ? normalizeBangladeshPhone(raw) : null;

  const user = await prisma.user.findFirst({
    where: isEmail ? { email: raw.toLowerCase() } : { phoneNormalized: normalizedPhone },
  });

  if (!user) {
    throw new DomainError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password.');
  }

  const valid = await verifyPassword(params.password, user.passwordHash);
  if (!valid) {
    throw new DomainError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password.');
  }

  if (user.status === AccountStatus.SUSPENDED) {
    throw new DomainError(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended. Please contact platform support.');
  }

  if (user.role === UserRole.ADMIN) {
    throw new DomainError(
      403,
      'ADMIN_LOGIN_SEPARATE',
      'Administrator accounts must sign in through the restricted admin portal.',
    );
  }

  if (user.role !== params.selectedRole) {
    const actualLabel = user.role === UserRole.HOMEOWNER ? 'Homeowner' : 'Tenant';
    throw new DomainError(403, 'ROLE_MISMATCH', `This account is registered as a ${actualLabel}. Switch to "Log in as ${actualLabel}" to continue.`, {
      actualRole: user.role,
      selectedRole: params.selectedRole,
    });
  }

  const session = await createUserSession(user.id, params.clientType, params.userAgent);
  return {
    session,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phoneNormalized,
      role: user.role,
      status: user.status,
      language: user.language,
    },
  };
}

export async function registerHomeowner(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  language: 'EN' | 'BN';
  clientType: 'WEB' | 'MOBILE';
  userAgent?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const phoneNormalized = normalizeBangladeshPhone(params.phone);

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { phoneNormalized }],
    },
  });

  if (existing) {
    throw new DomainError(409, 'ACCOUNT_EXISTS', 'An account with this email or phone number already exists.');
  }

  const passwordHash = await hashPassword(params.password);
  const user = await prisma.user.create({
    data: {
      fullName: params.fullName.trim(),
      email,
      phoneNormalized,
      passwordHash,
      role: UserRole.HOMEOWNER,
      status: AccountStatus.ACTIVE,
      language: params.language,
      contactVerified: false,
    },
  });

  const session = await createUserSession(user.id, params.clientType, params.userAgent);
  return {
    session,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phoneNormalized,
      role: user.role,
      status: user.status,
      language: user.language,
    },
  };
}

export async function getAdminBootstrapStatus() {
  const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
  const adminCount = await prisma.user.count({
    where: { role: UserRole.ADMIN },
  });
  return {
    hasEnvPasscode: Boolean(envPasscode),
    hasClaimedAdmin: adminCount > 0,
    needsFirstRunBootstrap: !envPasscode && adminCount === 0,
  };
}

export async function bootstrapFirstAdmin(params: {
  fullName: string;
  email: string;
  password: string;
  clientType?: 'WEB' | 'MOBILE';
  userAgent?: string;
}) {
  const status = await getAdminBootstrapStatus();
  if (!status.needsFirstRunBootstrap) {
    throw new DomainError(409, 'ADMIN_ALREADY_PROVISIONED', 'An administrator account or bootstrap passcode is already configured.');
  }

  const email = params.email.trim().toLowerCase();
  const passwordHash = await hashPassword(params.password);

  const admin = await prisma.$transaction(async (tx) => {
    const count = await tx.user.count({ where: { role: UserRole.ADMIN } });
    if (count > 0) {
      throw new DomainError(409, 'ADMIN_ALREADY_PROVISIONED', 'Admin already claimed.');
    }
    return tx.user.create({
      data: {
        fullName: params.fullName.trim(),
        email,
        passwordHash,
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
        language: 'EN',
        contactVerified: true,
      },
    });
  });

  const session = await createUserSession(admin.id, params.clientType ?? 'WEB', params.userAgent);
  return {
    session,
    user: {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      phone: admin.phoneNormalized,
      role: admin.role,
      status: admin.status,
      language: admin.language,
    },
  };
}

export async function loginAdmin(params: { email: string; password: string; clientType?: 'WEB' | 'MOBILE'; userAgent?: string }) {
  const email = params.email.trim().toLowerCase();
  const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

  let user = await prisma.user.findUnique({ where: { email } });

  if (envPasscode && params.password === envPasscode) {
    if (!user) {
      const passwordHash = await hashPassword(envPasscode);
      user = await prisma.user.create({
        data: {
          fullName: 'Platform Administrator',
          email,
          passwordHash,
          role: UserRole.ADMIN,
          status: AccountStatus.ACTIVE,
          language: 'EN',
          contactVerified: true,
        },
      });
    } else if (user.role !== UserRole.ADMIN) {
      throw new DomainError(403, 'FORBIDDEN', 'Account is not an administrator.');
    }
  } else {
    if (!user || user.role !== UserRole.ADMIN) {
      throw new DomainError(401, 'INVALID_ADMIN_CREDENTIALS', 'Invalid administrator credentials.');
    }
    const ok = await verifyPassword(params.password, user.passwordHash);
    if (!ok) {
      throw new DomainError(401, 'INVALID_ADMIN_CREDENTIALS', 'Invalid administrator credentials.');
    }
  }

  if (user.status === AccountStatus.SUSPENDED) {
    throw new DomainError(403, 'ACCOUNT_SUSPENDED', 'Administrator account is suspended.');
  }

  const session = await createUserSession(user.id, params.clientType ?? 'WEB', params.userAgent);
  return {
    session,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phoneNormalized,
      role: user.role,
      status: user.status,
      language: user.language,
    },
  };
}

export async function requestPasswordRecovery(identifier: string) {
  const raw = identifier.trim();
  const isEmail = raw.includes('@');
  const user = await prisma.user.findFirst({
    where: isEmail ? { email: raw.toLowerCase() } : { phoneNormalized: normalizeBangladeshPhone(raw) },
  });

  if (!user) {
    return { sent: true };
  }

  const token = generateOpaqueToken(24);
  const digest = sha256Hex(token);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenDigest: digest,
      expiresAt,
    },
  });

  await sendPasswordRecoveryMessage({
    user: { fullName: user.fullName, email: user.email, phoneNormalized: user.phoneNormalized, language: user.language },
    rawToken: token,
    preferEmail: isEmail,
  });

  // The token is only echoed back in explicit local dev mode, and never for administrator accounts.
  return {
    sent: true,
    devResetToken: isDevModeEnabled() && user.role !== UserRole.ADMIN ? token : undefined,
  };
}

export async function resetPasswordWithToken(token: string, newPassword: string) {
  const digest = sha256Hex(token);
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenDigest: digest } });
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    throw new DomainError(400, 'INVALID_RESET_TOKEN', 'Recovery link is invalid or expired.');
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  return { reset: true };
}
