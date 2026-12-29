export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

export interface RecolorOptions {
  sourceRgb: RgbColor;
  targetHex: string;
  /** Hue tolerance in degrees (recommended 5..60). */
  tolerance: number;
  /** Optional flat mask (length = pixelCount). Values > 0 protect that pixel from recoloring. */
  protectedMask?: Uint8Array | null;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function parseHexToRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  if (d === 0) {
    return { h: 0, s: 0, l };
  }

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, l };
}

function hueToChannel(p: number, q: number, t: number): number {
  let tn = t;
  if (tn < 0) tn += 1;
  if (tn > 1) tn -= 1;
  if (tn < 1 / 6) return p + (q - p) * 6 * tn;
  if (tn < 1 / 2) return q;
  if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): RgbColor {
  if (s <= 0) {
    const v = Math.round(clamp(l, 0, 1) * 255);
    return { r: v, g: v, b: v };
  }
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 1);
  const ln = clamp(l, 0, 1);
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return {
    r: Math.round(clamp(hueToChannel(p, q, hn + 1 / 3), 0, 1) * 255),
    g: Math.round(clamp(hueToChannel(p, q, hn), 0, 1) * 255),
    b: Math.round(clamp(hueToChannel(p, q, hn - 1 / 3), 0, 1) * 255),
  };
}

/** Shortest circular distance between two hues in degrees (0..180). */
export function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Recolors only pixels matching sourceRgb in HSL space while:
 * - Leaving transparent pixels and alpha channel completely untouched
 * - Skipping pixels marked in protectedMask
 * - Smoothly feathering hue/saturation boundaries
 * - Preserving highlights, shadows, and surface relief (including Blanco, Negro, and Gris)
 */
export function recolorPixelData(
  srcData: Uint8ClampedArray,
  outData: Uint8ClampedArray,
  options: RecolorOptions
): void {
  const targetRgb = parseHexToRgb(options.targetHex);
  if (!targetRgb || srcData.length !== outData.length) {
    outData.set(srcData);
    return;
  }

  const srcHsl = rgbToHsl(options.sourceRgb.r, options.sourceRgb.g, options.sourceRgb.b);
  const targetHsl = rgbToHsl(targetRgb.r, targetRgb.g, targetRgb.b);
  const tol = clamp(options.tolerance, 4, 80);
  const mask = options.protectedMask;

  const isSourceChromatic = srcHsl.s >= 0.14;
  const isTargetAchromatic = targetHsl.s < 0.12;
  const refL = clamp(srcHsl.l, 0.16, 0.84);

  const hueInner = tol * 0.65;
  const hueOuter = tol * 1.15;
  const satFloor = Math.max(0.05, srcHsl.s * 0.18);
  const satFull = Math.max(0.14, srcHsl.s * 0.36);

  const achroLumInner = tol / 180; // ~0.13 at tol=24
  const achroLumOuter = (tol * 1.65) / 180;

  const pixelCount = srcData.length >>> 2;

  for (let p = 0; p < pixelCount; p++) {
    const i = p << 2;
    const r = srcData[i];
    const g = srcData[i + 1];
    const b = srcData[i + 2];
    const a = srcData[i + 3];

    if (a === 0 || (mask && mask[p] > 0)) {
      outData[i] = r;
      outData[i + 1] = g;
      outData[i + 2] = b;
      outData[i + 3] = a;
      continue;
    }

    const { h, s, l } = rgbToHsl(r, g, b);
    let weight = 0;

    if (isSourceChromatic) {
      const dh = hueDistance(h, srcHsl.h);
      if (dh < hueOuter) {
        const wHue = 1 - smoothstep(hueInner, hueOuter, dh);
        const wSat = smoothstep(satFloor, satFull, s);
        const wLumLow = smoothstep(0.03, 0.09, l);
        const wLumHigh = 1 - smoothstep(0.90, 0.97, l);
        weight = wHue * wSat * wLumLow * wLumHigh;
      }
    } else {
      // Neutral source color (white, gray, black): match low-saturation pixels by lightness.
      const wSat = 1 - smoothstep(0.12, 0.28, s);
      const dl = Math.abs(l - srcHsl.l);
      const wLum = 1 - smoothstep(achroLumInner, achroLumOuter, dl);
      weight = wSat * wLum;
    }

    if (weight <= 0.002) {
      outData[i] = r;
      outData[i + 1] = g;
      outData[i + 2] = b;
      outData[i + 3] = a;
      continue;
    }

    let newH = targetHsl.h;
    let newS = targetHsl.s;
    let newL = targetHsl.l;

    if (isTargetAchromatic) {
      const deltaL = l - refL;
      if (targetHsl.l >= 0.85) {
        // Blanco: keep crisp relief in bright range without flattening highlights.
        newS = 0.015;
        newL = clamp(0.87 + deltaL * 0.52, 0.54, 0.99);
      } else if (targetHsl.l <= 0.18) {
        // Negro: keep deep dark body while preserving specular edge sheen.
        newS = 0.03;
        newL = clamp(0.14 + deltaL * 0.48, 0.03, 0.42);
      } else {
        // Gris: neutral midtone centered on target lightness with full contrast.
        newS = Math.min(targetHsl.s, 0.03);
        newL = clamp(targetHsl.l + deltaL * 0.85, 0.12, 0.90);
      }
    } else if (l >= refL) {
      const hiT = (l - refL) / Math.max(0.01, 1 - refL);
      newL = targetHsl.l + (0.96 - targetHsl.l) * hiT * 0.82;
      newS = targetHsl.s * (1 - hiT * 0.45);
    } else {
      const shT = l / Math.max(0.01, refL);
      newL = Math.max(0.04, targetHsl.l * (0.18 + 0.82 * shT));
      newS = Math.min(1, targetHsl.s * (1.05 - 0.15 * (1 - shT)));
    }

    const nextRgb = hslToRgb(newH, newS, newL);
    const inv = 1 - weight;
    outData[i] = Math.round(r * inv + nextRgb.r * weight);
    outData[i + 1] = Math.round(g * inv + nextRgb.g * weight);
    outData[i + 2] = Math.round(b * inv + nextRgb.b * weight);
    outData[i + 3] = a; // Always preserve original alpha channel.
  }
}
