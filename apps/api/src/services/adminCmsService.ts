import {
  AccountStatus,
  AutoPayStatus,
  CmsSectionType,
  CmsStatus,
  LanguageCode,
  Prisma,
  ReminderChannel,
  TenancyStatus,
  UserRole,
} from '@prisma/client';
import { maskEmail, maskPhone, normalizeBangladeshPhone } from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import { DEFAULT_PLATFORM_POLICY } from '../lib/policy.ts';
import { validateTemplatePlaceholders } from '../lib/providers/messagingProviders.ts';
import { DomainError } from '../middleware/errorHandler.ts';
import { isTenancyMember, tenancyMemberWhere } from '../lib/tenancyAccess.ts';

function sanitizeRichText(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
      .replace(/javascript:/gi, '');
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeRichText);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeRichText(v);
    }
    return out;
  }
  return value;
}

export async function getAdminDashboardSummary() {
  const [
    homeownerCount,
    tenantCount,
    activeUsersCount,
    suspendedUsersCount,
    activeTenanciesCount,
    failedPaymentsCount,
    failedRemindersCount,
    failedJobsCount,
  ] = await Promise.all([
    prisma.user.count({ where: { role: UserRole.HOMEOWNER } }),
    prisma.user.count({ where: { role: UserRole.TENANT } }),
    prisma.user.count({ where: { status: AccountStatus.ACTIVE, role: { not: UserRole.ADMIN } } }),
    prisma.user.count({ where: { status: AccountStatus.SUSPENDED } }),
    prisma.tenancy.count({ where: { status: TenancyStatus.ACTIVE } }),
    prisma.paymentAttempt.count({ where: { status: { in: ['FAILED', 'UNKNOWN_RECONCILE'] } } }),
    prisma.reminderLog.count({ where: { status: { in: ['FAILED', 'AMBIGUOUS_RECONCILE'] } } }),
    prisma.workerJob.count({ where: { status: { in: ['FAILED', 'AMBIGUOUS_RECONCILE'] } } }),
  ]);

  return {
    homeownerCount,
    tenantCount,
    activeUsersCount,
    suspendedUsersCount,
    activeTenanciesCount,
    failedPaymentsCount,
    failedRemindersCount,
    failedJobsCount,
  };
}

export async function searchAdminUsers(params: {
  q?: string;
  role?: 'ALL' | 'HOMEOWNER' | 'TENANT';
  status?: 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  sortBy?: 'createdAt' | 'fullName';
  sortDir?: 'asc' | 'desc';
  cursor?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const where: Prisma.UserWhereInput = {
    role: params.role && params.role !== 'ALL' ? (params.role as UserRole) : { in: [UserRole.HOMEOWNER, UserRole.TENANT] },
  };
  if (params.status && params.status !== 'ALL') {
    where.status = params.status as AccountStatus;
  }

  const q = params.q?.trim();
  if (q) {
    if (q.includes('@')) {
      where.email = q.toLowerCase();
    } else if (/^[\d+]+$/.test(q)) {
      where.phoneNormalized = normalizeBangladeshPhone(q);
    } else if (q.toUpperCase().startsWith('BD-')) {
      where.OR = [
        { homeownerTenancies: { some: { unit: { homeId: q.toUpperCase() } } } },
        { tenantTenancies: { some: { unit: { homeId: q.toUpperCase() } } } },
      ];
    } else {
      where.fullName = { startsWith: q, mode: 'insensitive' };
    }
  }

  const sortBy = params.sortBy === 'fullName' ? 'fullName' : 'createdAt';
  const sortDir = params.sortDir === 'asc' ? 'asc' : 'desc';

  const rows = await prisma.user.findMany({
    where,
    orderBy: [{ [sortBy]: sortDir }, { id: sortDir }],
    take: limit + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNormalized: true,
      role: true,
      status: true,
      language: true,
      suspendedAt: true,
      suspendedReason: true,
      createdAt: true,
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: page.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      emailMasked: maskEmail(u.email),
      phoneMasked: maskPhone(u.phoneNormalized),
      role: u.role,
      status: u.status,
      language: u.language,
      suspendedAt: u.suspendedAt ? u.suspendedAt.toISOString() : null,
      suspendedReason: u.suspendedReason,
      createdAt: u.createdAt.toISOString(),
    })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
    hasMore,
  };
}

export async function getAdminUserDetails(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNormalized: true,
      role: true,
      status: true,
      language: true,
      contactVerified: true,
      suspendedAt: true,
      suspendedReason: true,
      createdAt: true,
      properties: {
        include: {
          units: {
            include: {
              tenancies: {
                select: { id: true, status: true, moveInDate: true, moveOutDate: true },
              },
            },
          },
        },
      },
      tenantTenancies: {
        include: {
          unit: { include: { property: true } },
          homeowner: { select: { id: true, fullName: true } },
        },
        orderBy: { moveInDate: 'desc' },
      },
    },
  });

  if (!user || user.role === UserRole.ADMIN) {
    throw new DomainError(404, 'USER_NOT_FOUND', 'User not found.');
  }

  return {
    id: user.id,
    fullName: user.fullName,
    emailMasked: maskEmail(user.email),
    phoneMasked: maskPhone(user.phoneNormalized),
    role: user.role,
    status: user.status,
    language: user.language,
    contactVerified: user.contactVerified,
    suspendedAt: user.suspendedAt ? user.suspendedAt.toISOString() : null,
    suspendedReason: user.suspendedReason,
    createdAt: user.createdAt.toISOString(),
    properties: user.properties.map((p) => ({
      id: p.id,
      name: p.name,
      area: p.area,
      units: p.units.map((u) => ({
        id: u.id,
        homeId: u.homeId,
        unitCode: u.unitCode,
        tenanciesCount: u.tenancies.length,
      })),
    })),
    tenancies: user.tenantTenancies.map((t) => ({
      id: t.id,
      homeId: t.unit.homeId,
      propertyName: t.unit.property.name,
      unitCode: t.unit.unitCode,
      homeownerName: t.homeowner.fullName,
      status: t.status,
      moveInDate: t.moveInDate.toISOString().slice(0, 10),
      moveOutDate: t.moveOutDate ? t.moveOutDate.toISOString().slice(0, 10) : null,
    })),
  };
}

export async function suspendOrReactivateUser(params: {
  actorId: string;
  targetUserId: string;
  action: 'SUSPEND' | 'REACTIVATE';
  reason: string;
}) {
  const user = await prisma.user.findUnique({ where: { id: params.targetUserId } });
  if (!user || user.role === UserRole.ADMIN) {
    throw new DomainError(404, 'USER_NOT_FOUND', 'Target user not found.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (params.action === 'SUSPEND') {
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: AccountStatus.SUSPENDED,
          suspendedAt: now,
          suspendedReason: params.reason.trim(),
          suspendedById: params.actorId,
        },
      });
      // Immediately revoke active sessions while preserving tenancy and financial history
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (DEFAULT_PLATFORM_POLICY.suspensionPolicy.pauseAutomatedAutoPayDebits) {
        await tx.autoPayMandate.updateMany({
          where: { tenancy: { OR: [{ tenantId: user.id }, tenancyMemberWhere(user.id), { homeownerId: user.id }] }, status: AutoPayStatus.ACTIVE },
          data: { status: AutoPayStatus.REQUIRES_REAUTHORIZATION, requiresReauthReason: 'Paused due to account suspension' },
        });
      }
    } else {
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: AccountStatus.ACTIVE,
          suspendedAt: null,
          suspendedReason: null,
          suspendedById: null,
        },
      });
    }

    await tx.adminAuditLog.create({
      data: {
        actorId: params.actorId,
        action: params.action === 'SUSPEND' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
        targetType: 'USER',
        targetId: user.id,
        reason: params.reason.trim(),
        metadataJson: { role: user.role },
      },
    });
  });

  return { userId: user.id, status: params.action === 'SUSPEND' ? AccountStatus.SUSPENDED : AccountStatus.ACTIVE };
}

export async function getPublicCmsPayload(language: LanguageCode) {
  const rows = await prisma.cmsContent.findMany({
    where: {
      language,
      status: CmsStatus.PUBLISHED,
      visible: true,
    },
    orderBy: [{ sectionType: 'asc' }, { displayOrder: 'asc' }],
  });

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    sectionType: r.sectionType,
    language: r.language,
    title: r.publishedTitle || r.draftTitle,
    body: r.publishedBody || r.draftBody,
    imageUrl: r.publishedImage,
    imageAlt: r.publishedAlt,
    seoTitle: r.publishedSeoTitle,
    seoDescription: r.publishedSeoDesc,
    displayOrder: r.displayOrder,
  }));
}

export async function getPublicCmsPageBySlug(slug: string, language: LanguageCode, preview: boolean, isAdmin: boolean) {
  const row = await prisma.cmsContent.findUnique({
    where: { slug_language: { slug, language } },
  });
  if (!row) return null;

  if (preview) {
    if (!isAdmin) {
      throw new DomainError(403, 'FORBIDDEN_PREVIEW', 'CMS previews are restricted to authorized administrators.');
    }
    return {
      slug: row.slug,
      language: row.language,
      status: row.status,
      isPreview: true,
      title: row.draftTitle,
      body: row.draftBody,
      imageUrl: row.draftImage,
      imageAlt: row.draftAlt,
      seoTitle: row.draftSeoTitle,
      seoDescription: row.draftSeoDesc,
    };
  }

  if (row.status !== CmsStatus.PUBLISHED || !row.visible) {
    return null;
  }

  return {
    slug: row.slug,
    language: row.language,
    status: row.status,
    isPreview: false,
    title: row.publishedTitle || row.draftTitle,
    body: row.publishedBody || row.draftBody,
    imageUrl: row.publishedImage,
    imageAlt: row.publishedAlt,
    seoTitle: row.publishedSeoTitle,
    seoDescription: row.publishedSeoDesc,
  };
}

export async function saveCmsDraft(
  actorId: string,
  input: {
    slug: string;
    sectionType: CmsSectionType;
    language: LanguageCode;
    title: string;
    bodyJson: Record<string, unknown>;
    imageUrl?: string;
    imageAlt?: string;
    seoTitle?: string;
    seoDescription?: string;
    displayOrder: number;
    visible: boolean;
  },
) {
  const sanitizedBody = sanitizeRichText(input.bodyJson) as Prisma.InputJsonValue;
  const existing = await prisma.cmsContent.findUnique({
    where: { slug_language: { slug: input.slug, language: input.language } },
  });

  if (!existing) {
    const created = await prisma.cmsContent.create({
      data: {
        slug: input.slug,
        sectionType: input.sectionType,
        language: input.language,
        status: CmsStatus.DRAFT,
        displayOrder: input.displayOrder,
        visible: input.visible,
        draftTitle: input.title,
        draftBody: sanitizedBody,
        draftImage: input.imageUrl || null,
        draftAlt: input.imageAlt || null,
        draftSeoTitle: input.seoTitle || null,
        draftSeoDesc: input.seoDescription || null,
        revisions: {
          create: {
            version: 1,
            action: 'CREATE_DRAFT',
            title: input.title,
            bodyJson: sanitizedBody,
            editorId: actorId,
          },
        },
      },
    });
    return created;
  }

  const revCount = await prisma.cmsRevision.count({ where: { contentId: existing.id } });
  // Preserves published* fields untouched while updating draft* fields!
  return prisma.cmsContent.update({
    where: { id: existing.id },
    data: {
      sectionType: input.sectionType,
      displayOrder: input.displayOrder,
      visible: input.visible,
      draftTitle: input.title,
      draftBody: sanitizedBody,
      draftImage: input.imageUrl || null,
      draftAlt: input.imageAlt || null,
      draftSeoTitle: input.seoTitle || null,
      draftSeoDesc: input.seoDescription || null,
      revisions: {
        create: {
          version: revCount + 1,
          action: 'SAVE_DRAFT',
          title: input.title,
          bodyJson: sanitizedBody,
          editorId: actorId,
        },
      },
    },
  });
}

export async function publishOrUnpublishCms(actorId: string, contentId: string, action: 'PUBLISH' | 'UNPUBLISH') {
  const existing = await prisma.cmsContent.findUnique({ where: { id: contentId } });
  if (!existing) {
    throw new DomainError(404, 'CMS_NOT_FOUND', 'CMS content entry not found.');
  }
  const revCount = await prisma.cmsRevision.count({ where: { contentId: existing.id } });

  const updated = await prisma.$transaction(async (tx) => {
    const row =
      action === 'PUBLISH'
        ? await tx.cmsContent.update({
            where: { id: existing.id },
            data: {
              status: CmsStatus.PUBLISHED,
              publishedVersion: (existing.publishedVersion ?? 0) + 1,
              publishedTitle: existing.draftTitle,
              publishedBody: existing.draftBody as Prisma.InputJsonValue,
              publishedImage: existing.draftImage,
              publishedAlt: existing.draftAlt,
              publishedSeoTitle: existing.draftSeoTitle,
              publishedSeoDesc: existing.draftSeoDesc,
              publishedAt: new Date(),
            },
          })
        : await tx.cmsContent.update({
            where: { id: existing.id },
            data: { status: CmsStatus.UNPUBLISHED },
          });

    await tx.cmsRevision.create({
      data: {
        contentId: existing.id,
        version: revCount + 1,
        action,
        title: existing.draftTitle,
        bodyJson: existing.draftBody as Prisma.InputJsonValue,
        editorId: actorId,
      },
    });

    await tx.adminAuditLog.create({
      data: {
        actorId,
        action: action === 'PUBLISH' ? 'CMS_PUBLISHED' : 'CMS_UNPUBLISHED',
        targetType: 'CMS_CONTENT',
        targetId: existing.id,
        metadataJson: { slug: existing.slug, language: existing.language },
      },
    });

    return row;
  });

  return updated;
}

export async function upsertNotificationTemplate(
  actorId: string,
  input: {
    templateKey: string;
    channel: ReminderChannel;
    language: LanguageCode;
    subject?: string;
    body: string;
  },
) {
  const check = validateTemplatePlaceholders(input.body);
  if (!check.valid) {
    throw new DomainError(
      400,
      'INVALID_TEMPLATE_PLACEHOLDERS',
      `Unsupported placeholders: ${check.invalidTokens.join(', ')}`,
    );
  }

  const tpl = await prisma.notificationTemplate.upsert({
    where: {
      templateKey_channel_language: {
        templateKey: input.templateKey,
        channel: input.channel,
        language: input.language,
      },
    },
    create: {
      templateKey: input.templateKey,
      channel: input.channel,
      language: input.language,
      subject: input.subject || null,
      body: input.body,
      updatedById: actorId,
    },
    update: {
      subject: input.subject || null,
      body: input.body,
      updatedById: actorId,
    },
  });

  await prisma.adminAuditLog.create({
    data: {
      actorId,
      action: 'TEMPLATE_UPDATED',
      targetType: 'NOTIFICATION_TEMPLATE',
      targetId: tpl.id,
      metadataJson: { templateKey: tpl.templateKey, channel: tpl.channel, language: tpl.language },
    },
  });

  return tpl;
}
