import { Preferences } from '@capacitor/preferences';
import {
  deleteCookieRecord,
  getCookieRecord,
  putCookieRecord,
} from '../db/uax-db';
import {
  extractPairsFromPluginResult,
  parseCookieString,
  type CapturedCookie,
} from './cookie-collector';

export interface RedirectTraceEntry {
  time: string;
  phase: string;
  location: string;
  url: string;
}

export interface MoodleCapturedSession {
  id: 'moodle';
  MoodleSessionAVPregrado: string;
  nombre: string;
  userId: string;
  dominio: string;
  lastUrl: string;
  redirectTrace: RedirectTraceEntry[];
  cookiesExtra: Record<string, unknown>;
  cookies?: CapturedCookie[];
  cookieMap?: Record<string, string>;
  cookieHeader?: string;
  cookieCount?: number;
  queriedUrls?: string[];
  guardadoEn: number;
}

export interface ErpCapturedSession {
  id: 'erp';
  codigo: string;
  PHPSESSID: string;
  allCookiesSummary: string;
  dominio: string;
  lastUrl: string;
  redirectTrace: RedirectTraceEntry[];
  cookiesExtra: Record<string, unknown>;
  cookies?: CapturedCookie[];
  cookieMap?: Record<string, string>;
  cookieHeader?: string;
  cookieCount?: number;
  queriedUrls?: string[];
  guardadoEn: number;
}

const MOODLE_PREF_KEY = 'uax_moodle_session_v1';
const ERP_PREF_KEY = 'uax_erp_session_v1';
const LEGACY_DB_NAME = 'MoodleCredsDB';
const LEGACY_STORE_NAME = 'credenciales';

function openLegacyCredsDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LEGACY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.createObjectStore(LEGACY_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function normalizeSessionCookies<T extends MoodleCapturedSession | ErpCapturedSession>(session: T): T {
  const hasNormalized =
    Array.isArray(session.cookies) &&
    session.cookies.length > 0 &&
    session.cookieMap &&
    typeof session.cookieHeader === 'string';

  if (hasNormalized) {
    return {
      ...session,
      cookieCount: session.cookieCount ?? session.cookies!.length,
    };
  }

  const map = new Map<string, CapturedCookie>();
  const now = session.guardadoEn || Date.now();
  const domain = session.dominio || '';
  const sourceUrl = session.lastUrl || `https://${domain}/`;

  if (Array.isArray(session.cookies)) {
    for (const c of session.cookies) {
      if (c?.name) map.set(c.name, c);
    }
  }

  if (session.cookiesExtra && typeof session.cookiesExtra === 'object') {
    for (const [keyOrUrl, val] of Object.entries(session.cookiesExtra)) {
      if (keyOrUrl.startsWith('http')) {
        for (const pair of extractPairsFromPluginResult(val)) {
          if (!map.has(pair.name)) {
            map.set(pair.name, {
              name: pair.name,
              value: pair.value,
              domain,
              sourceUrl: keyOrUrl,
              source: 'native',
              capturedAt: now,
            });
          }
        }
      } else if (typeof val === 'string') {
        if (!map.has(keyOrUrl)) {
          map.set(keyOrUrl, {
            name: keyOrUrl,
            value: val,
            domain,
            sourceUrl,
            source: 'native',
            capturedAt: now,
          });
        }
      }
    }
    for (const pair of extractPairsFromPluginResult(session.cookiesExtra)) {
      if (!pair.name.startsWith('http') && !map.has(pair.name)) {
        map.set(pair.name, {
          name: pair.name,
          value: pair.value,
          domain,
          sourceUrl,
          source: 'native',
          capturedAt: now,
        });
      }
    }
  }

  if (session.id === 'moodle' && session.MoodleSessionAVPregrado && !map.has('MoodleSessionAVPregrado')) {
    map.set('MoodleSessionAVPregrado', {
      name: 'MoodleSessionAVPregrado',
      value: session.MoodleSessionAVPregrado,
      domain,
      sourceUrl,
      source: 'native',
      capturedAt: now,
    });
  }

  if (session.id === 'erp') {
    if (session.allCookiesSummary) {
      for (const pair of parseCookieString(session.allCookiesSummary)) {
        if (!map.has(pair.name)) {
          map.set(pair.name, {
            name: pair.name,
            value: pair.value,
            domain,
            sourceUrl,
            source: 'native',
            capturedAt: now,
          });
        }
      }
    }
    if (session.PHPSESSID && !map.has('PHPSESSID')) {
      map.set('PHPSESSID', {
        name: 'PHPSESSID',
        value: session.PHPSESSID,
        domain,
        sourceUrl,
        source: 'native',
        capturedAt: now,
      });
    }
  }

  const cookies = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  const cookieMap: Record<string, string> = {};
  for (const c of cookies) {
    cookieMap[c.name] = c.value;
  }
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

  return {
    ...session,
    cookies,
    cookieMap,
    cookieHeader,
    cookieCount: cookies.length,
  };
}

async function saveSessionGeneric<T extends MoodleCapturedSession | ErpCapturedSession>(
  prefKey: string,
  session: T
): Promise<void> {
  const normalized = normalizeSessionCookies(session);
  const serialized = JSON.stringify(normalized);

  try {
    await putCookieRecord({
      ...normalized,
      platform: normalized.id,
      updatedAt: normalized.guardadoEn || Date.now(),
    });
  } catch {
    // Fallback abajo si IndexedDB no está disponible
  }

  try {
    await Preferences.set({ key: prefKey, value: serialized });
  } catch {
    // Fallback web
  }

  try {
    window.localStorage.setItem(prefKey, serialized);
  } catch {
    // Ignorar
  }
}

async function loadSessionGeneric<T extends MoodleCapturedSession | ErpCapturedSession>(
  prefKey: string,
  id: 'moodle' | 'erp'
): Promise<T | null> {
  try {
    const dbRec = await getCookieRecord<T>(id);
    if (dbRec) return normalizeSessionCookies(dbRec);
  } catch {
    // Probar siguiente backend
  }

  let legacySession: T | null = null;

  try {
    const { value } = await Preferences.get({ key: prefKey });
    if (value) legacySession = JSON.parse(value) as T;
  } catch {
    // Probar siguiente backend
  }

  if (!legacySession) {
    try {
      const raw = window.localStorage.getItem(prefKey);
      if (raw) legacySession = JSON.parse(raw) as T;
    } catch {
      // Probar IndexedDB legacy
    }
  }

  if (!legacySession) {
    try {
      const db = await openLegacyCredsDB();
      legacySession = await new Promise<T | null>((resolve) => {
        const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
        const req = tx.objectStore(LEGACY_STORE_NAME).get(id);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
      });
    } catch {
      legacySession = null;
    }
  }

  if (!legacySession) return null;

  const normalized = normalizeSessionCookies(legacySession);
  try {
    await putCookieRecord({
      ...normalized,
      platform: normalized.id,
      updatedAt: normalized.guardadoEn || Date.now(),
    });
  } catch {
    // Ignorar si no se pudo migrar aún
  }
  return normalized;
}

async function clearSessionGeneric(prefKey: string, id: 'moodle' | 'erp'): Promise<void> {
  try {
    await deleteCookieRecord(id);
  } catch {
    // Ignorar
  }

  try {
    await Preferences.remove({ key: prefKey });
  } catch {
    // Ignorar
  }

  try {
    window.localStorage.removeItem(prefKey);
  } catch {
    // Ignorar
  }

  try {
    const db = await openLegacyCredsDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(LEGACY_STORE_NAME, 'readwrite');
      tx.objectStore(LEGACY_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignorar
  }
}

export const saveMoodleSession = (session: MoodleCapturedSession) =>
  saveSessionGeneric(MOODLE_PREF_KEY, session);
export const loadMoodleSession = () =>
  loadSessionGeneric<MoodleCapturedSession>(MOODLE_PREF_KEY, 'moodle');
export const clearMoodleSession = () => clearSessionGeneric(MOODLE_PREF_KEY, 'moodle');

export const saveErpSession = (session: ErpCapturedSession) =>
  saveSessionGeneric(ERP_PREF_KEY, session);
export const loadErpSession = () =>
  loadSessionGeneric<ErpCapturedSession>(ERP_PREF_KEY, 'erp');
export const clearErpSession = () => clearSessionGeneric(ERP_PREF_KEY, 'erp');
