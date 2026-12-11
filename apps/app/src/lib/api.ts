import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * One API client for Android, iOS and web.
 * - Native: bearer token kept in the device keychain (expo-secure-store); the API returns it when
 *   the request carries `X-Client-Platform: mobile`.
 * - Web: the API sets an HttpOnly session cookie; requests are sent with credentials and the
 *   `X-Requested-With` header the API's CSRF check expects. No token is ever stored in JavaScript.
 */

const SESSION_TOKEN_KEY = 'bashabari_session_token';
const API_BASE_URL_KEY = 'bashabari_api_base_url';

export const isWeb = Platform.OS === 'web';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  setupRequired?: boolean;

  constructor(status: number, code: string, message: string, details?: unknown, setupRequired?: boolean) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.setupRequired = setupRequired;
  }
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) {
    return err.message.includes('Network request failed') || err.message.includes('Failed to fetch')
      ? 'Cannot reach the BashaBari server. Check your connection and the server address.'
      : err.message;
  }
  return fallback;
}

function stripSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getDefaultApiBaseUrl(): string {
  if (isWeb) {
    const configured = process.env.EXPO_PUBLIC_WEB_API_BASE_URL;
    if (configured) return stripSlash(configured);
    if (typeof window !== 'undefined' && window.location.port === '8081') {
      // Expo web dev server: talk to the API dev server on the same host.
      return `${window.location.protocol}//${window.location.hostname}:4000`;
    }
    return ''; // same origin (web build served by the API server)
  }
  return stripSlash(process.env.EXPO_PUBLIC_API_BASE_URL || 'http://10.0.2.2:4000');
}

let cachedBaseUrl: string | null = null;

export async function getApiBaseUrl(): Promise<string> {
  if (cachedBaseUrl !== null) return cachedBaseUrl;
  if (isWeb) {
    cachedBaseUrl = getDefaultApiBaseUrl();
    return cachedBaseUrl;
  }
  const override = await SecureStore.getItemAsync(API_BASE_URL_KEY);
  cachedBaseUrl = stripSlash(override || getDefaultApiBaseUrl());
  return cachedBaseUrl;
}

export async function setApiBaseUrl(url: string): Promise<void> {
  if (isWeb) return;
  const trimmed = stripSlash(url);
  if (!trimmed || trimmed === getDefaultApiBaseUrl()) {
    await SecureStore.deleteItemAsync(API_BASE_URL_KEY);
  } else {
    await SecureStore.setItemAsync(API_BASE_URL_KEY, trimmed);
  }
  cachedBaseUrl = null;
}

export async function getSessionToken(): Promise<string | null> {
  if (isWeb) return null;
  return SecureStore.getItemAsync(SESSION_TOKEN_KEY);
}

export async function setSessionToken(token: string | null | undefined): Promise<void> {
  if (isWeb) return;
  if (token) {
    await SecureStore.setItemAsync(SESSION_TOKEN_KEY, token);
  } else {
    await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY);
  }
}

/** Headers for an authenticated request (used by fetch calls and file downloads). */
export async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = isWeb
    ? { 'X-Requested-With': 'BashabariClient' }
    : { 'X-Client-Platform': 'mobile', 'X-Requested-With': 'BashabariMobile' };
  const token = await getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Turns a path the API returns (e.g. /api/v1/payments/simulator/checkout?...) into a full URL. */
export async function absoluteUrl(pathOrUrl: string): Promise<string> {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = await getApiBaseUrl();
  if (!base && isWeb && typeof window !== 'undefined') return `${window.location.origin}${pathOrUrl}`;
  return `${base}${pathOrUrl}`;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const base = await getApiBaseUrl();
  const headers = await authHeaders();
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: isWeb ? 'include' : 'omit',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = (contentType.includes('application/json') ? await res.json().catch(() => ({})) : {}) as Record<
    string,
    unknown
  >;

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.error || 'API_ERROR'),
      String(data.message || `Request failed (${res.status})`),
      data.details,
      Boolean(data.setupRequired),
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
};

export function qs(params: Record<string, string | number | null | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
