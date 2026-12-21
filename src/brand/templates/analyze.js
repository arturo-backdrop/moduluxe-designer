// Pixel analysis for the brand templates. Everything runs on a small copy (TUNE.ANALYSIS_PX) so it is cheap.
import { TUNE } from './tune.js';
import { lum } from './color.js';

const small = (img, w, h, maxPx) => {
  const k = Math.min(1, maxPx / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, cw, ch);
  return { cv, x, cw, ch };
};
const readData = (x, w, h) => { try { return x.getImageData(0, 0, w, h).data; } catch (e) { return null; } };

/**
 * What a logo looks like: its average color (opaque pixels only) and brightness, whether it has transparency, and its shape.
 * { color:[r,g,b], lum, opaque, aspect, shape: 'vertical'|'square'|'wide'|'xwide' }
 * `opaque` = the picture has no transparent pixels (a logo on its own background): it is drawn as it is, without a plate.
 */
export function analyzeLogo(logo) {
  if (!logo) return null;
  const { cw, ch, x } = small(logo.img, logo.w, logo.h, 96), d = readData(x, cw, ch);
  const aspect = logo.w / logo.h, shape = aspect < 0.8 ? 'vertical' : aspect < 1.7 ? 'square' : aspect < 4 ? 'wide' : 'xwide';
  if (!d) return { color: [40, 40, 40], lum: 0.03, opaque: false, aspect, shape, bg: null };
  let r = 0, g = 0, b = 0, n = 0, clear = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 24) { clear++; continue; } const a = d[i + 3] / 255; r += d[i] * a; g += d[i + 1] * a; b += d[i + 2] * a; n += a; }
  const opaque = clear < cw * ch * 0.01;
  const color = n ? [r / n, g / n, b / n] : [40, 40, 40];
  let bg = null;
  if (opaque) { const px = (cx, cy) => { const o = (cy * cw + cx) * 4; return [d[o], d[o + 1], d[o + 2]]; }; const cs = [px(0, 0), px(cw - 1, 0), px(0, ch - 1), px(cw - 1, ch - 1)]; bg = cs[0].map((_, i) => cs.reduce((s, c) => s + c[i], 0) / 4); }
  return { color, lum: lum(color), opaque, aspect, shape, bg };
}

/**
 * Is this hero usable, and where is its subject? Looks at a ~256px copy:
 *   too small  -> skipped;   too busy / text-like / noisy (many strong edges everywhere) -> skipped.
 * { ok, reason, busy, textBlocks, focus:{x,y} (0-1, where the detail is), avgLum (0-1), aspect }
 */
export function analyzeHero(hero) {
  const aspect = hero.w / hero.h;
  if (Math.min(hero.w, hero.h) < TUNE.HERO_MIN_PX) return { ok: false, reason: 'too small', aspect };
  const { cw, ch, x } = small(hero.img, hero.w, hero.h, TUNE.ANALYSIS_PX), d = readData(x, cw, ch);
  if (!d) return { ok: true, reason: '', busy: 0, textBlocks: 0, focus: { x: 0.5, y: 0.5 }, avgLum: 0.5, aspect };
  const L = new Float32Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) L[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
  const G = new Float32Array(cw * ch); let strong = 0, sum = 0;
  for (let y = 1; y < ch - 1; y++) for (let xx = 1; xx < cw - 1; xx++) {
    const i = y * cw + xx, gx = L[i + 1] - L[i - 1], gy = L[i + cw] - L[i - cw], g = Math.hypot(gx, gy);
    G[i] = g; sum += g; if (g > 0.18) strong++;
  }
  const n = (cw - 2) * (ch - 2), busy = strong / n;
  // text / noise: many small blocks where strong edges are dense AND the brightness flips often (letters, grain)
  const B = 8; let blocks = 0, texty = 0, fx = 0, fy = 0, fw = 0, avg = 0;
  for (let by = 0; by + B <= ch; by += B) for (let bx = 0; bx + B <= cw; bx += B) {
    let e = 0, flips = 0, m = 0;
    for (let y = by; y < by + B; y++) for (let xx = bx; xx < bx + B; xx++) { const i = y * cw + xx; m += L[i]; if (G[i] > 0.18) e++; if (xx > bx && (L[i] - 0.5) * (L[i - 1] - 0.5) < 0 && Math.abs(L[i] - L[i - 1]) > 0.12) flips++; }
    blocks++; avg += m / (B * B);
    if (e / (B * B) > 0.28 && flips > B * 1.1) texty++;
    const w = e / (B * B); fx += (bx + B / 2) * w; fy += (by + B / 2) * w; fw += w;
  }
  const textBlocks = blocks ? texty / blocks : 0;
  const focus = fw > 0 ? { x: Math.max(0.25, Math.min(0.75, fx / fw / cw)), y: Math.max(0.25, Math.min(0.75, fy / fw / ch)) } : { x: 0.5, y: 0.5 };
  let reason = '';
  if (busy > TUNE.HERO_BUSY_MAX) reason = 'too busy';
  else if (textBlocks > TUNE.HERO_TEXT_BLOCKS_MAX) reason = 'looks like text or noise';
  return { ok: !reason, reason, busy, textBlocks, focus, avgLum: blocks ? avg / blocks : 0.5, aspect };
}

/**
 * Where is a canvas region quiet (flat, no detail), so a headline can sit there?
 * Looks for the w×h px rectangle inside `rect` with the least edges and brightness spread; `prefer` nudges toward a side.
 * @returns { x, y, w, h, lum (0-1 mean brightness there), spread (0-1), cost }
 */
export function quietZone(cv, rect, w, h, prefer = null) {
  const SC = 48 / Math.max(rect.w, rect.h), gw = Math.max(4, Math.round(rect.w * SC)), gh = Math.max(4, Math.round(rect.h * SC));
  const t = document.createElement('canvas'); t.width = gw; t.height = gh;
  const tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(cv, rect.x, rect.y, rect.w, rect.h, 0, 0, gw, gh);
  const d = readData(tx, gw, gh);
  if (!d) return { x: rect.x, y: rect.y, w, h, lum: 0.5, spread: 0, cost: 0 };
  const L = new Float32Array(gw * gh), G = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) L[i] = lum([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; G[i] = Math.abs(L[Math.min(gw * gh - 1, i + 1)] - L[i]) + Math.abs(L[Math.min(gw * gh - 1, i + gw)] - L[i]); }
  const cwid = Math.max(1, Math.min(gw, Math.round(w * gw / rect.w))), chei = Math.max(1, Math.min(gh, Math.round(h * gh / rect.h)));
  let best = null;
  for (let y = 0; y + chei <= gh; y++) for (let x = 0; x + cwid <= gw; x++) {
    let s = 0, s2 = 0, e = 0;
    for (let yy = y; yy < y + chei; yy++) for (let xx = x; xx < x + cwid; xx++) { const v = L[yy * gw + xx]; s += v; s2 += v * v; e += G[yy * gw + xx]; }
    const cnt = cwid * chei, m = s / cnt, spread = Math.sqrt(Math.max(0, s2 / cnt - m * m)), edge = e / cnt;
    let cost = edge * 2 + spread * 1.5;
    if (prefer) cost += prefer(x / Math.max(1, gw - cwid), y / Math.max(1, gh - chei)) * 0.04;
    if (!best || cost < best.cost) best = { cost, m, spread, x, y };
  }
  return { x: rect.x + (best.x / gw) * rect.w, y: rect.y + (best.y / gh) * rect.h, w, h, lum: best.m, spread: best.spread, cost: best.cost };
}

/** Average color [r,g,b] and brightness spread of a rect of a canvas (what a logo or text would sit on). */
export function underColor(cv, rect) {
  const gw = 12, gh = 12, t = document.createElement('canvas'); t.width = gw; t.height = gh;
  const tx = t.getContext('2d', { willReadFrequently: true });
  tx.drawImage(cv, Math.max(0, rect.x), Math.max(0, rect.y), Math.max(1, rect.w), Math.max(1, rect.h), 0, 0, gw, gh);
  const d = readData(tx, gw, gh); if (!d) return { color: [128, 128, 128], spread: 0 };
  let r = 0, g = 0, b = 0, s = 0, s2 = 0; const N = gw * gh;
  for (let i = 0; i < N; i++) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; const v = lum([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]); s += v; s2 += v * v; }
  const m = s / N;
  return { color: [r / N, g / N, b / N], spread: Math.sqrt(Math.max(0, s2 / N - m * m)) };
}
