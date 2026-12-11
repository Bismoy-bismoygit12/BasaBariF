/**
 * Developer conveniences (showing invite OTPs, password-reset tokens and raw error details in API
 * responses) are OFF unless BASHABARI_DEV_MODE=true is set explicitly, and never on in production.
 * Fail closed: forgetting NODE_ENV=production must not expose secrets.
 */
export function isDevModeEnabled(): boolean {
  return process.env.BASHABARI_DEV_MODE === 'true' && process.env.NODE_ENV !== 'production';
}
