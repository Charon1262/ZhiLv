import { createApiClient } from '@zhilv/api-client';

const TOKEN_KEY = 'zhilv.admin.token';

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export const http = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE ?? '/api',
  getToken: getAdminToken,
  onUnauthorized: () => setAdminToken(null),
});

export interface HealthPayload {
  status: string;
  uptimeSeconds: number;
  checks: {
    database: { ok: boolean };
    redis: { ok: boolean };
  };
  version: string;
}

export function fetchHealth(): Promise<HealthPayload> {
  return http.get<HealthPayload>('/v1/health');
}
