// Typed fetch wrapper.
// * The access token lives in memory only; the refresh token is an httpOnly
//   cookie the browser sends to /api/auth/refresh.
// * A 401 triggers one silent refresh (shared by concurrent requests), then the
//   request is retried once.
// * Errors are thrown as ApiError with the server's stable `code`.
// * Android app: there is no same-origin cookie, so the refresh token is kept
//   in the app's private storage and sent in the body (X-FoundBack-Client: native).

import { WEB_URL, isNative, shareTextFile, storeGet, storeSet } from '../native/platform';

const BASE = isNative
  ? ((import.meta.env.VITE_API_URL as string | undefined) || WEB_URL).replace(/\/$/, '')
  : ((import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '');

/** Absolute URL for an API path, e.g. locally stored images ("/api/files/…"). */
export const apiUrl = (path: string) => (path.startsWith('/api/') ? `${BASE}${path}` : path);

const REFRESH_KEY = 'fb_refresh';
let nativeRefresh: string | null | undefined; // undefined = not loaded yet
async function getNativeRefresh() {
  if (nativeRefresh === undefined) nativeRefresh = await storeGet(REFRESH_KEY);
  return nativeRefresh;
}
async function setNativeRefresh(token: string | null) {
  nativeRefresh = token;
  await storeSet(REFRESH_KEY, token);
}
/** Native app: is a session stored on this device? */
export const hasStoredSession = async () => Boolean(await getNativeRefresh());

/** Keep the refresh token the server returned (native app only). */
async function captureRefresh(path: string, data: unknown) {
  if (!isNative || !data || typeof data !== 'object') return;
  const token = (data as { refreshToken?: unknown }).refreshToken;
  if (typeof token === 'string') await setNativeRefresh(token);
  else if (path === '/auth/logout') await setNativeRefresh(null);
}

/** Locally stored files come back as "/api/files/…"; in the app they need the API host. */
function absolutizeFiles<T>(v: T): T {
  if (!isNative) return v;
  if (typeof v === 'string') return (v.startsWith('/api/files/') ? `${BASE}${v}` : v) as T;
  if (Array.isArray(v)) return v.map(absolutizeFiles) as T;
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) (v as Record<string, unknown>)[k] = absolutizeFiles((v as Record<string, unknown>)[k]);
  }
  return v;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = null;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};

let onSessionLost: (() => void) | null = null;
export const setSessionLostHandler = (fn: () => void) => {
  onSessionLost = fn;
};

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    if (!isNative) return fetch(`${BASE}/api/auth/refresh`, { method: 'POST', credentials: 'include' });
    const token = await getNativeRefresh();
    if (!token) return new Response(null, { status: 401 });
    return fetch(`${BASE}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-FoundBack-Client': 'native' },
      body: JSON.stringify({ refreshToken: token }),
    });
  })()
    .then(async (res) => {
      if (!res.ok) {
        if (isNative && res.status === 401) await setNativeRefresh(null);
        return false;
      }
      const body = await res.json();
      accessToken = body.accessToken;
      await captureRefresh('/auth/refresh', body);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

type Options = { method?: string; body?: unknown; signal?: AbortSignal; retry?: boolean };

export async function api<T = unknown>(path: string, { method = 'GET', body, signal, retry = true }: Options = {}): Promise<T> {
  // The native app's refresh token travels in the body of the auth calls.
  if (isNative && (path === '/auth/refresh' || path === '/auth/logout')) {
    const token = await getNativeRefresh();
    body = { ...((body as object | undefined) ?? {}), ...(token ? { refreshToken: token } : {}) };
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      signal,
      credentials: isNative ? 'omit' : 'include',
      headers: {
        ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(isNative ? { 'X-FoundBack-Client': 'native' } : {}),
      },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Network error');
  }

  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refresh()) return api<T>(path, { method, body, signal, retry: false });
    accessToken = null;
    onSessionLost?.();
  }
  if (res.status === 204) {
    await captureRefresh(path, null);
    if (isNative && path === '/auth/logout') await setNativeRefresh(null);
    return undefined as T;
  }
  const data = await res.json().catch(() => ({}));
  if (isNative && !res.ok && path === '/auth/refresh') await setNativeRefresh(null);
  if (res.ok) await captureRefresh(path, data);
  if (!res.ok) {
    const e = data?.error ?? {};
    if (e.code === 'MAINTENANCE') window.dispatchEvent(new Event('fb:maintenance'));
    throw new ApiError(res.status, e.code ?? 'INTERNAL', e.message ?? 'Request failed', e.details);
  }
  return absolutizeFiles(data) as T;
}

/** Forget the session stored on this device (sign-out, account deleted). */
export async function clearStoredSession() {
  accessToken = null;
  if (isNative) await setNativeRefresh(null);
}

/** Build a multipart body: JSON `data` + files grouped by field name. */
export function formData(data: unknown, files: Record<string, File[]> = {}): FormData {
  const fd = new FormData();
  fd.append('data', JSON.stringify(data));
  for (const [field, list] of Object.entries(files)) for (const f of list) fd.append(field, f, f.name);
  return fd;
}

/** Download a JSON endpoint as a file (used for "Download my data"). */
export async function downloadJson(path: string, filename: string) {
  const data = await api(path);
  if (isNative) {
    await shareTextFile(filename, JSON.stringify(data, null, 2));
    return;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
