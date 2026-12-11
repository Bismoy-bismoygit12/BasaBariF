export interface ApiResponseError {
  error: string;
  message: string;
  setupRequired?: boolean;
  details?: unknown;
}

export interface HealthStatusDto {
  ok: boolean;
  service: string;
  dbStatus: 'connected' | 'unconfigured' | 'unreachable';
  dbMessage?: string;
  paymentProviderMode: string;
  messagingProviderMode: string;
  setupCommands: string[];
}

export interface AuthUserDto {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: 'HOMEOWNER' | 'TENANT' | 'ADMIN';
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  language: 'EN' | 'BN';
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  setupRequired?: boolean;
  details?: unknown;

  constructor(status: number, body: Partial<ApiResponseError>, fallbackMessage: string) {
    super(body.message || fallbackMessage);
    this.status = status;
    this.code = body.error || 'API_ERROR';
    this.setupRequired = body.setupRequired;
    this.details = body.details;
  }
}

export interface ApiClientConfig {
  baseUrl?: string;
  getAuthToken?: () => Promise<string | null> | string | null;
}

export function createApiClient(config: ApiClientConfig = {}) {
  const baseUrl = (config.baseUrl ?? '').replace(/\/$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Requested-With', 'BashabariClient');

    if (config.getAuthToken) {
      const token = await config.getAuthToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};

    if (!res.ok) {
      throw new ApiClientError(res.status, data as Partial<ApiResponseError>, `Request failed (${res.status})`);
    }
    return data as T;
  }

  return {
    get: <T>(path: string) => request<T>(path, { method: 'GET' }),
    post: <T>(path: string, body?: unknown) =>
      request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
    patch: <T>(path: string, body?: unknown) =>
      request<T>(path, { method: 'PATCH', body: body !== undefined ? JSON.stringify(body) : undefined }),
    put: <T>(path: string, body?: unknown) =>
      request<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  };
}
