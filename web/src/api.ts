import { API_BASE } from './config';
import type { AuthUser, PracticeSession, Song, SongSummary, SyncResponse, UserData } from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 0, code = 'network_error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface RequestOpts {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string | null;
  query?: Record<string, string>;
  timeoutMs?: number;
}

async function request<T>(route: string, opts: RequestOpts = {}): Promise<T> {
  const url = new URL(API_BASE);
  url.searchParams.set('r', route);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) url.searchParams.set(k, v);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw new ApiError('Нет связи с сервером', 0, 'offline');
  }
  clearTimeout(timer);
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.message || `Ошибка сервера (${res.status})`, res.status, err?.code || 'http_error');
  }
  return data as T;
}

export interface AuthResult {
  token: string;
  user: AuthUser;
  mailSent?: boolean;
  mailConfigured?: boolean;
}

export const api = {
  async register(email: string, password: string, name: string): Promise<AuthResult> {
    return request<AuthResult>('/auth/register', { method: 'POST', body: { email, password, name } });
  },
  async login(email: string, password: string): Promise<AuthResult> {
    return request<AuthResult>('/auth/login', { method: 'POST', body: { email, password } });
  },
  async logout(token: string): Promise<void> {
    await request('/auth/logout', { method: 'POST', token });
  },
  async me(token: string): Promise<{ user: AuthUser }> {
    return request<{ user: AuthUser }>('/auth/me', { token, timeoutMs: 9000 });
  },
  async updateProfile(token: string, name: string): Promise<{ user: AuthUser }> {
    return request<{ user: AuthUser }>('/auth/profile', { method: 'POST', token, body: { name } });
  },
  async sendVerify(token: string): Promise<{ ok: boolean; mailSent?: boolean; alreadyVerified?: boolean }> {
    return request('/auth/verify/send', { method: 'POST', token, body: {} });
  },
  async confirmVerify(token: string, code: string): Promise<{ ok: boolean; user: AuthUser }> {
    return request('/auth/verify/confirm', { method: 'POST', token, body: { code } });
  },
  async forgotPassword(email: string): Promise<{ ok: boolean }> {
    return request('/auth/password/forgot', { method: 'POST', body: { email } });
  },
  async resetPassword(email: string, code: string, password: string): Promise<{ ok: boolean }> {
    return request('/auth/password/reset', { method: 'POST', body: { email, code, password } });
  },
  async syncPost(token: string, data: UserData, sessions: PracticeSession[]): Promise<SyncResponse> {
    return request<SyncResponse>('/sync', { method: 'POST', token, body: { data, sessions }, timeoutMs: 12000 });
  },
  async songs(): Promise<{ songs: SongSummary[] }> {
    return request<{ songs: SongSummary[] }>('/content/songs', { timeoutMs: 9000 });
  },
  async song(id: string): Promise<{ song: Song }> {
    return request<{ song: Song }>('/content/song', { query: { id }, timeoutMs: 9000 });
  },
};
