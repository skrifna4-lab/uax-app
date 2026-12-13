export interface AdaptiveGlassPalette {
  sourceKey: string;
  accentRgb: string;
  accentLightRgb: string;
  accentDeepRgb: string;
  ambientRgb: string;
  ambientDeepRgb: string;
  accentInk: string;
  accentInkLight: string;
  btnInk: string;
  btnBorder: string;
  fabRim: string;
  isMonochromeLight: boolean;
  isMonochromeDark: boolean;
}

export const DEFAULT_TETO_WALLPAPER_URL =
  'https://i.pinimg.com/736x/63/29/2c/63292c855c2395d8738fc117a79b897e.jpg';

export const DEFAULT_TETO_PALETTE: AdaptiveGlassPalette = {
  sourceKey: 'default-teto',
  accentRgb: '224, 76, 78',
  accentLightRgb: '242, 118, 124',
  accentDeepRgb: '162, 30, 44',
  ambientRgb: '108, 36, 48',
  ambientDeepRgb: '22, 6, 12',
  accentInk: '#FFD8D6',
  accentInkLight: '#9E1E2B',
  btnInk: '#FFFFFF',
  btnBorder: 'rgba(255, 240, 240, 0.44)',
  fabRim: 'rgba(255, 245, 244, 0.72)',
  isMonochromeLight: false,
  isMonochromeDark: false,
};

type RgbTuple = [number, number, number];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbTupleStr(rgb: RgbTuple): string {
  return `${Math.round(clamp(rgb[0], 0, 255))}, ${Math.round(clamp(rgb[1], 0, 255))}, ${Math.round(clamp(rgb[2], 0, 255))}`;
}

function rgbToHex(rgb: RgbTuple): string {
  const toHex = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`.toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RgbTuple {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  if (sat === 0) {
    const v = Math.round(light * 255);
    return [v, v, v];
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const hn = hue / 360;
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

export function getRelativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = clamp(c, 0, 255) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function pickContrastInk(r: number, g: number, b: number): {
  btnInk: string;
  btnBorder: string;
  fabRim: string;
} {
  const lum = getRelativeLuminance(r, g, b);
  if (lum > 0.42) {
    return {
      btnInk: '#090D16',
      btnBorder: 'rgba(9, 13, 22, 0.24)',
      fabRim: 'rgba(9, 13, 22, 0.28)',
    };
  }
  return {
    btnInk: '#FFFFFF',
    btnBorder: 'rgba(255, 255, 255, 0.44)',
    fabRim: 'rgba(255, 255, 255, 0.74)',
  };
}

function buildPaletteFromSeeds(
  sourceKey: string,
  ambientSeed: RgbTuple,
  accentSeed: RgbTuple
): AdaptiveGlassPalette {
  const [acH, acS, acL] = rgbToHsl(accentSeed[0], accentSeed[1], accentSeed[2]);
  const [amH, amS, amL] = rgbToHsl(ambientSeed[0], ambientSeed[1], ambientSeed[2]);

  if (acS < 0.14) {
    if (acL >= 0.62) {
      return {
        sourceKey,
        accentRgb: '245, 247, 252',
        accentLightRgb: '255, 255, 255',
        accentDeepRgb: '212, 220, 234',
        ambientRgb: '210, 218, 232',
        ambientDeepRgb: '34, 38, 48',
        accentInk: '#F8FAFC',
        accentInkLight: '#111827',
        btnInk: '#090D16',
        btnBorder: 'rgba(9, 13, 22, 0.24)',
        fabRim: 'rgba(9, 13, 22, 0.28)',
        isMonochromeLight: true,
        isMonochromeDark: false,
      };
    }
    if (acL <= 0.24) {
      return {
        sourceKey,
        accentRgb: '26, 30, 42',
        accentLightRgb: '64, 72, 92',
        accentDeepRgb: '10, 12, 18',
        ambientRgb: '36, 40, 52',
        ambientDeepRgb: '8, 10, 14',
        accentInk: '#E2E8F0',
        accentInkLight: '#1E293B',
        btnInk: '#FFFFFF',
        btnBorder: 'rgba(255, 255, 255, 0.42)',
        fabRim: 'rgba(255, 255, 255, 0.64)',
        isMonochromeLight: false,
        isMonochromeDark: true,
      };
    }
    const accent = hslToRgb(acH, 0.1, clamp(acL, 0.34, 0.56));
    const accentLight = hslToRgb(acH, 0.1, clamp(acL + 0.16, 0.48, 0.8));
    const accentDeep = hslToRgb(acH, 0.12, clamp(acL - 0.16, 0.14, 0.42));
    const ambient = hslToRgb(amH, 0.1, clamp(amL, 0.24, 0.42));
    const ambientDeep = hslToRgb(amH, 0.12, clamp(amL * 0.35, 0.06, 0.16));
    const contrast = pickContrastInk(accent[0], accent[1], accent[2]);
    return {
      sourceKey,
      accentRgb: rgbTupleStr(accent),
      accentLightRgb: rgbTupleStr(accentLight),
      accentDeepRgb: rgbTupleStr(accentDeep),
      ambientRgb: rgbTupleStr(ambient),
      ambientDeepRgb: rgbTupleStr(ambientDeep),
      accentInk: '#E2E8F0',
      accentInkLight: '#1E293B',
      ...contrast,
      isMonochromeLight: false,
      isMonochromeDark: false,
    };
  }

  const balancedAcS = clamp(acS, 0.42, 0.88);
  const balancedAcL = clamp(acL, 0.34, 0.72);
  const accent = hslToRgb(acH, balancedAcS, balancedAcL);
  const accentLight = hslToRgb(acH, clamp(balancedAcS * 0.96, 0.38, 0.9), clamp(balancedAcL + 0.16, 0.48, 0.9));
  const accentDeep = hslToRgb(acH, clamp(balancedAcS * 0.94, 0.36, 0.86), clamp(balancedAcL - 0.16, 0.14, 0.54));

  const balancedAmS = clamp(amS < 0.12 ? balancedAcS * 0.55 : amS, 0.25, 0.62);
  const balancedAmH = amS < 0.12 ? acH : amH;
  const balancedAmL = clamp(amL, 0.22, 0.42);
  const ambient = hslToRgb(balancedAmH, balancedAmS, balancedAmL);
  const ambientDeep = hslToRgb(balancedAmH, clamp(balancedAmS * 0.85, 0.18, 0.58), clamp(balancedAmL * 0.35, 0.05, 0.16));

  const accentInkRgb = hslToRgb(acH, 0.72, 0.86);
  const accentInkLightRgb = hslToRgb(acH, 0.72, 0.3);
  const contrast = pickContrastInk(accent[0], accent[1], accent[2]);

  return {
    sourceKey,
    accentRgb: rgbTupleStr(accent),
    accentLightRgb: rgbTupleStr(accentLight),
    accentDeepRgb: rgbTupleStr(accentDeep),
    ambientRgb: rgbTupleStr(ambient),
    ambientDeepRgb: rgbTupleStr(ambientDeep),
    accentInk: rgbToHex(accentInkRgb),
    accentInkLight: rgbToHex(accentInkLightRgb),
    ...contrast,
    isMonochromeLight: false,
    isMonochromeDark: false,
  };
}

function parseHexColor(hex: string): RgbTuple | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

function extractCssGradientPalette(sourceKey: string, cssValue: string): AdaptiveGlassPalette | null {
  const colors: RgbTuple[] = [];
  const hexMatches = cssValue.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
  for (const hex of hexMatches) {
    const parsed = parseHexColor(hex);
    if (parsed) colors.push(parsed);
  }
  const rgbRegex = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi;
  let match: RegExpExecArray | null;
  while ((match = rgbRegex.exec(cssValue)) !== null) {
    colors.push([Number(match[1]), Number(match[2]), Number(match[3])]);
  }
  if (colors.length === 0) return null;

  let bestAccent = colors[0]!;
  let bestAccentScore = -1;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (const c of colors) {
    sumR += c[0];
    sumG += c[1];
    sumB += c[2];
    const [, s, l] = rgbToHsl(c[0], c[1], c[2]);
    const score = s * (1 - Math.abs(l - 0.5) * 0.8);
    if (score > bestAccentScore) {
      bestAccentScore = score;
      bestAccent = c;
    }
  }
  const ambient: RgbTuple = [sumR / colors.length, sumG / colors.length, sumB / colors.length];
  return buildPaletteFromSeeds(sourceKey, ambient, bestAccent);
}

function extractImageUrlFromCss(cssValue: string): string {
  const trimmed = cssValue.trim();
  const urlMatch = trimmed.match(/^url\(\s*(['"]?)([\s\S]*?)\1\s*\)$/i);
  if (urlMatch && urlMatch[2]) return urlMatch[2].trim();
  if (/^(data:image\/|https?:\/\/|\/)/i.test(trimmed)) return trimmed;
  return '';
}

interface HueBucket {
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
  sumS: number;
  sumL: number;
}

function analyzePixelBuffer(sourceKey: string, data: Uint8ClampedArray): AdaptiveGlassPalette {
  const buckets: HueBucket[] = Array.from({ length: 24 }, () => ({
    count: 0,
    sumR: 0,
    sumG: 0,
    sumB: 0,
    sumS: 0,
    sumL: 0,
  }));

  let totalPixels = 0;
  let sumLum = 0;
  let sumAllR = 0;
  let sumAllG = 0;
  let sumAllB = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 255;
    if (a < 24) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    totalPixels++;
    sumAllR += r;
    sumAllG += g;
    sumAllB += b;
    sumLum += getRelativeLuminance(r, g, b);

    const [h, s, l] = rgbToHsl(r, g, b);
    if (s >= 0.18 && l >= 0.08 && l <= 0.92) {
      const binIdx = Math.min(23, Math.max(0, Math.floor(h / 15)));
      const bucket = buckets[binIdx]!;
      bucket.count++;
      bucket.sumR += r;
      bucket.sumG += g;
      bucket.sumB += b;
      bucket.sumS += s;
      bucket.sumL += l;
    }
  }

  if (totalPixels === 0) return { ...DEFAULT_TETO_PALETTE, sourceKey };

  const avgLum = sumLum / totalPixels;
  const avgRgb: RgbTuple = [sumAllR / totalPixels, sumAllG / totalPixels, sumAllB / totalPixels];

  let topCountBucket: HueBucket | null = null;
  let topScoreBucket: HueBucket | null = null;
  let topScore = -1;

  for (const b of buckets) {
    if (b.count === 0) continue;
    if (!topCountBucket || b.count > topCountBucket.count) {
      topCountBucket = b;
    }
    const avgSat = b.sumS / b.count;
    const avgLight = b.sumL / b.count;
    const score =
      Math.pow(b.count, 0.68) *
      (0.35 + Math.pow(avgSat, 1.3)) *
      (1 - Math.abs(avgLight - 0.52) * 0.7);
    if (score > topScore) {
      topScore = score;
      topScoreBucket = b;
    }
  }

  const maxBucketShare = topCountBucket ? topCountBucket.count / totalPixels : 0;
  if (!topScoreBucket || !topCountBucket || maxBucketShare < 0.05) {
    if (avgLum >= 0.62) {
      return {
        sourceKey,
        accentRgb: '245, 247, 252',
        accentLightRgb: '255, 255, 255',
        accentDeepRgb: '212, 220, 234',
        ambientRgb: '210, 218, 232',
        ambientDeepRgb: '34, 38, 48',
        accentInk: '#F8FAFC',
        accentInkLight: '#111827',
        btnInk: '#090D16',
        btnBorder: 'rgba(9, 13, 22, 0.24)',
        fabRim: 'rgba(9, 13, 22, 0.28)',
        isMonochromeLight: true,
        isMonochromeDark: false,
      };
    }
    if (avgLum <= 0.24) {
      return {
        sourceKey,
        accentRgb: '26, 30, 42',
        accentLightRgb: '64, 72, 92',
        accentDeepRgb: '10, 12, 18',
        ambientRgb: '36, 40, 52',
        ambientDeepRgb: '8, 10, 14',
        accentInk: '#E2E8F0',
        accentInkLight: '#1E293B',
        btnInk: '#FFFFFF',
        btnBorder: 'rgba(255, 255, 255, 0.42)',
        fabRim: 'rgba(255, 255, 255, 0.64)',
        isMonochromeLight: false,
        isMonochromeDark: true,
      };
    }
    return buildPaletteFromSeeds(sourceKey, avgRgb, avgRgb);
  }

  const accentSeed: RgbTuple = [
    topScoreBucket.sumR / topScoreBucket.count,
    topScoreBucket.sumG / topScoreBucket.count,
    topScoreBucket.sumB / topScoreBucket.count,
  ];
  const dominantChromatic: RgbTuple = [
    topCountBucket.sumR / topCountBucket.count,
    topCountBucket.sumG / topCountBucket.count,
    topCountBucket.sumB / topCountBucket.count,
  ];
  const ambientSeed: RgbTuple = [
    dominantChromatic[0] * 0.68 + avgRgb[0] * 0.32,
    dominantChromatic[1] * 0.68 + avgRgb[1] * 0.32,
    dominantChromatic[2] * 0.68 + avgRgb[2] * 0.32,
  ];
  return buildPaletteFromSeeds(sourceKey, ambientSeed, accentSeed);
}

export async function extractAdaptivePaletteFromWallpaper(
  wallpaperCss: string
): Promise<AdaptiveGlassPalette> {
  const sourceKey = (wallpaperCss || '').trim();
  if (!sourceKey || sourceKey.includes(DEFAULT_TETO_WALLPAPER_URL)) {
    return { ...DEFAULT_TETO_PALETTE, sourceKey: sourceKey || 'default-teto' };
  }

  if (/(linear-gradient|radial-gradient|conic-gradient)/i.test(sourceKey)) {
    return (
      extractCssGradientPalette(sourceKey, sourceKey) || {
        ...DEFAULT_TETO_PALETTE,
        sourceKey,
      }
    );
  }

  const imgUrl = extractImageUrlFromCss(sourceKey);
  if (!imgUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { ...DEFAULT_TETO_PALETTE, sourceKey };
  }

  return await new Promise<AdaptiveGlassPalette>((resolve) => {
    const img = new Image();
    if (!imgUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => {
      resolve({ ...DEFAULT_TETO_PALETTE, sourceKey });
    }, 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve({ ...DEFAULT_TETO_PALETTE, sourceKey });
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const imgData = ctx.getImageData(0, 0, size, size);
        resolve(analyzePixelBuffer(sourceKey, imgData.data));
      } catch {
        resolve({ ...DEFAULT_TETO_PALETTE, sourceKey });
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve({ ...DEFAULT_TETO_PALETTE, sourceKey });
    };

    img.src = imgUrl;
  });
}

const DYNAMIC_PROP_KEYS = [
  '--uax-dyn-accent-rgb',
  '--uax-dyn-accent-light-rgb',
  '--uax-dyn-accent-deep-rgb',
  '--uax-dyn-ambient-rgb',
  '--uax-dyn-ambient-deep-rgb',
  '--uax-dyn-accent-ink',
  '--uax-dyn-accent-ink-light',
  '--uax-dyn-btn-ink',
  '--uax-dyn-btn-border',
  '--uax-dyn-fab-rim',
] as const;

export function applyAdaptivePaletteToHost(
  host: HTMLElement | null,
  palette: AdaptiveGlassPalette | null
): void {
  if (!host) return;
  if (!palette) {
    for (const k of DYNAMIC_PROP_KEYS) {
      host.style.removeProperty(k);
    }
    return;
  }
  host.style.setProperty('--uax-dyn-accent-rgb', palette.accentRgb);
  host.style.setProperty('--uax-dyn-accent-light-rgb', palette.accentLightRgb);
  host.style.setProperty('--uax-dyn-accent-deep-rgb', palette.accentDeepRgb);
  host.style.setProperty('--uax-dyn-ambient-rgb', palette.ambientRgb);
  host.style.setProperty('--uax-dyn-ambient-deep-rgb', palette.ambientDeepRgb);
  host.style.setProperty('--uax-dyn-accent-ink', palette.accentInk);
  host.style.setProperty('--uax-dyn-accent-ink-light', palette.accentInkLight);
  host.style.setProperty('--uax-dyn-btn-ink', palette.btnInk);
  host.style.setProperty('--uax-dyn-btn-border', palette.btnBorder);
  host.style.setProperty('--uax-dyn-fab-rim', palette.fabRim);
}
