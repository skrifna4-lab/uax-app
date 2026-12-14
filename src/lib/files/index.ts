import { Capacitor, registerPlugin } from '@capacitor/core';
import { getCache, setCache } from '../db/uax-db';
import {
  downloadAulaFileAuthenticated,
  downloadAulaWatchFileAuthenticated,
  type AulaFileDownloadResult,
} from '../api';

interface UaxFilesPluginInterface {
  saveFile(options: {
    base64: string;
    filename: string;
    mimeType?: string;
  }): Promise<{ ok: boolean; filename: string; sizeBytes: number; mimeType: string; localPath: string }>;
  hasLocalFile(options: {
    filename: string;
    includeBase64?: boolean;
  }): Promise<{
    exists: boolean;
    filename?: string;
    sizeBytes?: number;
    mimeType?: string;
    base64?: string;
  }>;
  openFile(options: {
    filename: string;
    mimeType?: string;
  }): Promise<{ ok: boolean; opened: boolean }>;
  shareFile(options: {
    filename: string;
    mimeType?: string;
    title?: string;
  }): Promise<{ ok: boolean; shared: boolean }>;
}

const UaxFilesNative = registerPlugin<UaxFilesPluginInterface>('UaxFiles');

const LOCAL_FILE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface DeviceFileState {
  exists: boolean;
  filename: string;
  mimeType: string;
  sizeBytes?: number;
  blobUrl?: string;
  savedToDevice?: boolean;
}

interface StoredWebFileRecord {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  base64: string;
}

export function sanitizeFileName(name: string): string {
  const cleaned = (name || 'archivo_uax')
    .trim()
    .split(/[\\/]/)
    .pop()!
    .replace(/[^A-Za-z0-9._-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'archivo_uax';
  return cleaned.slice(0, 150);
}

export function guessFileMimeType(name: string): string {
  const low = name.toLowerCase();
  if (low.endsWith('.pdf')) return 'application/pdf';
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  if (low.endsWith('.gif')) return 'image/gif';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.mp3')) return 'audio/mpeg';
  if (low.endsWith('.wav')) return 'audio/wav';
  if (low.endsWith('.ogg') || low.endsWith('.opus')) return 'audio/ogg';
  if (low.endsWith('.m4a')) return 'audio/mp4';
  if (low.endsWith('.mp4')) return 'video/mp4';
  if (low.endsWith('.webm')) return 'video/webm';
  if (low.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
  if (low.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (low.endsWith('.doc')) return 'application/msword';
  if (low.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (low.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (low.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (low.endsWith('.zip')) return 'application/zip';
  if (low.endsWith('.txt') || low.endsWith('.py') || low.endsWith('.json')) return 'text/plain';
  return 'application/octet-stream';
}

function base64ToBlobUrl(base64: string, mimeType: string): { blob: Blob; blobUrl: string } {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return { blob, blobUrl: URL.createObjectURL(blob) };
}

function blobUrlToBase64(blobUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    fetch(blobUrl)
      .then((r) => r.blob())
      .then((blob) => {
        const reader = new FileReader();
        reader.onload = () => {
          const raw = String(reader.result || '');
          const idx = raw.indexOf(',');
          resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
        };
        reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo'));
        reader.readAsDataURL(blob);
      })
      .catch(reject);
  });
}

export async function checkDeviceFile(
  filename: string,
  options?: { includePreview?: boolean }
): Promise<DeviceFileState> {
  const safeName = sanitizeFileName(filename);
  const fallbackMime = guessFileMimeType(safeName);

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await UaxFilesNative.hasLocalFile({
        filename: safeName,
        includeBase64: options?.includePreview !== false,
      });
      if (res.exists) {
        const mime = res.mimeType && res.mimeType !== '*/*' ? res.mimeType : fallbackMime;
        const blobUrl = res.base64 ? base64ToBlobUrl(res.base64, mime).blobUrl : undefined;
        return {
          exists: true,
          filename: res.filename || safeName,
          mimeType: mime,
          sizeBytes: res.sizeBytes,
          blobUrl,
          savedToDevice: true,
        };
      }
    } catch {
      // Fallback a caché IndexedDB si falla plugin nativo
    }
  }

  const cached = await getCache<StoredWebFileRecord>(`file:local:${safeName}`, {
    allowExpired: true,
  }).catch(() => null);
  if (cached?.data?.base64) {
    const mime = cached.data.mimeType || fallbackMime;
    const { blobUrl } = base64ToBlobUrl(cached.data.base64, mime);
    return {
      exists: true,
      filename: cached.data.filename || safeName,
      mimeType: mime,
      sizeBytes: cached.data.sizeBytes,
      blobUrl,
      savedToDevice: true,
    };
  }

  return {
    exists: false,
    filename: safeName,
    mimeType: fallbackMime,
  };
}

async function persistDownloadedFile(
  dl: AulaFileDownloadResult,
  safeName: string
): Promise<DeviceFileState & { sizeBytes: number; blobUrl: string; savedToDevice: boolean }> {
  const mime =
    dl.mimeType && dl.mimeType !== 'application/octet-stream'
      ? dl.mimeType
      : guessFileMimeType(safeName);

  const b64 = dl.base64 || (await blobUrlToBase64(dl.blobUrl));
  let savedToDevice = false;

  if (Capacitor.isNativePlatform()) {
    await UaxFilesNative.saveFile({
      base64: b64,
      filename: safeName,
      mimeType: mime,
    });
    savedToDevice = true;
  }

  // Guardar también en IndexedDB (hasta 10 MB) para vista previa instantánea offline
  if (dl.sizeBytes <= 10 * 1024 * 1024) {
    await setCache<StoredWebFileRecord>(
      `file:local:${safeName}`,
      {
        filename: safeName,
        mimeType: mime,
        sizeBytes: dl.sizeBytes,
        base64: b64,
      },
      { namespace: 'files', ttlMs: LOCAL_FILE_TTL_MS }
    ).catch(() => {});
    savedToDevice = true;
  }

  return {
    exists: true,
    filename: safeName,
    mimeType: mime,
    sizeBytes: dl.sizeBytes,
    blobUrl: dl.blobUrl,
    savedToDevice,
  };
}

export async function downloadAndStoreDeviceFile(
  fileUrl: string,
  filename: string
): Promise<DeviceFileState & { sizeBytes: number; blobUrl: string; savedToDevice: boolean }> {
  const safeName = sanitizeFileName(filename);
  const dl = await downloadAulaFileAuthenticated(fileUrl, safeName);
  return persistDownloadedFile(dl, safeName);
}

export async function downloadAndStoreWatchFile(
  watchId: string,
  filename: string
): Promise<DeviceFileState & { sizeBytes: number; blobUrl: string; savedToDevice: boolean }> {
  const safeName = sanitizeFileName(filename);
  const dl = await downloadAulaWatchFileAuthenticated(watchId, safeName);
  return persistDownloadedFile(dl, safeName);
}

function triggerBrowserDownload(blobUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function openDeviceFile(
  filename: string,
  mimeType: string,
  blobUrl?: string
): Promise<void> {
  const safeName = sanitizeFileName(filename);
  const mime = mimeType || guessFileMimeType(safeName);

  if (Capacitor.isNativePlatform()) {
    await UaxFilesNative.openFile({ filename: safeName, mimeType: mime });
    return;
  }

  if (blobUrl) {
    const win = window.open(blobUrl, '_blank');
    if (!win) {
      triggerBrowserDownload(blobUrl, safeName);
    }
  }
}

export async function shareDeviceFile(
  filename: string,
  mimeType: string,
  title?: string,
  blobUrl?: string
): Promise<void> {
  const safeName = sanitizeFileName(filename);
  const mime = mimeType || guessFileMimeType(safeName);

  if (Capacitor.isNativePlatform()) {
    await UaxFilesNative.shareFile({
      filename: safeName,
      mimeType: mime,
      title: title || safeName,
    });
    return;
  }

  if (blobUrl && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const resp = await fetch(blobUrl);
      const blob = await resp.blob();
      const file = new File([blob], safeName, { type: mime });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: title || safeName,
          files: [file],
        });
        return;
      }
    } catch {
      // Fallback a descarga directa en navegador si Web Share cancela o no soporta archivos
    }
  }

  if (blobUrl) {
    triggerBrowserDownload(blobUrl, safeName);
  }
}
