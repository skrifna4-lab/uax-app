import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { getCache, setCache } from '../db/uax-db';

export const DEFAULT_UAX_API_BASE = 'https://uax.skrifna.uk';

const TOKEN_KEY = 'uax_auth_token_v1';
const TOKEN_EXP_KEY = 'uax_auth_token_exp_v1';
const API_BASE_KEY = 'uax_api_base_url_v1';

export class UaxApiError extends Error {
  status: number;
  code?: string;
  waitSeconds?: number;
  details?: unknown;

  constructor(
    message: string,
    status = 500,
    extra?: { code?: string; waitSeconds?: number; details?: unknown }
  ) {
    super(message);
    this.name = 'UaxApiError';
    this.status = status;
    this.code = extra?.code;
    this.waitSeconds = extra?.waitSeconds;
    this.details = extra?.details;
  }
}

async function readPref(key: string): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key });
    if (value !== null) return value;
  } catch {
    // Fallback web
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writePref(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {
    // Ignorar
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignorar
  }
}

async function removePref(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
  } catch {
    // Ignorar
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignorar
  }
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function getApiBaseUrl(): Promise<string> {
  const saved = await readPref(API_BASE_KEY);
  const clean = saved ? normalizeBaseUrl(saved) : '';
  if (!clean || clean === 'https://mine-pc.skrifna.uk' || clean === 'http://mine-pc.skrifna.uk') {
    if (clean) {
      await writePref(API_BASE_KEY, DEFAULT_UAX_API_BASE);
    }
    return DEFAULT_UAX_API_BASE;
  }
  return clean;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const normalized = normalizeBaseUrl(url) || DEFAULT_UAX_API_BASE;
  await writePref(API_BASE_KEY, normalized);
  return normalized;
}

export async function getAuthToken(): Promise<string | null> {
  const token = await readPref(TOKEN_KEY);
  return token && token.trim() ? token.trim() : null;
}

export async function getAuthTokenExpiration(): Promise<string | null> {
  return readPref(TOKEN_EXP_KEY);
}

export async function setAuthToken(token: string, expiresAt?: string): Promise<void> {
  await writePref(TOKEN_KEY, token.trim());
  if (expiresAt) {
    await writePref(TOKEN_EXP_KEY, expiresAt);
  }
}

export async function clearAuthToken(): Promise<void> {
  await removePref(TOKEN_KEY);
  await removePref(TOKEN_EXP_KEY);
}

export async function isAuthenticated(): Promise<boolean> {
  const token = await getAuthToken();
  return Boolean(token);
}

export interface UaxRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

export function isDeviceOffline(): boolean {
  if (typeof window !== 'undefined' && (window as any).__uaxOffline === true) {
    return true;
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function uaxRequest<T = any>(path: string, options?: UaxRequestOptions): Promise<T> {
  if (isDeviceOffline()) {
    throw new UaxApiError('Sin conexión a internet.', 0, { code: 'OFFLINE' });
  }
  const method = options?.method ?? 'GET';
  const baseUrl = await getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;
  const timeoutMs = options?.timeoutMs ?? 45000;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (options?.auth !== false) {
    const token = await getAuthToken();
    if (!token) {
      throw new UaxApiError('No hay sesión iniciada en UAX Backend.', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: options?.body,
      connectTimeout: 20000,
      readTimeout: timeoutMs,
    });

    let payload: any = res.data;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = { ok: false, error: payload || `HTTP ${res.status}` };
      }
    }

    if (res.status < 200 || res.status >= 300 || payload?.ok === false) {
      throw new UaxApiError(payload?.error || `HTTP ${res.status}`, res.status, {
        code: payload?.code,
        waitSeconds: payload?.waitSeconds,
        details: payload?.details,
      });
    }

    return payload as T;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller?.signal,
    });

    const text = await res.text();
    let payload: any = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { ok: false, error: text };
      }
    }

    if (!res.ok || payload?.ok === false) {
      throw new UaxApiError(payload?.error || `HTTP ${res.status}`, res.status, {
        code: payload?.code,
        waitSeconds: payload?.waitSeconds,
        details: payload?.details,
      });
    }

    return payload as T;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export async function hasCachedKey(key: string): Promise<boolean> {
  const rec = await getCache<unknown>(key, { allowExpired: true });
  return Boolean(rec && rec.data !== null && rec.data !== undefined);
}

const inflightGetMap = new Map<string, Promise<unknown>>();

function fetchAndCacheSingleFlight<T>(
  cacheKey: string,
  path: string,
  options: { namespace: string; ttlMs: number; timeoutMs?: number },
): Promise<T> {
  const existing = inflightGetMap.get(cacheKey) as Promise<T> | undefined;
  if (existing) return existing;

  const p = (async () => {
    const data = await uaxRequest<T>(path, {
      method: 'GET',
      timeoutMs: options.timeoutMs,
    });
    await setCache(cacheKey, data, {
      namespace: options.namespace,
      ttlMs: options.ttlMs,
    });
    return data;
  })().finally(() => {
    if (inflightGetMap.get(cacheKey) === p) {
      inflightGetMap.delete(cacheKey);
    }
  });

  inflightGetMap.set(cacheKey, p);
  return p;
}

export interface CachedGetResult<T> {
  data: T;
  fromCache: boolean;
  stale: boolean;
  refreshError?: {
    status: number;
    code?: string;
    message: string;
  };
}

function toRefreshErrorInfo(err: unknown): { status: number; code?: string; message: string } {
  if (err instanceof UaxApiError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  return {
    status: 0,
    message: err instanceof Error ? err.message : 'Error consultando el servidor',
  };
}

export async function uaxCachedGet<T>(
  cacheKey: string,
  path: string,
  options: {
    namespace: string;
    ttlMs: number;
    forceRefresh?: boolean;
    networkFirst?: boolean;
    timeoutMs?: number;
    staleWhileRevalidate?: boolean;
    onRevalidate?: (freshData: T) => void;
  }
): Promise<CachedGetResult<T>> {
  const isOffline = isDeviceOffline();

  if (isOffline) {
    const offlineRec = await getCache<T>(cacheKey, { allowExpired: true });
    if (offlineRec) {
      return { data: offlineRec.data, fromCache: true, stale: true };
    }
    throw new UaxApiError('Sin conexión a internet y sin respaldo local en este módulo.', 0, {
      code: 'OFFLINE',
    });
  }

  if (options.networkFirst) {
    try {
      const data = await fetchAndCacheSingleFlight<T>(cacheKey, path, options);
      return { data, fromCache: false, stale: false };
    } catch (err) {
      const backup = await getCache<T>(cacheKey, { allowExpired: true });
      if (backup) {
        return {
          data: backup.data,
          fromCache: true,
          stale: true,
          refreshError: toRefreshErrorInfo(err),
        };
      }
      throw err;
    }
  }

  if (!options.forceRefresh) {
    const fresh = await getCache<T>(cacheKey);
    if (fresh) {
      return { data: fresh.data, fromCache: true, stale: false };
    }

    const expired = await getCache<T>(cacheKey, { allowExpired: true });
    if (expired) {
      if (!isOffline && options.staleWhileRevalidate !== false) {
        void fetchAndCacheSingleFlight<T>(cacheKey, path, options)
          .then((freshData) => {
            options.onRevalidate?.(freshData);
          })
          .catch(() => {});
      }
      return { data: expired.data, fromCache: true, stale: true };
    }
  }

  try {
    const data = await fetchAndCacheSingleFlight<T>(cacheKey, path, options);
    return { data, fromCache: false, stale: false };
  } catch (err) {
    const stale = await getCache<T>(cacheKey, { allowExpired: true });
    if (stale) {
      return {
        data: stale.data,
        fromCache: true,
        stale: true,
        refreshError: toRefreshErrorInfo(err),
      };
    }
    throw err;
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const idx = raw.indexOf(',');
      resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
    };
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo PDF'));
    reader.readAsDataURL(file);
  });
}

export function formatDueDate(isoOrFormatted?: string | null): string {
  if (!isoOrFormatted) return 'Sin fecha límite';
  const trimmed = isoOrFormatted.trim();
  if (/(a\.m\.|p\.m\.)$/i.test(trimmed) || /^\d{1,2}-[a-z]{3}/i.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return d.toLocaleString('es-PE', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatRemainingBadge(
  remainingSec?: number | null,
  state?: string,
  deliveryLabel?: string
): string {
  if (state === 'submitted') return deliveryLabel === 'Calificado' ? 'Calificado ✓' : 'Entregado ✓';
  if (state === 'closed_overdue') return 'Vencido';
  if (state === 'draft') return 'Borrador';
  if (typeof remainingSec === 'number') {
    if (remainingSec <= 0) return 'Por vencer';
    const hrs = Math.floor(remainingSec / 3600);
    if (hrs < 24) return `${Math.max(1, hrs)}h restantes`;
    const days = Math.ceil(hrs / 24);
    return `${days} ${days === 1 ? 'Día' : 'Días'}`;
  }
  if (deliveryLabel) return deliveryLabel;
  return state === 'ready' ? 'No entregado' : 'Activa';
}

