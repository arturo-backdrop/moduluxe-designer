// Small color toolkit for the brand templates: contrast, shades, and the brand's "character" (sober / modern / playful).
import { TUNE } from './tune.js';

export const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const rgbToHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
/** WCAG relative luminance (0-1) of [r,g,b] or '#hex'. */
export const lum = (c) => { const [r, g, b] = typeof c === 'string' ? hexToRgb(c) : c; return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
/** WCAG contrast ratio (1-21). */
export const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
export const mix = (a, b, t) => { const A = typeof a === 'string' ? hexToRgb(a) : a, B = typeof b === 'string' ? hexToRgb(b) : b; return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); };
export const tint = (c, t) => mix(c, '#ffffff', t);
export const shade = (c, t) => mix(c, '#000000', t);
export function hsl(c) {
  const [r, g, b] = (typeof c === 'string' ? hexToRgb(c) : c).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360;
  return { h, s, l };
}
export const rgba = (c, a) => { const [r, g, b] = typeof c === 'string' ? hexToRgb(c) : c; return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`; };
/** HSV saturation (0-1) of a '#hex'. */
export const sat = (h) => { const [r, g, b] = hexToRgb(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
/** White or near-black, whichever reads better on `bg`. */
export const inkOn = (bg) => (contrast('#ffffff', bg) >= contrast('#101216', bg) ? '#ffffff' : '#101216');

/** 'sober' | 'modern' | 'playful', from the two brand colors (code only, no AI). */
export function inferCharacter(primary, secondary) {
  const p = hsl(primary), s = hsl(secondary || primary);
  const hueGap = Math.min(Math.abs(p.h - s.h), 360 - Math.abs(p.h - s.h));
  if (p.s < TUNE.SOBER_SAT || (p.l < TUNE.SOBER_DARK && p.s < 0.7) || p.l > 0.9) return 'sober';
  const lively = p.l > 0.3 && p.l < 0.78;                      // a dark navy or a pale tint is never "playful"
  if (lively && ((p.s > TUNE.PLAYFUL_SAT && s.s > 0.5 && hueGap > 50) || p.s > 0.85)) return 'playful';
  return 'modern';
}

/** Cheap seeded random (mulberry32) so a brand always gets the same look. */
export function rngFrom(str) {
  let h = 1779033703 ^ String(str).length;
  for (let i = 0; i < String(str).length; i++) { h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  rng.seed = (h ^ (h >>> 16)) >>> 0;
  return rng;
}
