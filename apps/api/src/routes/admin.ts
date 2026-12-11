import { Router } from 'express';
import { UserRole } from '@prisma/client';
import {
  adminSuspendSchema,
  cmsUpsertSchema,
  templateUpdateSchema,
} from '@bashabari/shared';
import { prisma } from '../lib/prisma.ts';
import {
  getAdminDashboardSummary,
  getAdminUserDetails,
  publishOrUnpublishCms,
  saveCmsDraft,
  searchAdminUsers,
  suspendOrReactivateUser,
  upsertNotificationTemplate,
} from '../services/adminCmsService.ts';
import { replayWorkerJob, runDueWorkerBatch } from '../services/workerService.ts';
import {
  emailGatewayTestSchema,
  emailGatewayUpdateSchema,
  getEmailGatewaySettings,
  saveEmailGatewaySettings,
  sendGatewayTestEmail,
} from '../services/emailGatewayService.ts';
import { type AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole(UserRole.ADMIN));

adminRouter.get('/email-gateway', async (_req, res, next) => {
  try {
    res.json({ settings: await getEmailGatewaySettings() });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/email-gateway', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = emailGatewayUpdateSchema.parse(req.body);
    res.json({ settings: await saveEmailGatewaySettings(parsed, req.authUser!.id) });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/email-gateway/test', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { to } = emailGatewayTestSchema.parse(req.body || {});
    res.json(await sendGatewayTestEmail(to, req.authUser!.email));
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const summary = await getAdminDashboardSummary();
    res.json({ summary });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users', async (req, res, next) => {
  try {
    const result = await searchAdminUsers({
      q: req.query.q ? String(req.query.q) : undefined,
      role: (req.query.role as 'ALL' | 'HOMEOWNER' | 'TENANT') || 'ALL',
      status: (req.query.status as 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION') || 'ALL',
      sortBy: req.query.sortBy === 'fullName' ? 'fullName' : 'createdAt',
      sortDir: req.query.sortDir === 'asc' ? 'asc' : 'desc',
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users/:id', async (req, res, next) => {
  try {
    const details = await getAdminUserDetails(req.params.id);
    res.json({ user: details });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/suspend', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = adminSuspendSchema.parse(req.body);
    const result = await suspendOrReactivateUser({
      actorId: req.authUser!.id,
      targetUserId: req.params.id,
      action: 'SUSPEND',
      reason: parsed.reason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/reactivate', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = adminSuspendSchema.parse(req.body);
    const result = await suspendOrReactivateUser({
      actorId: req.authUser!.id,
      targetUserId: req.params.id,
      action: 'REACTIVATE',
      reason: parsed.reason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/cms', async (req, res, next) => {
  try {
    const language = req.query.lang === 'BN' ? 'BN' : req.query.lang === 'EN' ? 'EN' : undefined;
    const rows = await prisma.cmsContent.findMany({
      where: language ? { language } : undefined,
      orderBy: [{ sectionType: 'asc' }, { displayOrder: 'asc' }, { updatedAt: 'desc' }],
    });
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/cms', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = cmsUpsertSchema.parse(req.body);
    const content = await saveCmsDraft(req.authUser!.id, parsed);
    res.json({ content });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/cms/:id/publish', async (req: AuthenticatedRequest, res, next) => {
  try {
    const content = await publishOrUnpublishCms(req.authUser!.id, req.params.id, 'PUBLISH');
    res.json({ content, revalidatedPaths: ['/', `/p/${content.slug}`] });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/cms/:id/unpublish', async (req: AuthenticatedRequest, res, next) => {
  try {
    const content = await publishOrUnpublishCms(req.authUser!.id, req.params.id, 'UNPUBLISH');
    res.json({ content, revalidatedPaths: ['/', `/p/${content.slug}`] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/cms/:id/revisions', async (req, res, next) => {
  try {
    const revisions = await prisma.cmsRevision.findMany({
      where: { contentId: req.params.id },
      orderBy: { version: 'desc' },
      include: { editor: { select: { fullName: true, email: true } } },
    });
    res.json({ revisions });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/templates', async (_req, res, next) => {
  try {
    const templates = await prisma.notificationTemplate.findMany({
      orderBy: [{ templateKey: 'asc' }, { channel: 'asc' }, { language: 'asc' }],
    });
    res.json({ templates });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/templates', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = templateUpdateSchema.parse(req.body);
    const template = await upsertNotificationTemplate(req.authUser!.id, parsed);
    res.json({ template });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/audit-logs', async (_req, res, next) => {
  try {
    const logs = await prisma.adminAuditLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
      include: { actor: { select: { fullName: true, email: true } } },
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/worker-jobs', async (_req, res, next) => {
  try {
    const jobs = await prisma.workerJob.findMany({
      orderBy: [{ updatedAt: 'desc' }],
      take: 50,
      include: { attemptLogs: { orderBy: { attemptNo: 'desc' }, take: 3 } },
    });
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/worker-jobs/:id/replay', async (req, res, next) => {
  try {
    const job = await replayWorkerJob(req.params.id);
    res.json({ job });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/worker-jobs/run-batch', async (_req, res, next) => {
  try {
    const result = await runDueWorkerBatch('admin-manual-trigger', 25);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
