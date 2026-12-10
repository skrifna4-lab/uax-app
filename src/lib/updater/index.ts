import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export const APP_VERSION = '3.6.2';
export const APP_VERSION_CODE = 19;
export const DEFAULT_UPDATE_SERVER = 'https://uax.skrifna.uk';

const KEY_AUTO_CHECK = 'uax_auto_update_enabled';
const KEY_SERVER_URL = 'uax_update_server_url';

export interface RemoteVersionInfo {
  version: string;
  versionCode: number;
  releaseDate?: string;
  sizeMB?: string;
  sizeBytes?: number;
  sha256?: string;
  apkUrl: string;
  changelog?: string[];
  mandatory?: boolean;
}

export interface InstalledVersion {
  versionName: string;
  versionCode: number;
}

export interface UpdateCheckResult {
  installed: InstalledVersion;
  remote: RemoteVersionInfo | null;
  hasUpdate: boolean;
  serverUrl: string;
  checkedAt: string;
  error?: string;
}

export interface DownloadProgressEvent {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

interface ApkUpdaterNative {
  getAppVersion(): Promise<InstalledVersion>;
  downloadAndInstall(options: { url: string }): Promise<{ status: 'installing' | 'permission_required' }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterNative>('ApkUpdater');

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

export async function getAutoCheckEnabled(): Promise<boolean> {
  const val = await readPref(KEY_AUTO_CHECK);
  return val === null ? true : val === 'true';
}

export async function setAutoCheckEnabled(enabled: boolean): Promise<void> {
  await writePref(KEY_AUTO_CHECK, enabled ? 'true' : 'false');
}

export async function getUpdateServerUrl(): Promise<string> {
  const saved = await readPref(KEY_SERVER_URL);
  const raw = (saved || DEFAULT_UPDATE_SERVER).trim().replace(/\/+$/, '');
  if (!raw || raw === 'https://mine-pc.skrifna.uk' || raw === 'http://mine-pc.skrifna.uk') {
    if (saved) {
      await writePref(KEY_SERVER_URL, DEFAULT_UPDATE_SERVER);
    }
    return DEFAULT_UPDATE_SERVER;
  }
  return raw;
}

export async function setUpdateServerUrl(url: string): Promise<string> {
  const clean = (url.trim() || DEFAULT_UPDATE_SERVER).replace(/\/+$/, '');
  await writePref(KEY_SERVER_URL, clean);
  return clean;
}

export async function getInstalledVersion(): Promise<InstalledVersion> {
  if (Capacitor.isNativePlatform()) {
    try {
      return await ApkUpdater.getAppVersion();
    } catch {
      // Fallback
    }
  }
  return {
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
  };
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const [installed, serverUrl] = await Promise.all([
    getInstalledVersion(),
    getUpdateServerUrl(),
  ]);
  const checkedAt = new Date().toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
  });

  try {
    const resp = await fetch(`${serverUrl}/version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const remote = (await resp.json()) as RemoteVersionInfo;
    const byCode = Number(remote.versionCode) > Number(installed.versionCode);
    const bySemver =
      Number(remote.versionCode) === Number(installed.versionCode) &&
      compareSemver(remote.version, installed.versionName) > 0;

    return {
      installed,
      remote,
      hasUpdate: byCode || bySemver,
      serverUrl,
      checkedAt,
    };
  } catch (err) {
    return {
      installed,
      remote: null,
      hasUpdate: false,
      serverUrl,
      checkedAt,
      error: err instanceof Error ? err.message : 'No se pudo conectar al servidor',
    };
  }
}

export async function installUpdate(
  apkUrl: string,
  onProgress?: (event: DownloadProgressEvent) => void
): Promise<'installing' | 'permission_required' | 'web_download'> {
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement('a');
    link.href = apkUrl;
    link.download = 'uax-latest.apk';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return 'web_download';
  }

  let handle: PluginListenerHandle | undefined;
  if (onProgress) {
    handle = await ApkUpdater.addListener('downloadProgress', onProgress);
  }
  try {
    const res = await ApkUpdater.downloadAndInstall({ url: apkUrl });
    return res.status;
  } finally {
    await handle?.remove();
  }
}
