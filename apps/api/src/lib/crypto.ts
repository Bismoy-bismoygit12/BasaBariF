import crypto from 'node:crypto';

let ephemeralSessionSecret: string | null = null;

export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!ephemeralSessionSecret) {
    ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSessionSecret;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hex] = parts;
  const expected = Buffer.from(hex, 'hex');
  const actual = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function signFileAccessToken(params: {
  resourceType: 'INVOICE_PDF' | 'RECEIPT_PDF' | 'AGREEMENT_PDF' | 'SETTLEMENT_PDF' | 'MAINTENANCE_FILE';
  resourceId: string;
  userId: string;
  ttlSeconds?: number;
}): { exp: number; sig: string } {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 300);
  const payload = `${params.resourceType}:${params.resourceId}:${params.userId}:${exp}`;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return { exp, sig };
}

export function verifyFileAccessToken(params: {
  resourceType: string;
  resourceId: string;
  userId: string;
  exp: number;
  sig: string;
}): boolean {
  if (!Number.isFinite(params.exp) || params.exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${params.resourceType}:${params.resourceId}:${params.userId}:${params.exp}`;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(params.sig || '');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
