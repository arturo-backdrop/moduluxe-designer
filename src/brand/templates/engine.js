// ─────────────────────────────────────────────────────────────
// Drawing engine for the brand templates (ported from the Template Lab, rules approved by Arturo 2026-12-22).
// Everything here is a small function that paints on one canvas context `c.x`. The context `c` is:
//   { x, W, H, K (px per metre), b (brand), pal, say(note), padL, padR (px of pole faces at either end of the picture), wx (metres along the wall), noHero }
// The "what goes where" decisions live in layouts.js; this file only knows HOW to paint a ground, a ribbon, a photo, a logo and a headline.
// ─────────────────────────────────────────────────────────────
import { TUNE } from './tune.js';
import { lum, mix, tint, shade, rgba, contrast, inkOn, sat, hexToRgb, rgbToHex } from './color.js';

export const INK_D = '#101216';
export const FONT = 'Figtree, "Helvetica Neue", Arial, sans-serif';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const R = (x, y, w, h) => ({ x, y, w, h });
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** Look settings (the doc's "starting values"). */
export const P = { logoScale: TUNE.LOGO_SCALE, headScale: TUNE.HEAD_SCALE, margin: TUNE.MARGIN, gradient: TUNE.GRADIENT, motif: TUNE.MOTIF, autoCrop: true, maxWords: TUNE.MAX_WORDS, fx: 0.5, fy: 0.4 };

// ── palette and grounds ──────────────────────────────────
export function palette(b) {
  const base = b.primary; let acc = b.secondary;
  if (contrast(base, acc) < 1.5) acc = lum(base) > 0.5 ? shade(base, 0.55) : tint(base, 0.7);
  return { base, acc };
}
export const nearBlack = (b) => (lum(b.primary) < 0.6 ? mix('#0b0c10', b.primary, 0.14) : lum(b.secondary) < 0.25 ? shade(b.secondary, 0.35) : '#17171a');
export const paper = (b) => (lum(b.primary) > 0.6 ? b.primary : mix('#fbfaf7', b.primary, 0.04));
export const ink = (bg) => inkOn(bg);
/** Margin in px. */
export const mg = (c) => c.K * 0.10 * P.margin;
/**
 * The ground color of a surface: 'brand' | 'dark' | 'light' | 'accent'.
 * A multicolor logo is never recolored: when it would not read on the ground, the ground changes instead.
 */
export function tone(c, which) {
  const b = c.b; let col = which === 'dark' ? nearBlack(b) : which === 'light' ? paper(b) : which === 'accent' ? c.pal.acc : b.primary;
  const L = b.logo && b.logo.info;
  if (L && L.multi && which !== 'light' && contrast(col, L.main) < 2.2) {
    col = contrast(nearBlack(b), L.main) > contrast(paper(b), L.main) ? nearBlack(b) : paper(b);
    c.say('Multicolor logo: the ground changed instead of the logo.');
  }
  return col;
}
/** Solid ground with a soft light from the top and a little shade at the foot. */
export function solid(c, r, col) {
  const x = c.x, g = P.gradient; x.fillStyle = col; x.fillRect(r.x, r.y, r.w, r.h);
  x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
  const q = x.createRadialGradient(r.x + r.w / 2, r.y, 0, r.x + r.w / 2, r.y, Math.max(r.w, r.h) * 0.75);
  q.addColorStop(0, rgba('#ffffff', 0.22 * g)); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.fillRect(r.x, r.y, r.w, r.h);
  const l = x.createLinearGradient(0, r.y + r.h * 0.4, 0, r.y + r.h); l.addColorStop(0, 'rgba(0,0,0,0)'); l.addColorStop(1, `rgba(0,0,0,${0.26 * g})`); x.fillStyle = l; x.fillRect(r.x, r.y, r.w, r.h);
  x.restore();
}
/** A flowing ribbon in the lower part of r. It stays low so the logo above stays clean. `o.per` = a tighter wave for small surfaces. */
export function ribbon(c, r, ground, o = {}) {
  const x = c.x, b = c.b, dark = lum(ground) < 0.45, m = P.motif;
  const y0 = r.y + r.h - (o.per ? r.h * 0.2 : c.K * 0.56), amp = Math.min(r.h * 0.16, c.K * 0.3), per = c.K * (o.per || 2.1), ph = (o.ph || 0) + (o.per ? 0 : (c.wx || 0) / 2.1 * Math.PI * 2);
  const vivid = (h) => sat(h) > 0.35 && lum(h) > 0.05;
  const A = dark ? tint(vivid(b.primary) ? b.primary : b.secondary, 0.25) : vivid(b.primary) ? b.primary : c.pal.acc;
  const B = vivid(b.secondary) ? b.secondary : dark ? tint(A, 0.45) : tint(A, 0.4);
  x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
  const f = (X, k) => y0 + Math.sin(X / per * Math.PI * 2 + ph + k * 0.8) * amp * (1 - k * 0.14) + k * c.K * 0.09, step = Math.max(2, r.w / 90);
  for (let k = 2; k >= 0; k--) {
    const g = x.createLinearGradient(r.x, 0, r.x + r.w, 0);
    g.addColorStop(0, rgba(k % 2 ? B : A, 0.75 * m)); g.addColorStop(0.55, rgba(k % 2 ? A : B, 0.55 * m)); g.addColorStop(1, rgba(k % 2 ? B : A, 0.8 * m));
    const th = c.K * (0.2 - 0.04 * k);
    x.beginPath(); for (let X = 0; X <= r.w + step; X += step) { const y = f(X, k); X ? x.lineTo(r.x + X, y) : x.moveTo(r.x + X, y); }
    for (let X = r.w + step; X >= 0; X -= step) x.lineTo(r.x + X, f(X, k + 0.55) + th);
    x.closePath(); x.globalAlpha = dark ? 0.62 : 0.5; x.fillStyle = g; x.fill(); x.globalAlpha = 1;
    if (dark) {
      x.beginPath(); for (let X = 0; X <= r.w + step; X += step) { const y = f(X, k); X ? x.lineTo(r.x + X, y) : x.moveTo(r.x + X, y); }
      x.strokeStyle = rgba(tint(k % 2 ? B : A, 0.5), 0.85 * m); x.lineWidth = Math.max(1, c.K * 0.007); x.shadowColor = k % 2 ? B : A; x.shadowBlur = c.K * 0.07; x.stroke(); x.shadowBlur = 0;
    }
  }
  x.restore();
}
/** Paint r with a ground: 'solid' or 'ribbon'. */
export function paintGround(c, r, kind, col, o = {}) { solid(c, r, col); if (kind === 'ribbon') ribbon(c, r, col, o); }

// ── text ─────────────────────────────────────────────────
function wrap(x, text, maxW) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (x.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
  if (cur) lines.push(cur); return lines;
}
/** Fit `str` in `box`: the biggest size up to maxPx*headScale that fits in maxLines. Written as typed (no forced uppercase). Returns the rect drawn. */
export function text(c, str, box, o = {}) {
  if (!str) return null; const x = c.x;
  let size = (o.maxPx || c.K * 0.3) * (o.noScale ? 1 : P.headScale); const min = Math.max(8, size * 0.3), ml = o.maxLines || 3, weight = o.weight || 900, ls = o.lh || 1.06; let lines;
  for (;;) {
    x.font = `${weight} ${size}px ${FONT}`; lines = wrap(x, str, box.w);
    const w = Math.max(...lines.map((l) => x.measureText(l).width));
    if ((lines.length <= ml && lines.length * size * ls <= box.h && w <= box.w + 0.5) || size <= min) break;
    size -= Math.max(1, size * 0.04);
  }
  x.fillStyle = o.color || '#fff'; x.textBaseline = 'alphabetic'; x.textAlign = o.align === 'c' ? 'center' : o.align === 'r' ? 'right' : 'left';
  const th = lines.length * size * ls, top = o.va === 't' ? box.y : o.va === 'b' ? box.y + box.h - th : box.y + (box.h - th) / 2;
  const ax = o.align === 'c' ? box.x + box.w / 2 : o.align === 'r' ? box.x + box.w : box.x; let mw = 0;
  lines.forEach((l, i) => { if (!o.dry) x.fillText(l, ax, top + size * 0.84 + i * size * ls); mw = Math.max(mw, x.measureText(l).width); });
  return { x: o.align === 'c' ? ax - mw / 2 : o.align === 'r' ? ax - mw : ax, y: top, w: mw, h: th, size, lines: lines.length };
}
/** What may be written: a tagline up to MAX_WORDS words is a headline; a longer one is set complete and small; no tagline = logo only (the logo already says the name). */
export function copy(c) {
  const t = (c.b.tagline || '').trim(); if (!t) return { head: '', small: '' };
  if (t.split(/\s+/).length <= P.maxWords) return { head: t, small: '' };
  c.say('Long tagline: shown complete and small, not as a headline.'); return { head: '', small: t };
}

// ── logo ─────────────────────────────────────────────────
/** Trim the empty margins of a logo and read what the grounds need to know: main color, one color or several, original aspect. */
export function prepLogo(L) {
  if (!L) return null;
  const k = Math.min(1, 1400 / Math.max(L.w, L.h)), w = Math.max(1, Math.round(L.w * k)), h = Math.max(1, Math.round(L.h * k));
  const cv = makeCanvas(w, h), x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(L.img, 0, 0, w, h);
  let id; try { id = x.getImageData(0, 0, w, h); } catch (e) { return { img: L.img, w: L.w, h: L.h, info: { main: '#ffffff', multi: false, aspect: L.w / L.h } }; }
  const d = id.data, at = (a, b) => (b * w + a) * 4;
  const bins = new Array(12).fill(0); let n = 0, r = 0, g = 0, bl = 0, cnt = 0;
  for (let i = 0; i < d.length; i += 16) {
    if (d[i + 3] < 160) continue; cnt++; r += d[i]; g += d[i + 1]; bl += d[i + 2];
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), cc = mx - mn; if (cc < 60) continue;
    const hue = mx === d[i] ? ((d[i + 1] - d[i + 2]) / cc + 6) % 6 : mx === d[i + 1] ? (d[i + 2] - d[i]) / cc + 2 : (d[i] - d[i + 1]) / cc + 4; bins[Math.floor(hue * 2) % 12]++; n++;
  }
  const big = bins.map((v, i) => (v > n * 0.12 ? i : -1)).filter((i) => i >= 0);
  const multi = n > cnt * 0.2 && big.some((i) => big.some((j) => { const q = Math.abs(i - j); return Math.min(q, 12 - q) >= 2; }));
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[at(i, j) + 3] > 24) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
  if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const o = makeCanvas(x1 - x0 + 1, y1 - y0 + 1); o.getContext('2d').drawImage(cv, -x0, -y0);
  return { img: o, w: o.width, h: o.height, info: { main: cnt ? rgbToHex([r / cnt, g / cnt, bl / cnt]) : '#ffffff', multi, aspect: o.width / o.height } };
}
function monoLogo(b, col) {
  b._mono = b._mono || {}; if (b._mono[col]) return b._mono[col];
  const L = b.logo, cv = makeCanvas(L.w, L.h), x = cv.getContext('2d'); x.drawImage(L.img, 0, 0, L.w, L.h);
  x.globalCompositeOperation = 'source-in'; x.fillStyle = col; x.fillRect(0, 0, L.w, L.h); return (b._mono[col] = cv);
}
/** Paint the logo in `box` (anchored by ha/va). A single-color logo turns white or near-black when it would not read; a multicolor one keeps its colors. Never a box behind it. */
function drawLogo(c, box, o = {}) {
  const b = c.b, L = b.logo; if (!L) return null;
  const bg = o.bg || c.pal.base, info = L.info || {};
  let w = box.w, h = w * L.h / L.w; if (h > box.h) { h = box.h; w = h * L.w / L.h; }
  const ha = o.ha || 'c', va = o.va || 'm';
  const px = ha === 'l' ? box.x : ha === 'r' ? box.x + box.w - w : box.x + (box.w - w) / 2, py = va === 't' ? box.y : va === 'b' ? box.y + box.h - h : box.y + (box.h - h) / 2;
  let src = L.img;
  if (info.main && !info.multi && (contrast(bg, info.main) < 3 || (sat(info.main) < 0.28 && lum(bg) < 0.5))) src = monoLogo(b, inkOn(bg));
  c.x.imageSmoothingQuality = 'high'; c.x.drawImage(src, px, py, w, h);
  return { x: px, y: py, w, h };
}
/** Logo size by AREA, not width: a stacked logo and a very wide one feel equally big. */
function logoDims(c, box, area) {
  const L = c.b.logo; if (!L) return { w: 0, h: 0 };
  const a = L.w / L.h;
  if (a > TUNE.WIDE_LOGO_ASPECT) c.say(box.w / c.K < TUNE.NARROW_SURFACE_M ? 'Very wide logo on a narrow surface: ask the client for a compact or stacked version.' : 'Very wide logo: a compact or stacked version would read better.');
  const A = Math.max(1, a / 5) * area * P.logoScale * P.logoScale; let w = Math.sqrt(A * a), h = w / a; const k = Math.min(1, box.w / w, box.h / h);
  return { w: w * k, h: h * k };
}
/** Place the logo (or the company name when there is no logo) by area inside `box`. */
export function putLogo(c, box, area, o = {}) {
  if (!c.b.logo) return putName(c, box, area, o);
  const s = logoDims(c, box, area); if (!s.w) return null; const ha = o.ha || 'c', va = o.va || 'm';
  const r = R(ha === 'l' ? box.x : ha === 'r' ? box.x + box.w - s.w : box.x + (box.w - s.w) / 2, va === 't' ? box.y : va === 'b' ? box.y + box.h - s.h : box.y + (box.h - s.h) / 2, s.w, s.h);
  drawLogo(c, r, { bg: o.bg, ha: 'c', va: 'm' }); return r;
}
/** No logo given: the company name stands in for it. */
function putName(c, box, area, o) {
  const name = c.b.name; if (!name) return null;
  const hh = Math.min(box.h, Math.sqrt(area) * 0.3);
  return text(c, name, R(box.x, box.y + (o.va === 'b' ? box.h - hh : o.va === 't' ? 0 : (box.h - hh) / 2), box.w, hh), { color: ink(o.bg || c.pal.base), align: o.ha || 'c', va: 'm', weight: 900, maxPx: hh, maxLines: 2, noScale: true });
}
const logoMax = (c, o) => (c.b.logo && c.b.logo.w / c.b.logo.h > TUNE.WIDE_LOGO_ASPECT ? 0.9 : (o.max || 0.72));
/** A logo filling most of a brand surface: up to 72% of the width (90% for a very wide logo). */
export const heroLogo = (c, r, bg, o = {}) => putLogo(c, R(r.x + r.w * (1 - logoMax(c, o)) / 2, r.y, r.w * logoMax(c, o), r.h), Math.pow(Math.min(r.w, r.h * 1.3) * (o.k || 0.42), 2), { va: o.va, bg });

/** Logo above, copy below, as one block (same left edge, or both centered). */
export function lockup(c, box, o = {}) {
  const u = c.K, al = o.align || 'l', cp = o.copy || copy(c), col = o.ink, gap = u * 0.11; let y = box.y, h = 0;
  const area = o.area || Math.pow(u * 0.42, 2), lg = o.logo === false ? null : logoDims(c, R(0, 0, box.w, box.h * ((cp.head || (o.small !== false && cp.small)) ? 0.45 : 1)), area);
  const str = cp.head || (o.small === false ? '' : cp.small), small = !cp.head;
  const avail = box.h - (lg ? lg.h + gap : 0);
  const to = { maxPx: u * (small ? 0.085 : o.px || 0.3), noScale: small, maxLines: small ? 5 : o.lines || 4, color: col, align: al, va: 't', lh: small ? 1.25 : 1.04, weight: small ? 500 : undefined };
  const tb = R(box.x, 0, small ? Math.min(box.w, u * 1.25) : box.w, avail); if (small && al === 'c') tb.x = box.x + (box.w - tb.w) / 2;
  let d = str ? text(c, str, tb, { ...to, dry: true }) : null;
  if (d && small && d.size < u * 0.05) { d = null; c.say('Tagline left out: it would be too small to read.'); }
  h = (lg ? lg.h : 0) + (d ? (lg ? gap : 0) + d.h : 0);
  if (o.va === 'm') y = box.y + (box.h - h) / 2; if (o.va === 'b') y = box.y + box.h - h;
  if (lg) putLogo(c, R(box.x, y, box.w, lg.h), area, { ha: al, va: 't', bg: o.bg });
  if (d) text(c, str, { ...tb, y: y + (lg ? lg.h + gap : 0) }, to);
  return R(box.x, y, box.w, h);
}

// ── photos ───────────────────────────────────────────────
const heroOf = (c, i = 0) => (c.b.heroes[i] || null);
function rr(x, a, b, w, h, r) { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
/** Cover r with the hero, cropped around (fx, fy). */
function hero(c, r, o = {}) {
  const h = o.img || heroOf(c, o.i || 0), x = c.x; if (!h) return;
  x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
  const sw = h.w, sh = h.h, fx = o.fx ?? P.fx, fy = o.fy ?? P.fy, s = Math.max(r.w / sw, r.h / sh), dw = sw * s, dh = sh * s;
  x.imageSmoothingQuality = 'high'; x.drawImage(h.c, r.x - (dw - r.w) * fx, r.y - (dh - r.h) * fy, dw, dh); x.restore();
}
/** A tiny edge map of a hero (cached), to look for the calmest zone. */
function detail(h) {
  if (h._d) return h._d;
  const w = 96, k = Math.max(8, Math.round(96 * h.h / h.w)), t = makeCanvas(w, k), q = t.getContext('2d', { willReadFrequently: true }); q.drawImage(h.c, 0, 0, w, k);
  const d = q.getImageData(0, 0, w, k).data, l = new Float32Array(w * k), g = new Float32Array(w * k);
  for (let i = 0; i < l.length; i++) l[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  for (let j = 0; j < k; j++) for (let i = 0; i < w; i++) { const p = j * w + i; g[p] = Math.abs(l[p] - l[j * w + Math.min(w - 1, i + 1)]) + Math.abs(l[p] - l[Math.min(k - 1, j + 1) * w + i]); }
  return (h._d = { w, h: k, l, g });
}
function zoneCost(m, vx, vy, vw, vh, z) {
  const x0 = Math.floor((vx + z.x * vw) * m.w), x1 = Math.ceil((vx + (z.x + z.w) * vw) * m.w), y0 = Math.floor((vy + z.y * vh) * m.h), y1 = Math.ceil((vy + (z.y + z.h) * vh) * m.h); let n = 0, g = 0, s = 0, q = 0;
  for (let j = Math.max(0, y0); j < Math.min(m.h, y1); j++) for (let i = Math.max(0, x0); i < Math.min(m.w, x1); i++) { const p = j * m.w + i; n++; g += m.g[p]; s += m.l[p]; q += m.l[p] * m.l[p]; }
  n = n || 1; s /= n; return { g: g / n, sd: Math.sqrt(Math.max(0, q / n - s * s)) };
}
/**
 * A photo over the whole picture, with the crop and the text zone chosen together (calmest area high up, subject still visible).
 * mode: 'lockup' (logo + headline) | 'headline' (no logo) | 'logo' | 'clean' (nothing on it). `o.i` = which hero. Poles at the ends (c.padL / c.padR) get the photo too, but never text or logo.
 * A busy photo gets no text; if even the logo has no room it stays clean. Shade comes from the edge, in the photo's own color, only as strong as needed for 4.5:1.
 */
export function photo(c, o = {}) {
  const { W, H } = c, h = heroOf(c, o.i || 0), wide = W / H > 1.05, m = mg(c) * (wide ? 1.4 : 1), pl = (c.padL || 0) / W, pr = (c.padR || 0) / W;
  if (!h) { c.noHero = true; const g = tone(c, 'brand'); paintGround(c, R(0, 0, W, H), 'ribbon', g); if (o.mode !== 'clean') lockup(c, R(m + c.padL, m * 1.2, W - m * 2 - c.padL - c.padR, H * 0.5), { ink: ink(g), bg: g, copy: o.mode === 'logo' ? { head: '', small: '' } : undefined, logo: o.mode !== 'headline', px: o.px, align: o.align }); return; }
  const D = detail(h), s = Math.max(W / h.w, H / h.h), vw = W / (h.w * s), vh = H / (h.h * s), wl = !!(c.b.logo && c.b.logo.w / c.b.logo.h > TUNE.WIDE_LOGO_ASPECT);
  const zw = wide ? (wl ? 0.75 : 0.45) : 1, zh = o.mode === 'logo' ? (wide ? 0.36 : 0.28) : (o.zh || 0.4);
  // candidate zones, in fractions of the writable width (the picture minus the pole faces)
  let zones = [{ x: 0, y: 0, w: zw, h: zh, al: 'l', va: 't', p: 0 }];
  if (wide) zones.push({ x: 1 - zw, y: 0, w: zw, h: zh, al: 'l', va: 't', p: 0.004 }, { x: (1 - zw) / 2, y: 0, w: zw, h: zh, al: 'c', va: 't', p: 0.012 });
  zones.push({ x: 0, y: 1 - zh, w: zw, h: zh, al: 'l', va: 'b', p: o.bottom ? 0 : 0.05 });
  if (pl || pr) zones = zones.filter((z) => z.x === 0);                       // with a pole in the picture the text stays on the left of the panel, away from it
  zones.forEach((z) => { z.x = pl + z.x * (1 - pl - pr); z.w *= 1 - pl - pr; });
  const G = P.autoCrop ? [0, 0.25, 0.5, 0.75, 1] : null, xs = G && vw < 0.98 ? G : [P.fx], ys = G && vh < 0.98 ? G : [P.fy]; let best = null;
  const all = zoneCost(D, 0, 0, 1, 1, { x: 0, y: 0, w: 1, h: 1 }).g || 0.001;
  for (const fx of xs) for (const fy of ys) {
    const vx = (1 - vw) * fx, vy = (1 - vh) * fy, keep = zoneCost(D, vx, vy, vw, vh, { x: 0, y: 0, w: 1, h: 1 }).g / all;
    for (const z of zones) { const q = zoneCost(D, vx, vy, vw, vh, z), cost = q.g + q.sd * 0.12 + z.p - (o.mode === 'clean' ? 1 : wide ? 0.03 : 0.1) * Math.min(keep, 1.1) + Math.abs(fx - 0.5) * 0.006; if (!best || cost < best.cost) best = { cost, fx, fy, z, q }; }
  }
  if (o.variant && o.mode === 'clean') {                                     // the same photo again on another surface: another crop
    if (vw < 0.98) best.fx = [0.1, 0.9, 0.5][(o.variant - 1) % 3];
    if (vh < 0.98) best.fy = [0.2, 0.8, 0.5][(o.variant - 1) % 3];
  }
  const draw = () => hero(c, R(0, 0, W, H), { i: o.i || 0, fx: best.fx, fy: best.fy });
  draw(); if (o.mode === 'clean') return;
  let cp = o.mode === 'logo' ? { head: '', small: '' } : copy(c), logo = o.mode !== 'headline';
  c.busy = best.q.g + best.q.sd * 0.3;
  if (c.busy > TUNE.BUSY) {
    if (o.mode === 'logo') { if (c.busy > 0.15) { c.say('Photo too busy: left clean, no logo.'); return; } }
    else if (cp.head || cp.small) { cp = { head: '', small: '' }; logo = true; c.say('Photo too busy for text: logo only.'); }
  }
  if (!cp.head && !cp.small) logo = true;
  const z = best.z, zr = R(z.x * W, z.y * H, z.w * W, z.h * H);
  // shade from the edge, in the photo's own color, until the text contrast is enough
  const sample = () => {
    const t = makeCanvas(24, 24), q = t.getContext('2d', { willReadFrequently: true }); q.drawImage(c.x.canvas, zr.x, zr.y, zr.w, zr.h, 0, 0, 24, 24); const d = q.getImageData(0, 0, 24, 24).data; const a = [0, 0, 0], hs = [];
    for (let i = 0; i < d.length; i += 4) { const px = [d[i], d[i + 1], d[i + 2]]; px.forEach((v, k) => { a[k] += v / 576; }); hs.push(rgbToHex(px)); }
    hs.sort((p, q2) => lum(p) - lum(q2)); return { avg: rgbToHex(a), lo: hs[40], hi: hs[535] };
  };
  let st = sample(); const white = lum(st.avg) < 0.42, col = white ? '#ffffff' : INK_D, sh = white ? mix(st.avg, '#000000', 0.72) : mix(st.avg, '#ffffff', 0.8); let a = 0;
  while (contrast(col, white ? st.hi : st.lo) < 4.5 && a < ((cp.head || cp.small) ? 0.9 : 0.3)) {
    a += 0.15; draw(); const x = c.x, top = z.va === 't';
    const g = x.createLinearGradient(0, top ? 0 : H, 0, top ? Math.min(H, zr.h * 1.7) : H - zr.h * 1.7);
    g.addColorStop(0, rgba(sh, Math.min(1, a + 0.08))); g.addColorStop(0.55, rgba(sh, a)); g.addColorStop(1, rgba(sh, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H); st = sample();
  }
  lockup(c, R(zr.x + m, zr.y + m * (z.va === 't' ? 1.1 : 0), zr.w - m * 2, zr.h - m * 1.1), { ink: col, bg: white ? sh : '#f4f4f2', copy: cp, logo, align: o.align || z.al, va: z.va, px: o.px, lines: o.lines, area: o.area });
}
/** Draw `fn` on its own sub-picture and paste it into r of c. */
export function sub(c, r, fn) {
  const cv = makeCanvas(r.w, r.h), k = { ...c, x: cv.getContext('2d'), W: cv.width, H: cv.height, padL: 0, padR: 0, noHero: false }; fn(k); if (k.noHero) c.noHero = true; c.x.drawImage(cv, r.x, r.y, r.w, r.h);
}
export { hexToRgb };
