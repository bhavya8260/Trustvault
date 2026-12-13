import type {
  AuditEntry,
  AuthStatus,
  AuthUser,
  ChainVerification,
  DocumentDetailResponse,
  OwnedDocument,
  ShareItem,
  SharePermission,
  SharedDocument,
} from '../types';

const DEFAULT_PROD_API_ORIGIN = 'https://trustvault-nbx0.onrender.com';

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')) {
    return DEFAULT_PROD_API_ORIGIN;
  }
  return '';
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function resolveAbsoluteApiUrl(path: string): string {
  const resolved = apiUrl(path);
  if (/^https?:\/\//i.test(resolved)) {
    return resolved;
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${resolved}`;
}

// In-memory session token only (never persisted to localStorage or sessionStorage).
// Server-issued HttpOnly cookie handles persistence across page reloads.
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export class ApiError extends Error {
  status: number;
  reason?: string;

  constructor(status: number, message: string, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'TrustVault',
    ...extra,
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const headers = buildHeaders(isFormData ? undefined : { 'Content-Type': 'application/json' });
  if (init.headers) {
    Object.assign(headers, init.headers as Record<string, string>);
  }

  const res = await fetch(apiUrl(url), {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.reason);
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  return requestJson<AuthStatus>('/api/auth/status');
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser | null }> {
  return requestJson<{ user: AuthUser | null }>('/api/auth/session');
}

export async function signup(payload: {
  name: string;
  email: string;
  password: string;
  claimAdmin?: boolean;
  adminPasscode?: string;
}): Promise<{ user: AuthUser; sessionToken: string }> {
  const data = await requestJson<{ user: AuthUser; sessionToken: string }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setMemorySessionToken(data.sessionToken);
  return data;
}

export async function login(payload: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; sessionToken: string }> {
  const data = await requestJson<{ user: AuthUser; sessionToken: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setMemorySessionToken(data.sessionToken);
  return data;
}

export async function logout(): Promise<void> {
  try {
    await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  } finally {
    setMemorySessionToken(null);
  }
}

export async function fetchDocuments(): Promise<{
  owned: OwnedDocument[];
  sharedWithMe: SharedDocument[];
}> {
  return requestJson('/api/documents');
}

async function ensureBackendAwake(): Promise<void> {
  if (!getApiBaseUrl()) return;
  const url = apiUrl('/api/health');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, { method: 'GET', credentials: 'include', cache: 'no-store' });
      if (res.ok) return;
    } catch {
      // Retry once if Render is waking from cold start
    }
    if (attempt === 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
  }
}

export async function materializeFileForUpload(file: File, maxBytes = 25 * 1024 * 1024): Promise<File> {
  if (file.size > maxBytes) {
    return file;
  }
  try {
    const buffer = await file.arrayBuffer();
    return new File([buffer], file.name || 'document', {
      type: file.type || 'application/octet-stream',
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    throw new ApiError(
      400,
      'Unable to read the selected file on this device. Please choose a local file or re-select it.',
    );
  }
}

export async function uploadDocument(file: File, title: string): Promise<{ document: OwnedDocument }> {
  const stableFile = await materializeFileForUpload(file);
  await ensureBackendAwake();

  const formData = new FormData();
  formData.append('file', stableFile, stableFile.name);
  if (title.trim()) {
    formData.append('title', title.trim());
  }
  try {
    return await requestJson('/api/documents', {
      method: 'POST',
      body: formData,
    });
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(
      0,
      'Could not reach the TrustVault upload server. Please check your connection and try again.',
    );
  }
}

export async function fetchDocumentDetail(documentId: string): Promise<DocumentDetailResponse> {
  return requestJson(`/api/documents/${encodeURIComponent(documentId)}`);
}

export async function fetchDocumentPreviewBlob(documentId: string): Promise<{
  blob: Blob;
  contentType: string;
}> {
  const res = await fetch(apiUrl(`/api/documents/${encodeURIComponent(documentId)}/view`), {
    method: 'GET',
    headers: buildHeaders(),
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error || 'Access denied', data.reason);
  }
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const blob = await res.blob();
  return { blob, contentType };
}

export async function downloadDocumentFile(documentId: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/documents/${encodeURIComponent(documentId)}/download`), {
    method: 'GET',
    headers: buildHeaders(),
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error || 'Download denied', data.reason);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function deleteDocument(documentId: string): Promise<void> {
  await requestJson(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE',
  });
}

export async function fetchDocumentShares(documentId: string): Promise<{ shares: ShareItem[] }> {
  return requestJson(`/api/documents/${encodeURIComponent(documentId)}/shares`);
}

export async function grantDocumentShare(
  documentId: string,
  email: string,
  permission: SharePermission,
): Promise<{ share: ShareItem; shareToken: string; directUrl: string }> {
  return requestJson(`/api/documents/${encodeURIComponent(documentId)}/shares`, {
    method: 'POST',
    body: JSON.stringify({ email, permission }),
  });
}

export async function updateDocumentShare(
  documentId: string,
  recipientUserId: string,
  permission: SharePermission,
): Promise<{ share: ShareItem }> {
  return requestJson(
    `/api/documents/${encodeURIComponent(documentId)}/shares/${encodeURIComponent(recipientUserId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ permission }),
    },
  );
}

export async function revokeDocumentShare(documentId: string, recipientUserId: string): Promise<void> {
  await requestJson(
    `/api/documents/${encodeURIComponent(documentId)}/shares/${encodeURIComponent(recipientUserId)}`,
    {
      method: 'DELETE',
    },
  );
}

export async function fetchAuditTrail(params?: {
  action?: string;
  outcome?: 'ALLOW' | 'DENY';
  documentId?: string;
  limit?: number;
}): Promise<{ entries: AuditEntry[]; scope: 'workspace' | 'owner' }> {
  const qs = new URLSearchParams();
  if (params?.action) qs.set('action', params.action);
  if (params?.outcome) qs.set('outcome', params.outcome);
  if (params?.documentId) qs.set('documentId', params.documentId);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson(`/api/audit${suffix}`);
}

export async function verifyAuditChainApi(): Promise<ChainVerification> {
  return requestJson('/api/audit/verify');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return iso;
  }
}
