import type { Request, Response } from 'express';
import { getAllowedCorsOrigins } from './cors.ts';

export const SESSION_COOKIE_NAME = 'bashabari_session';

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookie(req: Request, res: Response, token: string, expiresAt: Date): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Expires=${expiresAt.toUTCString()}`,
    // Lax: the web app is served from the same site as the API, so the cookie is never needed on cross-site requests.
    'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    // Lax: the web app is served from the same site as the API, so the cookie is never needed on cross-site requests.
    'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractSessionToken(req: Request): { token: string | null; source: 'cookie' | 'bearer' | null } {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

export function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const { source } = extractSessionToken(req);
  if (source !== 'cookie') {
    return true;
  }

  const xRequestedWith = req.headers['x-requested-with'];
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';

  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === host) {
        return true;
      }
      // Allow-listed web origins (APP_URL, CORS_ALLOWED_ORIGINS) such as the Expo web dev server.
      return getAllowedCorsOrigins().has(originUrl.origin);
    } catch {
      return false;
    }
  }

  if (xRequestedWith === 'BashabariClient') {
    return true;
  }

  return false;
}
