import { LanguageCode, ReminderChannel } from '@bashabari/shared';

export const ALLOWED_TEMPLATE_PLACEHOLDERS = [
  'tenantName',
  'homeownerName',
  'homeId',
  'propertyName',
  'unitCode',
  'billingPeriod',
  'invoiceNumber',
  'totalAmountBdt',
  'remainingAmountBdt',
  'dueDate',
  'actionUrl',
  'receiptNumber',
] as const;

export function validateTemplatePlaceholders(body: string): { valid: boolean; invalidTokens: string[] } {
  const matches = body.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) || [];
  const allowed = new Set<string>(ALLOWED_TEMPLATE_PLACEHOLDERS);
  const invalidTokens: string[] = [];
  for (const m of matches) {
    const key = m.replace(/\{\{|\}\}/g, '').trim();
    if (!allowed.has(key)) {
      invalidTokens.push(key);
    }
  }
  return { valid: invalidTokens.length === 0, invalidTokens };
}

export function renderTemplateString(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_full, key: string) => {
    return vars[key] ?? '';
  });
}

export type MessagingMode = 'simulator' | 'sandbox' | 'live';

export function getMessagingProviderMode(): MessagingMode {
  const mode = (process.env.MESSAGING_PROVIDER_MODE || 'simulator').toLowerCase();
  if (mode === 'live' || mode === 'sandbox') return mode;
  return 'simulator';
}

export async function dispatchMessageViaProvider(params: {
  channel: ReminderChannel;
  language: LanguageCode;
  recipient: string;
  subject?: string;
  body: string;
  idempotencyKey: string;
}): Promise<{ status: 'SENT' | 'DELIVERED' | 'FAILED' | 'AMBIGUOUS_RECONCILE'; providerMessageId?: string; failureReason?: string }> {
  const mode = getMessagingProviderMode();

  if (mode === 'live') {
    if (params.channel === ReminderChannel.EMAIL && (!process.env.SMTP_HOST || !process.env.SMTP_USER)) {
      return { status: 'FAILED', failureReason: 'Live SMTP credentials are not configured.' };
    }
    if (params.channel === ReminderChannel.SMS && (!process.env.SMS_PROVIDER_URL || !process.env.SMS_API_KEY)) {
      return { status: 'FAILED', failureReason: 'Live SMS provider credentials are not configured.' };
    }
    if (params.channel === ReminderChannel.WHATSAPP && (!process.env.WHATSAPP_API_URL || !process.env.WHATSAPP_ACCESS_TOKEN)) {
      return { status: 'FAILED', failureReason: 'Live WhatsApp Cloud API credentials are not configured.' };
    }
    return {
      status: 'FAILED',
      failureReason: 'Live messaging dispatch requires verified provider webhook setup.',
    };
  }

  // Explicitly labeled simulator/sandbox delivery
  return {
    status: 'DELIVERED',
    providerMessageId: `SIM-${params.channel}-${params.idempotencyKey.slice(0, 12)}`,
  };
}
