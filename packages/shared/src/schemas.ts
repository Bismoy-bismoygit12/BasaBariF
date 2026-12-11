import { z } from 'zod';
import {
  CmsSectionType,
  LanguageCode,
  MaintenanceCategory,
  MaintenanceStatus,
  PaymentMethod,
  ReminderChannel,
  UserRole,
  isValidBangladeshPhone,
} from './constants';

export const bdPhoneSchema = z
  .string()
  .trim()
  .refine(isValidBangladeshPhone, 'Enter a valid Bangladesh mobile number (e.g. 01712345678 or +8801712345678)');

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or phone number is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  selectedRole: z.enum([UserRole.HOMEOWNER, UserRole.TENANT]),
});

export const homeownerRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  phone: bdPhoneSchema,
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  language: z.nativeEnum(LanguageCode).default(LanguageCode.EN),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
});

export const adminBootstrapSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  password: z.string().min(10).max(128),
});

export const recoveryRequestSchema = z.object({
  identifier: z.string().trim().min(3),
});

export const recoveryResetSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8).max(128),
});

export const createPropertySchema = z.object({
  name: z.string().trim().min(2).max(120),
  addressLine: z.string().trim().min(3).max(255),
  area: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80).default('Dhaka'),
});

export const createUnitSchema = z.object({
  propertyId: z.string().min(1),
  unitCode: z.string().trim().min(1).max(32),
  floorLabel: z.string().trim().max(32).optional(),
  defaultRentBdt: z.number().nonnegative().max(10_000_000),
  defaultServiceChargeBdt: z.number().nonnegative().max(1_000_000),
});

export const inviteTenantSchema = z.object({
  unitId: z.string().min(1),
  tenantName: z.string().trim().min(2).max(120),
  tenantPhone: bdPhoneSchema,
  tenantEmail: z.string().trim().email().optional().or(z.literal('')),
  monthlyRentBdt: z.number().positive().max(10_000_000),
  fixedServiceChargeBdt: z.number().nonnegative().max(1_000_000),
  securityDepositBdt: z.number().nonnegative().max(50_000_000).default(0),
  advanceRentBdt: z.number().nonnegative().max(50_000_000).default(0),
  openingArrearsBdt: z.number().nonnegative().max(50_000_000).default(0),
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDay: z.number().int().min(1).max(28).default(10),
  language: z.nativeEnum(LanguageCode).default(LanguageCode.EN),
});

export const acceptInviteVerifySchema = z.object({
  otpCode: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  language: z.nativeEnum(LanguageCode).default(LanguageCode.EN),
});

export const generateInvoicesSchema = z.object({
  billingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  propertyId: z.string().optional(),
});

export const createPaymentAttemptSchema = z.object({
  invoiceId: z.string().min(1),
  method: z.nativeEnum(PaymentMethod),
  amountBdt: z.number().positive().max(50_000_000),
  idempotencyKey: z.string().min(8).max(128),
  returnUrl: z.string().optional(),
});

export const submitOfflineProofSchema = z.object({
  invoiceId: z.string().min(1),
  method: z.enum([PaymentMethod.CASH, PaymentMethod.BANK, PaymentMethod.BKASH, PaymentMethod.NAGAD, PaymentMethod.ROCKET]),
  amountBdt: z.number().positive().max(50_000_000),
  externalRef: z.string().trim().min(2).max(120),
  paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).optional(),
});

export const homeownerRecordPaymentSchema = z.object({
  invoiceId: z.string().min(1),
  method: z.nativeEnum(PaymentMethod),
  amountBdt: z.number().positive().max(50_000_000),
  externalRef: z.string().trim().min(2).max(120),
  paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).optional(),
});

export const createPtpSchema = z.object({
  invoiceId: z.string().min(1),
  notes: z.string().trim().max(500).optional(),
  installments: z
    .array(
      z.object({
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        amountBdt: z.number().positive().max(50_000_000),
      }),
    )
    .min(1)
    .max(12),
});

export const decidePtpSchema = z.object({
  decision: z.enum(['APPROVE', 'DECLINE', 'REQUEST_REVISION']),
  homeownerNote: z.string().trim().max(500).optional(),
});

export const reminderVerifyPhoneSchema = z.object({
  phone: bdPhoneSchema,
});

export const reportPaymentProblemSchema = z.object({
  phone: bdPhoneSchema,
  issueSummary: z.string().trim().min(5).max(800),
  transactionRef: z.string().trim().max(120).optional(),
});

export const createMaintenanceSchema = z.object({
  category: z.nativeEnum(MaintenanceCategory),
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(5).max(2000),
});

export const updateMaintenanceSchema = z.object({
  status: z.nativeEnum(MaintenanceStatus),
  responseNote: z.string().trim().min(2).max(1000),
});

export const createAgreementSchema = z.object({
  tenancyId: z.string().min(1),
  title: z.string().trim().min(3).max(160),
  termsSummary: z.string().trim().min(10).max(8000),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledIncreaseBdt: z.number().nonnegative().max(5_000_000).optional(),
  scheduledIncreaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  noticePeriodDays: z.number().int().min(15).max(180).default(30),
});

export const finalizeSettlementSchema = z.object({
  tenancyId: z.string().min(1),
  moveOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adjustmentBdt: z.number().min(-5_000_000).max(5_000_000).default(0),
  adjustmentReason: z.string().trim().max(500).optional(),
});

export const adminSuspendSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const cmsUpsertSchema = z.object({
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9-/]+$/),
  sectionType: z.nativeEnum(CmsSectionType),
  language: z.nativeEnum(LanguageCode),
  title: z.string().trim().min(1).max(200),
  bodyJson: z.record(z.string(), z.unknown()),
  imageUrl: z.string().trim().max(500).optional().or(z.literal('')),
  imageAlt: z.string().trim().max(250).optional().or(z.literal('')),
  seoTitle: z.string().trim().max(200).optional().or(z.literal('')),
  seoDescription: z.string().trim().max(400).optional().or(z.literal('')),
  displayOrder: z.number().int().min(0).max(9999).default(0),
  visible: z.boolean().default(true),
});

export const templateUpdateSchema = z.object({
  templateKey: z.string().trim().min(2).max(80),
  channel: z.nativeEnum(ReminderChannel),
  language: z.nativeEnum(LanguageCode),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(5).max(2000),
});
