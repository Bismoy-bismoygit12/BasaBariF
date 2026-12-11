import crypto from 'node:crypto';
import { PaymentMethod } from '@bashabari/shared';

export type ProviderMode = 'simulator' | 'sandbox' | 'live';

export interface GatewayCapability {
  method: PaymentMethod;
  provider: string;
  label: string;
  checkoutSupported: boolean;
  recurringSupported: boolean;
  configured: boolean;
  mode: ProviderMode;
  note: string;
}

export function getPaymentProviderMode(): ProviderMode {
  const mode = (process.env.PAYMENT_PROVIDER_MODE || 'simulator').toLowerCase();
  if (mode === 'live' || mode === 'sandbox') return mode;
  return 'simulator';
}

export function getGatewayCapabilities(): GatewayCapability[] {
  const mode = getPaymentProviderMode();
  const bkashConfigured = Boolean(process.env.BKASH_APP_KEY && process.env.BKASH_APP_SECRET && process.env.BKASH_BASE_URL);
  const nagadConfigured = Boolean(process.env.NAGAD_MERCHANT_ID && process.env.NAGAD_PRIVATE_KEY && process.env.NAGAD_BASE_URL);
  const sslConfigured = Boolean(process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWD);

  const bkashRecurring = process.env.BKASH_RECURRING_ENABLED === 'true' || mode === 'simulator';
  const nagadRecurring = process.env.NAGAD_RECURRING_ENABLED === 'true';

  return [
    {
      method: PaymentMethod.BKASH,
      provider: 'bkash',
      label: 'bKash',
      checkoutSupported: mode !== 'live' || bkashConfigured,
      recurringSupported: bkashRecurring && (mode !== 'live' || bkashConfigured),
      configured: bkashConfigured,
      mode,
      note:
        mode === 'live' && !bkashConfigured
          ? 'Requires live bKash merchant credentials.'
          : mode === 'simulator'
            ? 'Development simulator active (explicitly labelled; never used in live mode).'
            : 'Sandbox adapter ready.',
    },
    {
      method: PaymentMethod.NAGAD,
      provider: 'nagad',
      label: 'Nagad',
      checkoutSupported: mode !== 'live' || nagadConfigured,
      recurringSupported: nagadRecurring && nagadConfigured,
      configured: nagadConfigured,
      mode,
      note: nagadRecurring
        ? 'Nagad recurring Auto-Pay confirmed.'
        : 'Manual checkout supported; Auto-Pay requires merchant recurring confirmation.',
    },
    {
      method: PaymentMethod.ROCKET,
      provider: 'rocket',
      label: 'Rocket',
      checkoutSupported: mode !== 'live' || sslConfigured,
      recurringSupported: false,
      configured: sslConfigured,
      mode,
      note: 'Supported via manual checkout / external proof confirmation until Rocket gateway onboarding completes.',
    },
    {
      method: PaymentMethod.CARD,
      provider: 'card',
      label: 'Debit / Credit Card',
      checkoutSupported: mode !== 'live' || sslConfigured,
      recurringSupported: false,
      configured: sslConfigured,
      mode,
      note: 'Requires SSLCommerz or card processor credentials for live mode.',
    },
    {
      method: PaymentMethod.BANK,
      provider: 'bank',
      label: 'Bank Transfer (NPSB / BEFTN)',
      checkoutSupported: true,
      recurringSupported: false,
      configured: true,
      mode,
      note: 'Supports tenant reference proof submission with homeowner confirmation.',
    },
  ];
}

export interface CheckoutInitResult {
  provider: string;
  providerTxnId: string;
  checkoutUrl: string;
  simulated: boolean;
}

export function initiateProviderCheckout(params: {
  method: PaymentMethod;
  attemptId: string;
  invoiceNumber: string;
  amountPaisa: number;
  returnUrl?: string;
}): CheckoutInitResult {
  const mode = getPaymentProviderMode();
  const caps = getGatewayCapabilities().find((c) => c.method === params.method);

  if (mode === 'live') {
    if (!caps?.configured) {
      throw new Error(`Live payment integration for ${params.method} is not configured. Supply merchant credentials in server secrets.`);
    }
    throw new Error(`Live ${params.method} checkout adapter requires verified merchant endpoint integration before enabling.`);
  }

  const provider = caps?.provider || params.method.toLowerCase();
  const providerTxnId = `SIM-${provider.toUpperCase()}-${params.attemptId.slice(-8).toUpperCase()}`;
  const returnQuery =
    params.returnUrl && params.returnUrl.length <= 300 ? `&returnUrl=${encodeURIComponent(params.returnUrl)}` : '';
  const checkoutUrl = `/api/v1/payments/simulator/checkout?attemptId=${encodeURIComponent(params.attemptId)}&provider=${encodeURIComponent(provider)}${returnQuery}`;
  return {
    provider,
    providerTxnId,
    checkoutUrl,
    simulated: true,
  };
}

/**
 * The development payment simulator confirms payments without any real money moving,
 * so it must never be reachable on a production server unless explicitly allowed.
 */
export function isPaymentSimulatorEnabled(): boolean {
  if (getPaymentProviderMode() === 'live') return false;
  if (process.env.NODE_ENV === 'production') {
    return process.env.ALLOW_PAYMENT_SIMULATOR === 'true';
  }
  return true;
}

/**
 * Canonical string signed by the payment gateway (or our gateway adapter) for a callback.
 */
export function buildCallbackSignaturePayload(params: {
  provider: string;
  attemptId: string;
  providerTxnId: string;
  outcome: string;
}): string {
  return `${params.provider.toLowerCase()}|${params.attemptId}|${params.providerTxnId}|${params.outcome}`;
}

export function signProviderCallback(
  params: { provider: string; attemptId: string; providerTxnId: string; outcome: string },
  secret: string,
): string {
  return crypto.createHmac('sha256', secret).update(buildCallbackSignaturePayload(params)).digest('hex');
}

/**
 * Verifies the HMAC-SHA256 signature on a provider callback. Fails closed when no
 * WEBHOOK_SIGNING_SECRET is configured, so unsigned callbacks can never confirm a payment.
 */
export function verifyProviderCallbackSignature(
  params: { provider: string; attemptId: string; providerTxnId: string; outcome: string },
  signature: string | undefined,
): 'OK' | 'NOT_CONFIGURED' | 'INVALID' {
  const secret = process.env.WEBHOOK_SIGNING_SECRET?.trim();
  if (!secret) return 'NOT_CONFIGURED';
  if (!signature) return 'INVALID';
  const expected = Buffer.from(signProviderCallback(params, secret), 'hex');
  let actual: Buffer;
  try {
    actual = Buffer.from(signature.trim(), 'hex');
  } catch {
    return 'INVALID';
  }
  if (actual.length !== expected.length) return 'INVALID';
  return crypto.timingSafeEqual(expected, actual) ? 'OK' : 'INVALID';
}
