import { LanguageCode, ReminderChannel, maskPhone } from '@bashabari/shared';
import { dispatchMessageViaProvider, getMessagingProviderMode } from '../lib/providers/messagingProviders.ts';
import { generateOpaqueToken } from '../lib/crypto.ts';
import { isDevModeEnabled } from '../lib/devMode.ts';

export interface DeliveryResult {
  channel: 'SMS' | 'EMAIL';
  status: 'SENT' | 'DELIVERED' | 'FAILED' | 'AMBIGUOUS_RECONCILE';
  failureReason?: string;
}

/**
 * Base of the links sent in SMS/email (invites, password resets, reminders).
 * Uses APP_URL (the web app's address, which also works on phones). Without it, links use the
 * app's deep-link scheme, for example `bashabari:///invite/<token>`.
 */
export function appBaseUrl(): string {
  const base = (process.env.APP_URL || '').trim();
  if (!base) return 'bashabari://';
  return base.endsWith('://') ? base : base.replace(/\/+$/, '');
}

async function deliver(params: {
  channel: 'SMS' | 'EMAIL';
  recipient: string;
  language: 'EN' | 'BN';
  subject?: string;
  body: string;
  purpose: string;
}): Promise<DeliveryResult> {
  const res = await dispatchMessageViaProvider({
    channel: ReminderChannel[params.channel],
    language: LanguageCode[params.language],
    recipient: params.recipient,
    subject: params.subject,
    body: params.body,
    idempotencyKey: `${params.purpose}-${generateOpaqueToken(9)}`,
  });

  if (getMessagingProviderMode() !== 'live') {
    // Simulator: nothing leaves the server. Message bodies carry secrets, so they are printed only in dev mode.
    const shownRecipient = params.channel === 'SMS' ? maskPhone(params.recipient) : params.recipient.replace(/^(.{2}).*(@.*)$/, '$1***$2');
    if (isDevModeEnabled()) {
      console.log(`[Messaging simulator] ${params.channel} to ${params.recipient} (${params.purpose}): ${params.body}`);
    } else {
      console.log(`[Messaging simulator] ${params.channel} to ${shownRecipient} (${params.purpose}) simulated; body hidden.`);
    }
  }

  return { channel: params.channel, status: res.status, failureReason: res.failureReason };
}

export async function sendTenantInvitationMessage(params: {
  inviteeName: string;
  inviteePhone: string;
  inviteeEmail?: string | null;
  homeownerName: string;
  homeId: string;
  rawToken: string;
  otpCode: string;
  language: 'EN' | 'BN';
}): Promise<DeliveryResult[]> {
  const link = `${appBaseUrl()}/invite/${params.rawToken}`;
  const body =
    params.language === 'BN'
      ? `প্রিয় ${params.inviteeName}, ${params.homeownerName} আপনাকে BashaBari-তে ${params.homeId} বাসার ভাড়াটিয়া হিসেবে আমন্ত্রণ জানিয়েছেন। লিংক: ${link} যাচাই কোড: ${params.otpCode} (৭২ ঘণ্টা বৈধ)`
      : `Hello ${params.inviteeName}, ${params.homeownerName} invited you to BashaBari as the tenant of ${params.homeId}. Open ${link} and enter code ${params.otpCode}. Valid for 72 hours.`;

  const results: DeliveryResult[] = [];
  results.push(
    await deliver({ channel: 'SMS', recipient: params.inviteePhone, language: params.language, body, purpose: 'tenant-invite' }),
  );
  if (params.inviteeEmail) {
    results.push(
      await deliver({
        channel: 'EMAIL',
        recipient: params.inviteeEmail,
        language: params.language,
        subject: `BashaBari tenant invitation for ${params.homeId}`,
        body,
        purpose: 'tenant-invite',
      }),
    );
  }
  return results;
}

export async function sendPasswordRecoveryMessage(params: {
  user: { fullName: string; email: string | null; phoneNormalized: string | null; language: 'EN' | 'BN' };
  rawToken: string;
  preferEmail: boolean;
}): Promise<DeliveryResult | null> {
  const link = `${appBaseUrl()}/login?reset=${encodeURIComponent(params.rawToken)}`;
  const body =
    params.user.language === 'BN'
      ? `প্রিয় ${params.user.fullName}, BashaBari পাসওয়ার্ড রিসেট করতে এই লিংকে যান (৩০ মিনিট বৈধ): ${link} আপনি অনুরোধ না করলে উপেক্ষা করুন।`
      : `Hello ${params.user.fullName}, reset your BashaBari password within 30 minutes: ${link} If you did not ask for this, ignore this message.`;

  const useEmail = params.user.email && (params.preferEmail || !params.user.phoneNormalized);
  if (useEmail) {
    return deliver({
      channel: 'EMAIL',
      recipient: params.user.email!,
      language: params.user.language,
      subject: 'Reset your BashaBari password',
      body,
      purpose: 'password-recovery',
    });
  }
  if (params.user.phoneNormalized) {
    return deliver({
      channel: 'SMS',
      recipient: params.user.phoneNormalized,
      language: params.user.language,
      body,
      purpose: 'password-recovery',
    });
  }
  return null;
}
