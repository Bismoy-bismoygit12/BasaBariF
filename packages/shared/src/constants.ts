export const CURRENCY_CODE = 'BDT' as const;
export const TIMEZONE_DHAKA = 'Asia/Dhaka' as const;
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export enum UserRole {
  HOMEOWNER = 'HOMEOWNER',
  TENANT = 'TENANT',
  ADMIN = 'ADMIN',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
}

export enum TenancyStatus {
  INVITED = 'INVITED',
  ACTIVE = 'ACTIVE',
  MOVED_OUT = 'MOVED_OUT',
  CANCELLED = 'CANCELLED',
}

export enum InvoiceStatus {
  UNPAID = 'UNPAID',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  VOID = 'VOID',
}

export enum InvoiceLineType {
  RENT = 'RENT',
  SERVICE_CHARGE = 'SERVICE_CHARGE',
  OPENING_ARREARS = 'OPENING_ARREARS',
  LATE_FEE = 'LATE_FEE',
  ADJUSTMENT = 'ADJUSTMENT',
}

export enum PaymentMethod {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  ROCKET = 'ROCKET',
  CARD = 'CARD',
  BANK = 'BANK',
  CASH = 'CASH',
}

export enum PaymentAttemptStatus {
  INITIATED = 'INITIATED',
  PENDING_PROVIDER = 'PENDING_PROVIDER',
  CONFIRMED = 'CONFIRMED',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
  UNKNOWN_RECONCILE = 'UNKNOWN_RECONCILE',
}

export enum OfflineProofStatus {
  PENDING_CONFIRMATION = 'PENDING_CONFIRMATION',
  CONFIRMED = 'CONFIRMED',
  REJECTED = 'REJECTED',
}

export enum AutoPayStatus {
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  ACTIVE = 'ACTIVE',
  RETRYING = 'RETRYING',
  EXHAUSTED = 'EXHAUSTED',
  CANCELLED = 'CANCELLED',
  REQUIRES_REAUTHORIZATION = 'REQUIRES_REAUTHORIZATION',
}

export enum PtpStatus {
  PROPOSED = 'PROPOSED',
  APPROVED = 'APPROVED',
  DECLINED = 'DECLINED',
  REVISION_REQUESTED = 'REVISION_REQUESTED',
  COMPLETED = 'COMPLETED',
  MISSED = 'MISSED',
  CANCELLED = 'CANCELLED',
}

export enum MaintenanceCategory {
  PLUMBING_WATER = 'PLUMBING_WATER',
  BATHROOM_FIXTURES = 'BATHROOM_FIXTURES',
  ELECTRICITY = 'ELECTRICITY',
  AIR_CONDITIONING = 'AIR_CONDITIONING',
  DOOR_LOCKS = 'DOOR_LOCKS',
  OTHER = 'OTHER',
}

export enum MaintenanceStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  RESOLVED = 'RESOLVED',
}

export enum ReminderChannel {
  EMAIL = 'EMAIL',
  SMS = 'SMS',
  WHATSAPP = 'WHATSAPP',
}

export enum LanguageCode {
  EN = 'EN',
  BN = 'BN',
}

export enum CmsSectionType {
  PAGE = 'PAGE',
  HERO = 'HERO',
  FEATURE = 'FEATURE',
  FAQ = 'FAQ',
  ANNOUNCEMENT = 'ANNOUNCEMENT',
  NAVIGATION = 'NAVIGATION',
  FOOTER = 'FOOTER',
  CONTACT = 'CONTACT',
}

export enum CmsStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  UNPUBLISHED = 'UNPUBLISHED',
}

export const MAINTENANCE_CATEGORY_LABELS: Record<MaintenanceCategory, { en: string; bn: string }> = {
  [MaintenanceCategory.PLUMBING_WATER]: { en: 'Plumbing & Water Lines', bn: 'প্লাম্বিং ও পানির লাইন' },
  [MaintenanceCategory.BATHROOM_FIXTURES]: { en: 'Bathroom Fixtures', bn: 'বাথরুম ফিটিংস' },
  [MaintenanceCategory.ELECTRICITY]: { en: 'Electricity & Wiring', bn: 'বিদ্যুৎ ও ওয়্যারিং' },
  [MaintenanceCategory.AIR_CONDITIONING]: { en: 'Air Conditioning', bn: 'এয়ার কন্ডিশনিং' },
  [MaintenanceCategory.DOOR_LOCKS]: { en: 'Door Locks & Security', bn: 'দরজার তালা ও নিরাপত্তা' },
  [MaintenanceCategory.OTHER]: { en: 'Other Residential Issue', bn: 'অন্যান্য সমস্যা' },
};

export const DEFAULT_REMINDER_OFFSETS = {
  invoiceDay: 1,
  preDueDay: 5,
  dueDay: 10,
  firstOverdueDay: 12,
  repeatOverdueIntervalDays: 5,
};

export function bdtToPaisa(bdt: number): number {
  return Math.round(bdt * 100);
}

export function paisaToBdt(paisa: number): number {
  return Number((paisa / 100).toFixed(2));
}

export function formatBdt(paisa: number): string {
  const bdt = paisaToBdt(paisa);
  return `BDT ${bdt.toLocaleString('en-BD', {
    minimumFractionDigits: bdt % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeBangladeshPhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  if (/^\+8801[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return `+88${digits}`;
  }
  return digits;
}

export function isValidBangladeshPhone(input: string): boolean {
  return /^\+8801[3-9]\d{8}$/.test(normalizeBangladeshPhone(input));
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  if (phone.length < 7) return '***';
  return `${phone.slice(0, 6)}****${phone.slice(-3)}`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function getDhakaBillingPeriod(date: Date = new Date()): string {
  const dhakaDate = new Date(date.getTime() + DHAKA_OFFSET_MS);
  const y = dhakaDate.getUTCFullYear();
  const m = String(dhakaDate.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getDhakaMonthBounds(billingPeriod: string): { startUtc: Date; endUtc: Date } {
  const [yearStr, monthStr] = billingPeriod.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const startUtc = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0) - DHAKA_OFFSET_MS);
  const endUtc = new Date(Date.UTC(year, month, 1, 0, 0, 0) - DHAKA_OFFSET_MS);
  return { startUtc, endUtc };
}

export function getDhakaDueDate(billingPeriod: string, dueDay: number = 10): Date {
  const [yearStr, monthStr] = billingPeriod.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  // Due at 23:59:59 Asia/Dhaka on dueDay
  return new Date(Date.UTC(year, month - 1, dueDay, 23, 59, 59) - DHAKA_OFFSET_MS);
}

export function isInvoiceOverdue(invoice: { status: string; dueAt: string | Date }, now: Date = new Date()): boolean {
  if (invoice.status === InvoiceStatus.PAID || invoice.status === InvoiceStatus.VOID) {
    return false;
  }
  const due = typeof invoice.dueAt === 'string' ? new Date(invoice.dueAt) : invoice.dueAt;
  return now.getTime() > due.getTime();
}
