import { InAppBrowser } from '@capgo/capacitor-inappbrowser';

export interface CapturedCookie {
  name: string;
  value: string;
  domain: string;
  sourceUrl: string;
  source: 'native' | 'dom';
  capturedAt: number;
}

export interface CapturedCookieJar {
  cookies: CapturedCookie[];
  cookieMap: Record<string, string>;
  cookieHeader: string;
  queriedUrls: string[];
  rawByUrl: Record<string, unknown>;
  count: number;
}

export interface CollectPlatformCookiesOptions {
  baseUrls: string[];
  redirectUrls?: string[];
  allowedHostSuffix: string;
  domCookieString?: string;
  domUrl?: string;
}

export function parseCookieString(cookieStr: string): Array<{ name: string; value: string }> {
  if (!cookieStr || typeof cookieStr !== 'string') return [];
  const pairs: Array<{ name: string; value: string }> = [];
  for (const part of cookieStr.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (name) {
      pairs.push({ name, value });
    }
  }
  return pairs;
}

export function extractPairsFromPluginResult(raw: unknown): Array<{ name: string; value: string }> {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return parseCookieString(raw);
  }
  if (typeof raw !== 'object') return [];

  if (Array.isArray(raw)) {
    const pairs: Array<{ name: string; value: string }> = [];
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const name = typeof obj.name === 'string' ? obj.name.trim() : '';
        const value = obj.value !== undefined && obj.value !== null ? String(obj.value) : '';
        if (name) pairs.push({ name, value });
      }
    }
    return pairs;
  }

  const rec = raw as Record<string, unknown>;
  if (Array.isArray(rec.cookies)) {
    return extractPairsFromPluginResult(rec.cookies);
  }

  const pairs: Array<{ name: string; value: string }> = [];
  for (const [k, v] of Object.entries(rec)) {
    const key = k.trim();
    if (!key) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      pairs.push({ name: key, value: String(v) });
    }
  }
  return pairs;
}

function addCandidateUrl(set: Set<string>, rawUrl: string, allowedHostSuffix: string) {
  if (!rawUrl || rawUrl === 'about:blank') return;
  const clean = rawUrl.split('#')[0].trim();
  if (!clean) return;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    const host = parsed.hostname.toLowerCase();
    const suffix = allowedHostSuffix.toLowerCase();
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      set.add(`${parsed.origin}/`);
      set.add(clean);
    }
  } catch {
    // URL inválida
  }
}

function getHostnameSafe(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function upsertCookie(map: Map<string, CapturedCookie>, incoming: CapturedCookie) {
  const existing = map.get(incoming.name);
  if (!existing) {
    map.set(incoming.name, incoming);
    return;
  }
  if (existing.source === 'native' && existing.value !== '' && incoming.source === 'dom') {
    return;
  }
  if (incoming.source === 'native' && incoming.value !== '') {
    map.set(incoming.name, incoming);
    return;
  }
  if (existing.value === '' && incoming.value !== '') {
    map.set(incoming.name, incoming);
  }
}

export async function collectAllPlatformCookies(
  options: CollectPlatformCookiesOptions
): Promise<CapturedCookieJar> {
  const urlSet = new Set<string>();
  for (const url of options.baseUrls) {
    addCandidateUrl(urlSet, url, options.allowedHostSuffix);
  }
  for (const url of options.redirectUrls ?? []) {
    addCandidateUrl(urlSet, url, options.allowedHostSuffix);
  }

  const queriedUrls = Array.from(urlSet);
  const rawByUrl: Record<string, unknown> = {};
  const deduped = new Map<string, CapturedCookie>();
  const now = Date.now();

  for (const url of queriedUrls) {
    try {
      const raw = (await InAppBrowser.getCookies({ url } as never)) as unknown;
      rawByUrl[url] = raw ?? {};
      const domain = getHostnameSafe(url);
      for (const pair of extractPairsFromPluginResult(raw)) {
        upsertCookie(deduped, {
          name: pair.name,
          value: pair.value,
          domain,
          sourceUrl: url,
          source: 'native',
          capturedAt: now,
        });
      }
    } catch {
      // Continuar con el resto de rutas aunque una falle
    }
  }

  if (options.domCookieString) {
    const domUrl = options.domUrl || queriedUrls[0] || '';
    const domain = getHostnameSafe(domUrl);
    for (const pair of parseCookieString(options.domCookieString)) {
      upsertCookie(deduped, {
        name: pair.name,
        value: pair.value,
        domain,
        sourceUrl: domUrl,
        source: 'dom',
        capturedAt: now,
      });
    }
  }

  const cookies = Array.from(deduped.values()).sort((a, b) => a.name.localeCompare(b.name));
  const cookieMap: Record<string, string> = {};
  for (const cookie of cookies) {
    cookieMap[cookie.name] = cookie.value;
  }
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

  return {
    cookies,
    cookieMap,
    cookieHeader,
    queriedUrls,
    rawByUrl,
    count: cookies.length,
  };
}
