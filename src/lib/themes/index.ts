import { Preferences } from '@capacitor/preferences';
import { getApiBaseUrl } from '../api/client';
import { getCacheData, setCache } from '../db/uax-db';
import {
  type AdaptiveGlassPalette,
  DEFAULT_TETO_PALETTE,
  applyAdaptivePaletteToHost,
  extractAdaptivePaletteFromWallpaper,
} from './adaptive-palette';
export {
  type AdaptiveGlassPalette,
  DEFAULT_TETO_PALETTE,
  applyAdaptivePaletteToHost,
  extractAdaptivePaletteFromWallpaper,
};

export type ThemeMode = 'light' | 'dark';

export interface ThemeWallpaperPreset {
  id: string;
  label: string;
  value: string;
}

export interface ThemeDescriptor {
  id: string;
  name: string;
  tagline: string;
  swatches: [string, string, string];
  modes: ThemeMode[];
  defaultMode: ThemeMode;
  supportsWallpaper: boolean;
  defaultWallpaperUrl: string | null;
  wallpaperPresets: ThemeWallpaperPreset[];
  cssUrl: string | null;
  version: string;
  sizeBytes?: number;
}

export interface ThemePrefs {
  themeId: string;
  mode: ThemeMode;
  wallpaperValue: string;
}

export const THEME_PREFS_KEY = 'uax_theme_prefs_v1';
export const THEME_ACTIVE_CSS_KEY = 'uax_active_theme_css_v1';
export const THEME_ACTIVE_VERSION_KEY = 'uax_theme_css_version_v1';
export const THEME_WALLPAPER_KEY = 'uax_theme_wallpaper_v1';
export const THEME_ADAPTIVE_PALETTE_KEY = 'uax_theme_adaptive_palette_v1';
export const THEME_GLASS_TUNING_KEY = 'uax_theme_glass_tuning_v1';

export interface GlassTuning {
  blurPx: number;
  opacityPct: number;
}

export const DEFAULT_GLASS_TUNING: GlassTuning = {
  blurPx: 4,
  opacityPct: 100,
};

const DEFAULT_TETO_WALLPAPER =
  'https://i.pinimg.com/736x/63/29/2c/63292c855c2395d8738fc117a79b897e.jpg';

const DEFAULT_GLASS_PRESETS: ThemeWallpaperPreset[] = [
  { id: 'teto', label: 'Teto Cherry (Original)', value: `url("${DEFAULT_TETO_WALLPAPER}")` },
  {
    id: 'crimson-silk',
    label: 'Seda Carmesí',
    value: 'radial-gradient(circle at 22% 18%, #e04c4e 0%, #6b1422 46%, #13050a 100%)',
  },
  {
    id: 'sakura-dusk',
    label: 'Atardecer Sakura',
    value: 'linear-gradient(155deg, #2d0b1a 0%, #9e2a45 48%, #f4777f 100%)',
  },
  {
    id: 'midnight-violet',
    label: 'Noche Violeta',
    value: 'radial-gradient(circle at 80% 18%, #6366f1 0%, #1e1b4b 52%, #05050f 100%)',
  },
];

export const BUILTIN_THEME_CATALOG: ThemeDescriptor[] = [
  {
    id: 'default',
    name: 'UAX Clásico',
    tagline: 'Diseño original azul profundo de UAX',
    swatches: ['#090E1C', '#2C6AF6', '#4952E6'],
    modes: ['dark'],
    defaultMode: 'dark',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: null,
    version: '1.0',
  },
  {
    id: 'v1-manga-teto',
    name: 'Manga Teto',
    tagline: 'Bordes tinta negra, papel crema y acento carmesí',
    swatches: ['#FAF8F5', '#E04C4E', '#141418'],
    modes: ['light', 'dark'],
    defaultMode: 'light',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: '/api/v1/themes/v1-manga-teto.css',
    version: '2.3',
  },
  {
    id: 'v2-teto-editorial',
    name: 'Teto Editorial',
    tagline: 'Tipografía condensada de revista con crema y coral',
    swatches: ['#0C0C12', '#E04C4E', '#FAEDB7'],
    modes: ['dark', 'light'],
    defaultMode: 'dark',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: '/api/v1/themes/v2-teto-editorial.css',
    version: '2.3',
  },
  {
    id: 'v3-glass-teto',
    name: 'Glass Teto',
    tagline: 'Cristal translúcido sobre fondo personalizable',
    swatches: ['#E6646A', '#FFF2F1', '#261419'],
    modes: ['dark', 'light'],
    defaultMode: 'dark',
    supportsWallpaper: true,
    defaultWallpaperUrl: DEFAULT_TETO_WALLPAPER,
    wallpaperPresets: DEFAULT_GLASS_PRESETS,
    cssUrl: '/api/v1/themes/v3-glass-teto.css',
    version: '2.3',
  },
  {
    id: 'v4-liquid-glass-teto',
    name: 'Liquid Glass',
    tagline: 'Vidrio líquido oscuro 3D con bisel y wallpaper libre',
    swatches: ['#050204', '#F0858A', '#FFD8D6'],
    modes: ['dark'],
    defaultMode: 'dark',
    supportsWallpaper: true,
    defaultWallpaperUrl: DEFAULT_TETO_WALLPAPER,
    wallpaperPresets: DEFAULT_GLASS_PRESETS,
    cssUrl: '/api/v1/themes/v4-liquid-glass-teto.css',
    version: '2.3',
  },
  {
    id: 'v5-linear-vercel',
    name: 'Linear × Vercel',
    tagline: 'Grafito OLED minimalista de alto contraste',
    swatches: ['#09090B', '#5E6AD2', '#FAFAFA'],
    modes: ['dark'],
    defaultMode: 'dark',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: '/api/v1/themes/v5-linear-vercel.css',
    version: '2.3',
  },
  {
    id: 'v6-bento-modular',
    name: 'Bento Modular',
    tagline: 'Estilo Apple × Notion en tarjetas sky y teal',
    swatches: ['#F3F4F7', '#0284C7', '#0D9488'],
    modes: ['light', 'dark'],
    defaultMode: 'light',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: '/api/v1/themes/v6-bento-modular.css',
    version: '2.3',
  },
  {
    id: 'v7-midnight-gold',
    name: 'Midnight & Gold',
    tagline: 'Azul universitario nocturno con acentos dorado y cristal',
    swatches: ['#0B1120', '#38BDF8', '#EAB308'],
    modes: ['dark', 'light'],
    defaultMode: 'dark',
    supportsWallpaper: false,
    defaultWallpaperUrl: null,
    wallpaperPresets: [],
    cssUrl: '/api/v1/themes/v7-midnight-gold.css',
    version: '2.3',
  },
];

async function readPref(key: string): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key });
    if (value !== null) return value;
  } catch {}
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writePref(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {}
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

export function findThemeMeta(id: string, catalog = BUILTIN_THEME_CATALOG): ThemeDescriptor {
  return catalog.find((t) => t.id === id) || BUILTIN_THEME_CATALOG[0]!;
}

export async function fetchThemeCatalog(forceRefresh = false): Promise<ThemeDescriptor[]> {
  if (!forceRefresh) {
    const cached = await getCacheData<ThemeDescriptor[]>('themes:catalog:v2', {
      allowExpired: false,
    });
    if (Array.isArray(cached) && cached.length >= 7) {
      return cached;
    }
  }

  try {
    const base = await getApiBaseUrl();
    const res = await fetch(`${base}/api/v1/themes`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; themes?: ThemeDescriptor[] };
      if (json.ok && Array.isArray(json.themes) && json.themes.length >= 7) {
        await setCache('themes:catalog:v2', json.themes, {
          namespace: 'themes',
          ttlMs: 2 * 60 * 60 * 1000,
        });
        return json.themes;
      }
    }
  } catch {}

  const stale = await getCacheData<ThemeDescriptor[]>('themes:catalog:v2', { allowExpired: true });
  return Array.isArray(stale) && stale.length >= 7 ? stale : BUILTIN_THEME_CATALOG;
}

export async function downloadThemeCss(
  themeId: string,
  catalog = BUILTIN_THEME_CATALOG
): Promise<string> {
  if (!themeId || themeId === 'default') return '';
  const meta = findThemeMeta(themeId, catalog);
  const cacheKey = `themes:css:${meta.id}:${meta.version}`;

  const cached = await getCacheData<string>(cacheKey, { allowExpired: false });
  if (typeof cached === 'string' && cached.length > 40) {
    return cached;
  }

  const base = await getApiBaseUrl();
  const url = meta.cssUrl?.startsWith('http')
    ? meta.cssUrl
    : `${base}${meta.cssUrl || `/api/v1/themes/${meta.id}.css`}`;

  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const css = await res.text();
      if (css.length > 40) {
        await setCache(cacheKey, css, {
          namespace: 'themes',
          ttlMs: 7 * 24 * 60 * 60 * 1000,
        });
        return css;
      }
    }
  } catch {}

  const stale = await getCacheData<string>(cacheKey, { allowExpired: true });
  return typeof stale === 'string' ? stale : '';
}

export async function loadThemePrefs(): Promise<ThemePrefs> {
  const raw = await readPref(THEME_PREFS_KEY);
  const wallpaperSaved = (await readPref(THEME_WALLPAPER_KEY)) || '';
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ThemePrefs>;
      const themeId = parsed.themeId || 'default';
      const meta = findThemeMeta(themeId);
      const mode: ThemeMode =
        parsed.mode && meta.modes.includes(parsed.mode) ? parsed.mode : meta.defaultMode;
      return {
        themeId: meta.id,
        mode,
        wallpaperValue: wallpaperSaved || parsed.wallpaperValue || '',
      };
    } catch {}
  }
  return { themeId: 'default', mode: 'dark', wallpaperValue: wallpaperSaved };
}

function readSyncAdaptivePalette(expectedSourceKey: string): AdaptiveGlassPalette | null {
  try {
    const raw =
      window.localStorage.getItem(THEME_ADAPTIVE_PALETTE_KEY) ||
      window.localStorage.getItem(`CapacitorStorage.${THEME_ADAPTIVE_PALETTE_KEY}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdaptiveGlassPalette;
    if (parsed && parsed.accentRgb && parsed.sourceKey === expectedSourceKey) {
      return parsed;
    }
  } catch {}
  return null;
}

export function applyGlassTuningToHost(
  host: HTMLElement | null,
  tuning: GlassTuning | null
): void {
  if (!host) return;
  if (!tuning) {
    host.style.removeProperty('--uax-glass-blur-px');
    host.style.removeProperty('--uax-glass-alpha-scale');
    return;
  }
  const blurPx = Math.max(0, Math.min(16, Number(tuning.blurPx ?? 4)));
  const opacityPct = Math.max(20, Math.min(100, Number(tuning.opacityPct ?? 100)));
  host.style.setProperty('--uax-glass-blur-px', `${blurPx}px`);
  host.style.setProperty('--uax-glass-alpha-scale', (opacityPct / 100).toFixed(2));
}

function readSyncGlassTuning(): GlassTuning {
  try {
    const raw =
      window.localStorage.getItem(THEME_GLASS_TUNING_KEY) ||
      window.localStorage.getItem(`CapacitorStorage.${THEME_GLASS_TUNING_KEY}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GlassTuning>;
      return {
        blurPx: Number.isFinite(Number(parsed.blurPx)) ? Number(parsed.blurPx) : DEFAULT_GLASS_TUNING.blurPx,
        opacityPct: Number.isFinite(Number(parsed.opacityPct))
          ? Number(parsed.opacityPct)
          : DEFAULT_GLASS_TUNING.opacityPct,
      };
    }
  } catch {}
  return { ...DEFAULT_GLASS_TUNING };
}

export async function loadGlassTuning(): Promise<GlassTuning> {
  const raw = await readPref(THEME_GLASS_TUNING_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<GlassTuning>;
      return {
        blurPx: Number.isFinite(Number(parsed.blurPx)) ? Number(parsed.blurPx) : DEFAULT_GLASS_TUNING.blurPx,
        opacityPct: Number.isFinite(Number(parsed.opacityPct))
          ? Number(parsed.opacityPct)
          : DEFAULT_GLASS_TUNING.opacityPct,
      };
    } catch {}
  }
  return { ...DEFAULT_GLASS_TUNING };
}

export async function saveGlassTuning(tuning: GlassTuning): Promise<GlassTuning> {
  const clean: GlassTuning = {
    blurPx: Math.max(0, Math.min(16, Number(tuning.blurPx))),
    opacityPct: Math.max(20, Math.min(100, Number(tuning.opacityPct))),
  };
  await writePref(THEME_GLASS_TUNING_KEY, JSON.stringify(clean));
  if (typeof document !== 'undefined') {
    applyGlassTuningToHost(document.documentElement, clean);
  }
  return clean;
}

export function injectThemeIntoDom(opts: {
  themeId: string;
  mode: ThemeMode;
  cssText: string;
  wallpaperValue?: string;
  adaptivePalette?: AdaptiveGlassPalette | null;
  glassTuning?: GlassTuning | null;
  targetEl?: HTMLElement | null;
  styleTagId?: string;
}): void {
  const host = opts.targetEl ?? document.documentElement;
  const meta = findThemeMeta(opts.themeId);
  const effectiveMode: ThemeMode = meta.modes.includes(opts.mode) ? opts.mode : meta.defaultMode;

  if (meta.id === 'default') {
    host.removeAttribute('data-uax-theme');
    host.removeAttribute('data-uax-mode');
  } else {
    host.setAttribute('data-uax-theme', meta.id);
    host.setAttribute('data-uax-mode', effectiveMode);
  }

  const tagId = opts.styleTagId || 'uax-theme-style';
  let styleEl = document.getElementById(tagId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = tagId;
    document.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== opts.cssText) {
    styleEl.textContent = opts.cssText;
  }

  const wp = (opts.wallpaperValue || '').trim();
  const expectedSourceKey = wp || 'default-teto';
  if (meta.supportsWallpaper) {
    applyGlassTuningToHost(host, opts.glassTuning ?? readSyncGlassTuning());
    if (wp) {
      host.style.setProperty('--uax-wallpaper-url', wp);
    } else {
      host.style.removeProperty('--uax-wallpaper-url');
    }
    const paletteToApply =
      opts.adaptivePalette !== undefined
        ? opts.adaptivePalette
        : readSyncAdaptivePalette(expectedSourceKey);
    if (paletteToApply) {
      applyAdaptivePaletteToHost(host, paletteToApply);
    } else if (!wp || wp.includes(DEFAULT_TETO_WALLPAPER)) {
      applyAdaptivePaletteToHost(host, DEFAULT_TETO_PALETTE);
    } else {
      void extractAdaptivePaletteFromWallpaper(wp).then((computed) => {
        if ((host.getAttribute('data-uax-theme') || '') === meta.id) {
          applyAdaptivePaletteToHost(host, computed);
          if (!opts.targetEl) {
            void writePref(THEME_ADAPTIVE_PALETTE_KEY, JSON.stringify(computed));
          }
        }
      });
    }
  } else {
    host.style.removeProperty('--uax-wallpaper-url');
    applyAdaptivePaletteToHost(host, null);
    applyGlassTuningToHost(host, null);
  }
}

export async function applyAndSaveTheme(
  input: { themeId: string; mode?: ThemeMode; wallpaperValue?: string },
  catalog = BUILTIN_THEME_CATALOG
): Promise<ThemePrefs> {
  const meta = findThemeMeta(input.themeId, catalog);
  const mode: ThemeMode =
    input.mode && meta.modes.includes(input.mode) ? input.mode : meta.defaultMode;
  const prev = await loadThemePrefs();
  const wallpaperValue =
    input.wallpaperValue !== undefined ? input.wallpaperValue : prev.wallpaperValue;

  const cssText = meta.id === 'default' ? '' : await downloadThemeCss(meta.id, catalog);
  const adaptivePalette = meta.supportsWallpaper
    ? await extractAdaptivePaletteFromWallpaper(wallpaperValue)
    : null;
  const nextPrefs: ThemePrefs = { themeId: meta.id, mode, wallpaperValue };

  await writePref(
    THEME_PREFS_KEY,
    JSON.stringify({ themeId: nextPrefs.themeId, mode: nextPrefs.mode })
  );
  await writePref(THEME_ACTIVE_CSS_KEY, cssText);
  await writePref(THEME_ACTIVE_VERSION_KEY, meta.version || '2.2');
  if (input.wallpaperValue !== undefined) {
    await writePref(THEME_WALLPAPER_KEY, wallpaperValue);
  }
  await writePref(
    THEME_ADAPTIVE_PALETTE_KEY,
    adaptivePalette ? JSON.stringify(adaptivePalette) : ''
  );

  injectThemeIntoDom({
    themeId: nextPrefs.themeId,
    mode: nextPrefs.mode,
    cssText,
    wallpaperValue: nextPrefs.wallpaperValue,
    adaptivePalette,
  });

  window.dispatchEvent(new CustomEvent('uax:theme-changed', { detail: nextPrefs }));
  return nextPrefs;
}

export async function hydrateSavedTheme(): Promise<ThemePrefs> {
  const prefs = await loadThemePrefs();
  if (prefs.themeId === 'default') {
    injectThemeIntoDom({ themeId: 'default', mode: 'dark', cssText: '' });
    return prefs;
  }
  let cssText = (await readPref(THEME_ACTIVE_CSS_KEY)) || '';
  const savedVersion = (await readPref(THEME_ACTIVE_VERSION_KEY)) || '';
  const builtinMeta = findThemeMeta(prefs.themeId);
  if (!cssText) {
    cssText = await downloadThemeCss(prefs.themeId);
    if (cssText) {
      await writePref(THEME_ACTIVE_CSS_KEY, cssText);
      await writePref(THEME_ACTIVE_VERSION_KEY, builtinMeta.version);
    }
  }

  let savedPalette: AdaptiveGlassPalette | null = null;
  if (builtinMeta.supportsWallpaper) {
    const rawPalette = await readPref(THEME_ADAPTIVE_PALETTE_KEY);
    if (rawPalette) {
      try {
        const parsed = JSON.parse(rawPalette) as AdaptiveGlassPalette;
        if (parsed && parsed.accentRgb) savedPalette = parsed;
      } catch {}
    }
    const expectedKey = (prefs.wallpaperValue || '').trim() || 'default-teto';
    if (!savedPalette || savedPalette.sourceKey !== expectedKey) {
      savedPalette = await extractAdaptivePaletteFromWallpaper(prefs.wallpaperValue);
      await writePref(THEME_ADAPTIVE_PALETTE_KEY, JSON.stringify(savedPalette));
    }
  }

  injectThemeIntoDom({
    themeId: prefs.themeId,
    mode: prefs.mode,
    cssText,
    wallpaperValue: prefs.wallpaperValue,
    adaptivePalette: savedPalette,
  });

  // Actualización en segundo plano si el servidor publica una nueva versión del estilo CSS
  void (async () => {
    try {
      const remoteCatalog = await fetchThemeCatalog(true);
      const remoteMeta = findThemeMeta(prefs.themeId, remoteCatalog);
      if (remoteMeta.id !== 'default' && (!cssText || savedVersion !== remoteMeta.version)) {
        const freshCss = await downloadThemeCss(prefs.themeId, remoteCatalog);
        if (freshCss && freshCss !== cssText) {
          await writePref(THEME_ACTIVE_CSS_KEY, freshCss);
          await writePref(THEME_ACTIVE_VERSION_KEY, remoteMeta.version);
          injectThemeIntoDom({
            themeId: prefs.themeId,
            mode: prefs.mode,
            cssText: freshCss,
            wallpaperValue: prefs.wallpaperValue,
          });
        } else if (freshCss && savedVersion !== remoteMeta.version) {
          await writePref(THEME_ACTIVE_VERSION_KEY, remoteMeta.version);
        }
      }
    } catch {}
  })();

  return prefs;
}

export async function compressWallpaperFileToCssUrl(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagen no compatible.'));
    el.src = dataUrl;
  });

  const maxSide = 1080;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return `url("${dataUrl}")`;
  ctx.drawImage(img, 0, 0, w, h);
  const compressed = canvas.toDataURL('image/jpeg', 0.82);
  return `url("${compressed}")`;
}
