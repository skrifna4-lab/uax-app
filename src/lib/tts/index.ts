import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { loadUaxState } from '../storage';
import { getBlob, getCacheData, putBlob, setCache } from '../db/uax-db';
import { fetchVoicePack, getBackendVoices, isAuthenticated } from '../api';

export const VOZ_API_URL = 'https://voz.skrifna.uk/models/tts';
export const VOZ_CATALOG_URL = 'https://voz.skrifna.uk/api/data/admin';
const MAX_TTS_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1600;

const WELCOME_CACHE_FILE = 'uax-cache-welcome.mp3';
const WELCOME_META_KEY = 'uax_welcome_audio_meta_v1';
const AUDIO_DB_NAME = 'UaxAudioCacheDB';
const AUDIO_STORE = 'audios';

export interface VoiceOption {
  id: string;
  label: string;
}

export interface WelcomeAudioMeta {
  voice: string;
  message: string;
  audioUrl: string;
  sizeBytes: number;
  cachedAt: number;
}

export interface WelcomeSynthesisResult {
  ok: boolean;
  attemptsUsed: number;
  meta?: WelcomeAudioMeta;
  error?: string;
}

export const VOZ_CATALOG: VoiceOption[] = [
  { id: 'none', label: 'Sin voz (Desactivado)' },
  { id: 'kumanta', label: 'Kumanta (Recomendada)' },
  { id: 'ultron', label: 'Ultron' },
  { id: 'comic', label: 'Comic' },
  { id: 'rubi', label: 'Rubí' },
];

export async function isVoiceFeatureEnabled(explicitVoice?: string): Promise<boolean> {
  const state = await loadUaxState();
  if (state.profile.voiceEnabled === false) return false;
  const candidate = (explicitVoice || state.profile.voice || 'kumanta').trim().toLowerCase();
  return candidate !== 'none' && candidate !== 'off' && candidate !== 'disabled';
}

export interface VoicePackManifest {
  voiceId: string;
  formato: 'opus' | 'mp3';
  mimeType: string;
  totalClips: number;
  totalAudioBytes: number;
  syncedAt: number;
  piezasFijas: Array<{ categoria: string; clave: string; blobId: string; texto: string }>;
  cursos: Array<{ cursoKey: string; nombreOficial: string; blobId: string; texto: string }>;
  salones: Array<{ salonKey: string; salonLabel: string; pabellon: string; blobId: string; texto: string }>;
}

export function buildWelcomeMessage(firstName: string): string {
  const cleanName = firstName.trim() || 'Joseph Anthony';
  return `Bienvenido, ${cleanName}. Es un gusto acompañarte desde hoy. Ahora tu horario, tus notas y tus tareas están en un solo lugar, y yo estaré pendiente de todo.`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/=+$/, '');
  return Math.floor((clean.length * 3) / 4);
}

function openAudioDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUDIO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeAudioToIndexedDB(id: string, base64: string, meta: WelcomeAudioMeta): Promise<void> {
  try {
    const db = await openAudioDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).put({ id, base64, meta });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignorar
  }
}

async function readAudioFromIndexedDB(id: string): Promise<{ base64: string; meta?: WelcomeAudioMeta } | null> {
  try {
    const db = await openAudioDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).get(id);
      req.onsuccess = () =>
        resolve((req.result as { base64: string; meta?: WelcomeAudioMeta } | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getWelcomeAudioMeta(): Promise<WelcomeAudioMeta | null> {
  try {
    const { value } = await Preferences.get({ key: WELCOME_META_KEY });
    if (value) return JSON.parse(value) as WelcomeAudioMeta;
  } catch {
    // Fallback web
  }
  try {
    const raw = window.localStorage.getItem(WELCOME_META_KEY);
    if (raw) return JSON.parse(raw) as WelcomeAudioMeta;
  } catch {
    // Ignorar
  }
  const dbRecord = await readAudioFromIndexedDB('welcome');
  return dbRecord?.meta ?? null;
}

async function saveWelcomeAudioMeta(meta: WelcomeAudioMeta): Promise<void> {
  const raw = JSON.stringify(meta);
  try {
    await Preferences.set({ key: WELCOME_META_KEY, value: raw });
  } catch {
    // Ignorar
  }
  try {
    window.localStorage.setItem(WELCOME_META_KEY, raw);
  } catch {
    // Ignorar
  }
}

async function saveWelcomeAudioOffline(base64: string, meta: WelcomeAudioMeta): Promise<void> {
  const cleanB64 = base64.replace(/^data:[^;]+;base64,/, '');
  await saveWelcomeAudioMeta(meta);
  await writeAudioToIndexedDB('welcome', cleanB64, meta);

  try {
    await putBlob({
      id: 'audio:welcome',
      category: 'tts',
      mimeType: 'audio/mpeg',
      data: cleanB64,
      sizeBytes: meta.sizeBytes,
      meta: { ...meta },
    });
  } catch {
    // Fallback ya persistido en UaxAudioCacheDB
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.writeFile({
        path: WELCOME_CACHE_FILE,
        data: cleanB64,
        directory: Directory.Data,
      });
    } catch {
      // IndexedDB respalda el caché si Filesystem falla
    }
  }
}

async function loadWelcomeAudioBase64(): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readFile({
        path: WELCOME_CACHE_FILE,
        directory: Directory.Data,
      });
      if (typeof res.data === 'string' && res.data.length > 100) {
        return res.data.replace(/^data:[^;]+;base64,/, '');
      }
    } catch {
      // Fallback a IndexedDB
    }
  }

  try {
    const uaxBlob = await getBlob('audio:welcome');
    if (typeof uaxBlob?.data === 'string' && uaxBlob.data.length > 100) {
      return uaxBlob.data.replace(/^data:[^;]+;base64,/, '');
    }
  } catch {
    // Fallback a UaxAudioCacheDB legacy
  }

  const dbRec = await readAudioFromIndexedDB('welcome');
  if (dbRec?.base64 && dbRec.base64.length > 100) {
    return dbRec.base64.replace(/^data:[^;]+;base64,/, '');
  }
  return null;
}

export async function fetchAvailableVoices(): Promise<VoiceOption[]> {
  try {
    const backendVoices = await getBackendVoices();
    if (backendVoices.length > 0) {
      return backendVoices.map((v) => ({
        id: v.id,
        label: v.es_default ? `${v.nombre_visible} (Recomendada)` : v.nombre_visible,
      }));
    }
  } catch {
    // Probar endpoint directo voz.skrifna.uk si backend no responde
  }

  try {
    let data: { voces?: Record<string, string> } | null = null;
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({ url: VOZ_CATALOG_URL });
      if (res.status >= 200 && res.status < 300) {
        data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
    } else {
      const res = await fetch(VOZ_CATALOG_URL);
      if (res.ok) data = await res.json();
    }

    if (data?.voces && typeof data.voces === 'object') {
      const merged = new Map<string, VoiceOption>();
      for (const opt of VOZ_CATALOG) {
        merged.set(opt.id, opt);
      }
      for (const id of Object.keys(data.voces)) {
        if (!merged.has(id) && VOZ_CATALOG.some((v) => v.id === id)) {
          merged.set(id, { id, label: id });
        }
      }
      return Array.from(merged.values());
    }
  } catch {
    // Usar catálogo local si está sin internet
  }
  return VOZ_CATALOG;
}

async function sendTtsBody(payload: Record<string, string>): Promise<{ audio?: string; texto?: string }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: VOZ_API_URL,
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://voz.skrifna.uk/',
      },
      data: payload,
      connectTimeout: 20000,
      readTimeout: 45000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    return typeof res.data === 'string' ? JSON.parse(res.data) : (res.data ?? {});
  }

  const resp = await fetch(VOZ_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return (await resp.json()) as { audio?: string; texto?: string };
}

async function postTtsApi(msg: string, voice: string): Promise<{ audio?: string; texto?: string }> {
  const cleanVoice = voice || 'kumanta';
  const cleanMsg = msg.trim();
  const primary = await sendTtsBody({ v: cleanVoice, msg: cleanMsg }).catch(() => null);
  if (primary?.audio) return primary;
  return sendTtsBody({ u: 'admin', m: 'eco', v: cleanVoice, msg: cleanMsg });
}

async function downloadAudioBase64(audioUrl: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url: audioUrl,
      responseType: 'blob',
      connectTimeout: 20000,
      readTimeout: 45000,
    });
    if (res.status < 200 || res.status >= 300 || typeof res.data !== 'string' || res.data.length < 100) {
      throw new Error(`Error descargando audio (${res.status})`);
    }
    return res.data.replace(/^data:[^;]+;base64,/, '');
  }

  const resp = await fetch(audioUrl);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} descargando audio`);
  }
  const buf = await resp.arrayBuffer();
  return arrayBufferToBase64(buf);
}

export async function synthesizeVozWithRetry(
  msg: string,
  voice: string,
  onAttempt?: (attempt: number, maxAttempts: number, statusText: string) => void
): Promise<{ base64: string; audioUrl: string; sizeBytes: number; attemptsUsed: number }> {
  let lastError = 'No se pudo sintetizar la voz';

  for (let attempt = 1; attempt <= MAX_TTS_ATTEMPTS; attempt++) {
    onAttempt?.(attempt, MAX_TTS_ATTEMPTS, `Generando voz (${attempt}/${MAX_TTS_ATTEMPTS})...`);
    try {
      const data = await postTtsApi(msg, voice);
      const texto = String(data.texto ?? '');
      const audioUrl = String(data.audio ?? '');

      if (!audioUrl || texto.includes('❌ Error')) {
        lastError = texto || 'El servidor no devolvió URL de audio';
        if (attempt < MAX_TTS_ATTEMPTS) {
          onAttempt?.(attempt, MAX_TTS_ATTEMPTS, `Reintentando (${attempt}/${MAX_TTS_ATTEMPTS})...`);
          await waitMs(RETRY_DELAY_MS);
          continue;
        }
        throw new Error(lastError);
      }

      onAttempt?.(attempt, MAX_TTS_ATTEMPTS, 'Descargando audio MP3 para caché offline...');
      const base64 = await downloadAudioBase64(audioUrl);
      return {
        base64,
        audioUrl,
        sizeBytes: estimateBase64Bytes(base64),
        attemptsUsed: attempt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < MAX_TTS_ATTEMPTS) {
        await waitMs(RETRY_DELAY_MS);
      }
    }
  }

  throw new Error(lastError);
}

let currentAudioEl: HTMLAudioElement | null = null;

function playBase64Audio(base64: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (currentAudioEl) {
        currentAudioEl.pause();
        currentAudioEl = null;
      }
      const audio = new Audio(`data:audio/mpeg;base64,${base64}`);
      currentAudioEl = audio;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => resolve(true)).catch(() => resolve(false));
      } else {
        resolve(true);
      }
    } catch {
      resolve(false);
    }
  });
}

export async function generateAndCacheWelcomeVoice(
  firstName: string,
  voice: string,
  onAttempt?: (attempt: number, maxAttempts: number, statusText: string) => void
): Promise<WelcomeSynthesisResult> {
  if (!(await isVoiceFeatureEnabled(voice))) {
    return {
      ok: true,
      attemptsUsed: 0,
    };
  }
  const message = buildWelcomeMessage(firstName);
  let attemptsUsed = 0;

  try {
    const result = await synthesizeVozWithRetry(message, voice, (attempt, max, label) => {
      attemptsUsed = attempt;
      onAttempt?.(attempt, max, label);
    });

    const meta: WelcomeAudioMeta = {
      voice,
      message,
      audioUrl: result.audioUrl,
      sizeBytes: result.sizeBytes,
      cachedAt: Date.now(),
    };

    await saveWelcomeAudioOffline(result.base64, meta);
    return {
      ok: true,
      attemptsUsed: result.attemptsUsed,
      meta,
    };
  } catch (err) {
    return {
      ok: false,
      attemptsUsed: attemptsUsed || MAX_TTS_ATTEMPTS,
      error: err instanceof Error ? err.message : 'Error al generar voz de bienvenida',
    };
  }
}

export async function playCachedWelcomeVoice(): Promise<boolean> {
  if (!(await isVoiceFeatureEnabled())) return false;
  const base64 = await loadWelcomeAudioBase64();
  if (base64) {
    return playBase64Audio(base64);
  }
  return false;
}

export async function speakSpanish(text: string, preferredVoice?: string): Promise<boolean> {
  if (!(await isVoiceFeatureEnabled(preferredVoice))) return false;
  const state = await loadUaxState();
  const voice = preferredVoice || state.profile.voice || 'kumanta';

  try {
    const res = await synthesizeVozWithRetry(text, voice);
    return await playBase64Audio(res.base64);
  } catch {
    return await playCachedWelcomeVoice();
  }
}

function playDataAudio(base64: string, mimeType: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (currentAudioEl) {
        currentAudioEl.pause();
        currentAudioEl = null;
      }
      const clean = base64.replace(/^data:[^;]+;base64,/, '');
      const audio = new Audio(`data:${mimeType};base64,${clean}`);
      currentAudioEl = audio;
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.catch(() => resolve(false));
      }
    } catch {
      resolve(false);
    }
  });
}

export async function syncVoicePackOffline(
  preferredVoice?: string,
  options?: { force?: boolean }
): Promise<VoicePackManifest | null> {
  if (!(await isAuthenticated())) return null;
  if (!(await isVoiceFeatureEnabled(preferredVoice))) return null;
  const state = await loadUaxState();
  const voiceId = preferredVoice || state.profile.voice || 'kumanta';

  if (!options?.force) {
    const existing = await getCacheData<VoicePackManifest>('tts:pack:manifest', { allowExpired: true });
    if (
      existing &&
      existing.voiceId === voiceId &&
      existing.piezasFijas.length >= 9 &&
      existing.cursos.length > 0 &&
      Date.now() - existing.syncedAt < 12 * 60 * 60 * 1000
    ) {
      return existing;
    }
  }

  try {
    const pack = await fetchVoicePack({
      voiceId,
      formato: 'opus',
      inline: true,
      incluirPiezasFijas: true,
      incluirSalones: true,
      generarFaltantes: true,
    });

    const mimeType = pack.mimeType || 'audio/ogg; codecs=opus';
    const piezasFijas: VoicePackManifest['piezasFijas'] = [];
    const cursos: VoicePackManifest['cursos'] = [];
    const salones: VoicePackManifest['salones'] = [];

    for (const piece of pack.piezasFijas ?? []) {
      const blobId = `tts_pack:${pack.voiceId}:${piece.categoria}:${piece.clave}`;
      if (piece.audioBase64) {
        await putBlob({
          id: blobId,
          category: 'tts',
          mimeType,
          data: piece.audioBase64,
          sizeBytes: piece.sizeBytes,
          meta: { categoria: piece.categoria, clave: piece.clave, texto: piece.texto },
        });
      }
      piezasFijas.push({
        categoria: piece.categoria,
        clave: piece.clave,
        blobId,
        texto: piece.texto,
      });
    }

    for (const course of pack.cursos ?? []) {
      const blobId = `tts_pack:${pack.voiceId}:curso:${course.cursoKey}`;
      if (course.audioBase64) {
        await putBlob({
          id: blobId,
          category: 'tts',
          mimeType,
          data: course.audioBase64,
          sizeBytes: course.sizeBytes,
          meta: { cursoKey: course.cursoKey, nombreOficial: course.nombreOficial, texto: course.texto },
        });
      }
      cursos.push({
        cursoKey: course.cursoKey,
        nombreOficial: course.nombreOficial,
        blobId,
        texto: course.texto,
      });
    }

    for (const salon of pack.salones ?? []) {
      if (!salon.url && !salon.audioBase64) continue;
      const blobId = `tts_pack:${pack.voiceId}:salon:${salon.salonKey}`;
      if (salon.audioBase64) {
        await putBlob({
          id: blobId,
          category: 'tts',
          mimeType,
          data: salon.audioBase64,
          sizeBytes: salon.sizeBytes,
          meta: { salonKey: salon.salonKey, salonLabel: salon.salonLabel, texto: salon.texto },
        });
      }
      salones.push({
        salonKey: salon.salonKey,
        salonLabel: salon.salonLabel,
        pabellon: salon.pabellon,
        blobId,
        texto: salon.texto,
      });
    }

    const manifest: VoicePackManifest = {
      voiceId: pack.voiceId,
      formato: pack.formato,
      mimeType,
      totalClips: pack.totalClips,
      totalAudioBytes: pack.totalAudioBytes,
      syncedAt: Date.now(),
      piezasFijas,
      cursos,
      salones,
    };

    await setCache('tts:pack:manifest', manifest, { namespace: 'tts' });
    return manifest;
  } catch {
    return null;
  }
}

export async function getVoicePackManifest(): Promise<VoicePackManifest | null> {
  return getCacheData<VoicePackManifest>('tts:pack:manifest', { allowExpired: true });
}

export async function playCachedOpusClip(blobId: string): Promise<boolean> {
  const rec = await getBlob(blobId);
  if (!rec || typeof rec.data !== 'string' || !rec.data) return false;
  return playDataAudio(rec.data, rec.mimeType || 'audio/ogg; codecs=opus');
}

function resolveScheduleBlockKey(start24?: string, end24?: string): string {
  const s = (start24 || '').slice(0, 2);
  const e = (end24 || '').slice(0, 2);
  if (s && e) {
    const candidate = `${s}_${e}`;
    if (['07_09', '09_11', '11_13', '14_16', '16_18', '18_20', '20_22'].includes(candidate)) {
      return candidate;
    }
  }
  const h = Number.parseInt(s, 10);
  if (!Number.isNaN(h)) {
    if (h >= 6 && h < 9) return '07_09';
    if (h >= 9 && h < 11) return '09_11';
    if (h >= 11 && h < 14) return '11_13';
    if (h >= 14 && h < 16) return '14_16';
    if (h >= 16 && h < 18) return '16_18';
    if (h >= 18 && h < 20) return '18_20';
    if (h >= 20 && h <= 23) return '20_22';
  }
  return '';
}

function normalizeMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function playNextClassFromPack(
  input?:
    | string
    | {
        courseName?: string;
        start24?: string;
        end24?: string;
        room?: string;
        salonKey?: string;
        fallbackText?: string;
      },
  legacyFallbackText?: string
): Promise<boolean> {
  if (!(await isVoiceFeatureEnabled())) return false;
  const opts =
    typeof input === 'string'
      ? { courseName: input, fallbackText: legacyFallbackText }
      : input ?? { fallbackText: legacyFallbackText };

  try {
    const manifest = await getVoicePackManifest();
    if (manifest) {
      const blockKey = resolveScheduleBlockKey(opts.start24, opts.end24);
      const introPiece =
        (blockKey
          ? manifest.piezasFijas.find((p) => p.categoria === 'horario_bloque' && p.clave === blockKey)
          : undefined) ||
        manifest.piezasFijas.find((p) => p.clave === 'siguiente_clase') ||
        manifest.piezasFijas.find((p) => p.clave === 'en_15_min');

      const targetNorm = opts.courseName ? normalizeMatch(opts.courseName) : '';
      const courseClip = targetNorm
        ? manifest.cursos.find(
            (c) =>
              normalizeMatch(c.nombreOficial).includes(targetNorm) ||
              targetNorm.includes(normalizeMatch(c.nombreOficial)) ||
              normalizeMatch(c.cursoKey).includes(targetNorm)
          )
        : undefined;

      const salonNorm = opts.salonKey
        ? normalizeMatch(opts.salonKey)
        : opts.room
          ? normalizeMatch(opts.room)
          : '';
      const salonClip =
        salonNorm && Array.isArray(manifest.salones)
          ? manifest.salones.find(
              (s) =>
                normalizeMatch(s.salonKey) === salonNorm ||
                normalizeMatch(s.salonLabel) === salonNorm
            )
          : undefined;

      const sequence = [introPiece?.blobId, courseClip?.blobId, salonClip?.blobId].filter(
        (id): id is string => Boolean(id)
      );

      if (sequence.length > 0) {
        let playedAny = false;
        for (const blobId of sequence) {
          const ok = await playCachedOpusClip(blobId);
          if (ok) playedAny = true;
        }
        if (playedAny) return true;
      }
    }
  } catch {
    // Caer a síntesis directa
  }

  if (opts.fallbackText) {
    return speakSpanish(opts.fallbackText);
  }
  return playCachedWelcomeVoice();
}

export async function speakMyCoursesFromPack(): Promise<boolean> {
  if (!(await isVoiceFeatureEnabled())) return false;
  try {
    let manifest = await getVoicePackManifest();
    if (!manifest) {
      manifest = await syncVoicePackOffline();
    }
    if (manifest && manifest.cursos.length > 0) {
      let any = false;
      for (const c of manifest.cursos) {
        const ok = await playCachedOpusClip(c.blobId);
        if (ok) any = true;
      }
      if (any) return true;
    }
  } catch {
    // Fallback
  }
  return playCachedWelcomeVoice();
}
