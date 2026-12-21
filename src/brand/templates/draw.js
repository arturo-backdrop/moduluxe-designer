// Drawing helpers shared by the recipes: grounds, decoration, text fitting, logo placement, hero fitting.
// A recipe receives one context `c` = { x (2d context), W, H, pm, pal, ch, brand, logo, lg (logo analysis), hero, rng, main, zone, ... }.
import { TUNE } from './tune.js';
import { contrast, lum, mix, tint, shade, rgba, inkOn, hexToRgb } from './color.js';
import { quietZone, underColor } from './analyze.js';

export const FONT = 'Figtree, "Helvetica Neue", Arial, sans-serif';
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Margin in px for a surface (metres, capped by the shorter side). */
export const marginPx = (c) => Math.min(TUNE.MARGIN_M * c.pm, Math.min(c.W, c.H) * 0.09);
/** The content zone of the surface (a door keeps its content above the handle). */
export const zoneOf = (c) => c.zone || { x: 0, y: 0, w: c.W, h: c.H };

// ── grounds and decoration ───────────────────────────────
/** Fill a rect with the brand ground. kind: 'diag' (default) | 'flat' | 'vert' | 'accent' (the secondary color). */
export function ground(c, r = { x: 0, y: 0, w: c.W, h: c.H }, kind = 'auto') {
  const { x, pal } = c, k = kind === 'auto' ? (c.ch === 'sober' ? 'vert' : 'diag') : kind;
  let g;
  if (k === 'flat') { x.fillStyle = pal.g1; x.fillRect(r.x, r.y, r.w, r.h); return; }
  if (k === 'accent') { x.fillStyle = pal.accent; x.fillRect(r.x, r.y, r.w, r.h); return; }
  if (k === 'vert') g = x.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  else g = x.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  g.addColorStop(0, pal.g1); g.addColorStop(1, pal.g2); x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h);
}
/** Style decoration on the ground, drawn BEFORE logo/text. sober: soft vignette; modern: a light glow; playful: bold accent shapes. */
export function decor(c, r = { x: 0, y: 0, w: c.W, h: c.H }, amount = 1) {
  const { x, pal, rng } = c; x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
  if (c.ch === 'sober') {
    const g = x.createRadialGradient(r.x + r.w / 2, r.y + r.h * 0.45, Math.min(r.w, r.h) * 0.2, r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.8);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${TUNE.VIGNETTE * amount})`); x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h);
  } else if (c.ch === 'modern') {
    const g = x.createRadialGradient(r.x + r.w * 0.2, r.y + r.h * 0.12, 0, r.x + r.w * 0.2, r.y + r.h * 0.12, Math.max(r.w, r.h) * 0.9);
    g.addColorStop(0, `rgba(255,255,255,${0.16 * amount})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h);
  } else {
    const n = TUNE.PLAYFUL_SHAPES;
    for (let i = 0; i < n; i++) {
      const cx = r.x + rng() * r.w, cy = r.y + rng() * r.h, rad = Math.min(r.w, r.h) * (0.18 + rng() * 0.3);
      x.fillStyle = rgba(i % 2 ? pal.accent : tint(pal.accent, 0.35), 0.5 * amount); x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill();
    }
  }
  x.restore();
}
/** A solid accent band. */
export function band(c, r, color = null) { c.x.fillStyle = color || c.pal.accent; c.x.fillRect(r.x, r.y, r.w, r.h); }
/** Soft gradient behind text so it stays readable over a photo. dir: where the scrim is DENSE: 'left'|'right'|'top'|'bottom'|'all'. */
export function scrim(c, r, dir, color, alpha = 0.6) {
  const { x } = c; let g;
  if (dir === 'all') { x.fillStyle = rgba(color, alpha); x.fillRect(r.x, r.y, r.w, r.h); return; }
  if (dir === 'left') g = x.createLinearGradient(r.x, 0, r.x + r.w, 0); else if (dir === 'right') g = x.createLinearGradient(r.x + r.w, 0, r.x, 0);
  else if (dir === 'top') g = x.createLinearGradient(0, r.y, 0, r.y + r.h); else g = x.createLinearGradient(0, r.y + r.h, 0, r.y);
  g.addColorStop(0, rgba(color, alpha)); g.addColorStop(1, rgba(color, 0)); x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h);
}
/** A soft elliptical pool of color (no hard edge), used behind text on a photo. */
export function pool(c, r, color, alpha = 0.5) {
  const { x } = c, cx = r.x + r.w / 2, cy = r.y + r.h / 2; x.save(); x.beginPath(); x.rect(0, 0, c.W, c.H); x.clip();
  x.translate(cx, cy); x.scale(r.w / 2, r.h / 2); const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, rgba(color, alpha)); g.addColorStop(0.55, rgba(color, alpha * 0.8)); g.addColorStop(1, rgba(color, 0)); x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore();
}
export function roundRect(x, px, py, w, h, rad) { x.beginPath(); x.moveTo(px + rad, py); x.arcTo(px + w, py, px + w, py + h, rad); x.arcTo(px + w, py + h, px, py + h, rad); x.arcTo(px, py + h, px, py, rad); x.arcTo(px, py, px + w, py, rad); x.closePath(); }

// ── text ─────────────────────────────────────────────────
const wght = (c) => (c.ch === 'sober' ? 500 : 900);
/**
 * Fit `text` in a box: as large as possible (at most `maxPx`), wrapped on words, at most `maxLines` lines.
 * @returns { lines, size, lh, w, h }
 */
export function fitText(x, text, bw, bh, { weight = 900, upper = false, maxLines = TUNE.HEADLINE_MAX_LINES, maxPx = 9999, lhMul = 1.08, track = 0 } = {}) {
  const t = upper ? text.toUpperCase() : text, words = t.split(/\s+/).filter(Boolean);
  const wrap = (size) => {
    x.font = `${weight} ${size}px ${FONT}`; if ('letterSpacing' in x) x.letterSpacing = `${track * size}px`;
    const lines = []; let cur = '';
    for (const w of words) { const nx = cur ? `${cur} ${w}` : w; if (x.measureText(nx).width <= bw || !cur) cur = nx; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    return { lines, widest: Math.max(...lines.map((l) => x.measureText(l).width)) };
  };
  let lo = 6, hi = Math.min(maxPx, bh), best = null;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2, { lines, widest } = wrap(mid), h = lines.length * mid * lhMul;
    if (widest <= bw && h <= bh && lines.length <= maxLines) { best = { lines, size: mid, lh: mid * lhMul, w: widest, h }; lo = mid; } else hi = mid;
  }
  if (!best) { const { lines, widest } = wrap(lo); best = { lines, size: lo, lh: lo * lhMul, w: Math.min(widest, bw), h: lines.length * lo * lhMul }; }
  if ('letterSpacing' in x) x.letterSpacing = '0px';
  return best;
}
/**
 * Draw text in a box (align 'l'|'c'|'r', vertical 't'|'m'|'b'). The color is chosen from what is under the box unless given.
 * @returns the rect actually used
 */
export function drawText(c, text, box, { align = 'l', va = 'm', color = null, upper = null, weight = null, maxPx, maxLines, track = 0 } = {}) {
  if (!text) return null;
  const { x } = c, w = weight || wght(c), up = upper == null ? c.ch === 'playful' || c.ch === 'sober' : upper;
  const f = fitText(x, text, box.w, box.h, { weight: w, upper: up, maxPx, maxLines, track: track || (c.ch === 'sober' ? 0.06 : 0) });
  const bx = box.x, by = va === 't' ? box.y : va === 'b' ? box.y + box.h - f.h : box.y + (box.h - f.h) / 2;
  const rect = { x: align === 'l' ? bx : align === 'r' ? bx + box.w - f.w : bx + (box.w - f.w) / 2, y: by, w: f.w, h: f.h };
  const col = color || inkOn(rgbHex(underColor(c.cv, rect).color));
  x.fillStyle = col; x.textBaseline = 'top'; x.textAlign = align === 'l' ? 'left' : align === 'r' ? 'right' : 'center'; x.font = `${w} ${f.size}px ${FONT}`;
  if ('letterSpacing' in x) x.letterSpacing = `${(track || (c.ch === 'sober' ? 0.06 : 0)) * f.size}px`;
  const ax = align === 'l' ? bx : align === 'r' ? bx + box.w : bx + box.w / 2;
  f.lines.forEach((ln, i) => x.fillText(ln, ax, by + i * f.lh + (f.lh - f.size) / 2));
  if ('letterSpacing' in x) x.letterSpacing = '0px';
  return rect;
}
const rgbHex = (v) => `#${v.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

// ── logo ─────────────────────────────────────────────────
/** Size of a "big" logo box (metres → px) on this surface. */
export const bigLogoBox = (c, r = zoneOf(c)) => ({ w: Math.min(r.w * TUNE.LOGO_BIG_W, TUNE.LOGO_BIG_MAX_M * c.pm), h: r.h * TUNE.LOGO_BIG_MAX_H });
export const smallLogoBox = (c, r = zoneOf(c)) => { const boost = c.lg && c.lg.shape === 'xwide' ? TUNE.LOGO_WIDE_BOOST : 1; return { w: Math.min(TUNE.LOGO_SMALL_M * boost * c.pm, r.w * Math.min(0.88, TUNE.LOGO_SMALL_MAX_FRAC * boost)), h: r.h * TUNE.LOGO_SMALL_MAX_H }; };
/**
 * Place the logo (or the company name when there is no logo) inside box {x,y,w,h}, anchored by ha 'l'|'c'|'r', va 't'|'m'|'b'.
 * If the area under it would make it hard to read, a soft plate is drawn behind it. Returns the logo rect.
 */
export function drawLogo(c, box, { ha = 'c', va = 'm', plate = 'auto' } = {}) {
  const { x } = c;
  if (!c.logo) return drawName(c, box, { ha, va });
  const ar = c.logo.w / c.logo.h; let w = box.w, h = w / ar; if (h > box.h) { h = box.h; w = h * ar; }
  const lx = ha === 'l' ? box.x : ha === 'r' ? box.x + box.w - w : box.x + (box.w - w) / 2, ly = va === 't' ? box.y : va === 'b' ? box.y + box.h - h : box.y + (box.h - h) / 2;
  const under = underColor(c.cv, { x: lx, y: ly, w, h }), lg = c.lg;
  const bad = lg && !lg.opaque && (contrast(lg.color, under.color) < TUNE.LOGO_MIN_CONTRAST || under.spread > TUNE.PLATE_BUSY);
  if (plate === true || (plate === 'auto' && bad)) {
    const pad = h * TUNE.PLATE_PAD, light = lg ? lg.lum < 0.35 : true;
    x.save(); x.fillStyle = light ? 'rgba(255,255,255,0.94)' : 'rgba(16,18,22,0.9)'; roundRect(x, lx - pad, ly - pad * 0.8, w + pad * 2, h + pad * 1.6, pad * 0.7); x.fill(); x.restore();
  }
  x.imageSmoothingQuality = 'high'; x.drawImage(c.logo.img, lx, ly, w, h);
  return { x: lx, y: ly, w, h };
}
/** The company name as a stand-in for a missing logo. */
function drawName(c, box, { ha, va }) {
  const name = c.brand.companyName; if (!name) return null;
  return drawText(c, name, box, { align: ha, va, maxLines: 2, weight: 900, upper: c.ch !== 'modern', maxPx: box.h });
}

// ── heroes ───────────────────────────────────────────────
/** Share of a hero lost when it covers a rect of aspect `ra`. */
export const cropLoss = (hero, ra) => { const a = hero.w / hero.h; return 1 - Math.min(a, ra) / Math.max(a, ra); };
/** Draw hero covering r (cropped around focus). */
export function drawCover(c, hero, r, focus = { x: 0.5, y: 0.5 }, zoom = 1) {
  const { x } = c, ra = r.w / r.h, a = hero.w / hero.h; let sw, sh;
  if (a > ra) { sh = hero.h / zoom; sw = sh * ra; } else { sw = hero.w / zoom; sh = sw / ra; }
  const sx = clamp(hero.w * focus.x - sw / 2, 0, hero.w - sw), sy = clamp(hero.h * focus.y - sh / 2, 0, hero.h - sh);
  x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip(); x.imageSmoothingQuality = 'high'; x.drawImage(hero.img, sx, sy, sw, sh, r.x, r.y, r.w, r.h); x.restore();
}
/** A soft stretched, darkened copy of the hero filling r (used around a hero that is kept whole). */
export function drawBackdrop(c, hero, r, dark = 0.35) {
  const t = makeCanvas(24, Math.max(2, Math.round(24 * r.h / r.w))); const tx = t.getContext('2d');
  const a = hero.w / hero.h, ra = r.w / r.h; let sw = hero.w, sh = hero.h; if (a > ra) sw = hero.h * ra; else sh = hero.w / ra;
  tx.drawImage(hero.img, (hero.w - sw) / 2, (hero.h - sh) / 2, sw, sh, 0, 0, t.width, t.height);
  const { x } = c; x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip(); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(t, r.x, r.y, r.w, r.h);
  x.fillStyle = `rgba(0,0,0,${dark})`; x.fillRect(r.x, r.y, r.w, r.h); x.restore();
}
/**
 * Fit a hero into r: cropped to fill (cover) when it loses at most TUNE.HERO_MAX_CROP, otherwise kept WHOLE and centred over a soft backdrop.
 * @returns { mode: 'cover'|'whole', placed: rect where the image sits }
 */
export function fitHero(c, hero, r, focus, { maxCrop = TUNE.HERO_MAX_CROP, align = 'c' } = {}) {
  if (cropLoss(hero, r.w / r.h) <= maxCrop) { drawCover(c, hero, r, focus); return { mode: 'cover', placed: r }; }
  drawBackdrop(c, hero, r);
  const s = Math.min(r.w / hero.w, r.h / hero.h), w = hero.w * s, h = hero.h * s;
  const px = r.x + (r.w - w) / 2, py = align === 't' ? r.y : align === 'b' ? r.y + r.h - h : r.y + (r.h - h) / 2;
  c.x.imageSmoothingQuality = 'high'; c.x.drawImage(hero.img, px, py, w, h);
  return { mode: 'whole', placed: { x: px, y: py, w, h } };
}
/** Focus point for a detail crop: the hero's subject, nudged per surface so neighbouring panels do not repeat the same crop. */
export const detailFocus = (c) => ({ x: Math.max(0.2, Math.min(0.8, c.hero.a.focus.x + (c.rng() - 0.5) * 0.5)), y: Math.max(0.2, Math.min(0.8, c.hero.a.focus.y + (c.rng() - 0.5) * 0.4)) });
export const detailZoom = (c) => TUNE.HERO_DETAIL_ZOOM * (0.8 + c.rng() * 0.5);
export { quietZone, underColor, lum, mix, tint, shade, rgba, inkOn, contrast, hexToRgb };
