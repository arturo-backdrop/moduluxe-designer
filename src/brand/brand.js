// ─────────────────────────────────────────────────────────────
// "Brand your booth": dress the empty surfaces of a finished booth with a customer's brand.
//
// For now the brand comes from pasted JSON (no website scraping, no proxy, no AI):
//   { "logo": "url", "primaryColor": "#HEX", "secondaryColor": "#HEX", "companyName": "name", "tagLine": "tagline", "heroImages": ["url", …] }
//
// Pipeline: parseBrand (text → brand) → planBrand (scene graph + brand → canvases → gfx per face) → applyPatches (items in → items out).
// The canvases go through the normal graphics pipeline (store.registerImage), so undo, autosave and saving a design just work.
//
// Templates are small pluggable rules in RULES. Two exist today:
//   logo   solid primaryColor background with the logo centred at LOGO_SCALE of the surface
//   hero   a hero image kept whole (original aspect ratio) on ONE panel, as large as fits; the user can move and scale it afterwards
// Later rules (per surface type, multi-panel graphics…) are added to RULES and to `assign`, nothing else changes.
// ─────────────────────────────────────────────────────────────
import { registerImage } from '../three/graphics/store.js';
import { layout } from '../three/graphics/layout.js';
import { splitKey, newId, baseFace } from '../three/graphics/common.js';
import { classify } from './roles.js';

/** Logo size on a logo card, as a fraction of the surface (the logo is fitted inside a box this big). Tweak freely. */
export const LOGO_SCALE = 0.6;
/** Surfaces narrower than this (metres) are not dressed. Tiny on purpose: tower sides (~0.3 m) and corner poles (~0.04 m) take graphics too; the graphics engine already drops slivers. */
export const MIN_SURFACE_W = 0.02;
/** A surface at least this big counts as a "large wall panel" and is the first to receive a hero image. */
export const LARGE_W = 0.8, LARGE_H = 1.2;
/** Logo background removal: edge-connected pixels whose darkest channel is at least this (0-255) count as "white". */
export const WHITE_MIN = 232;
/** Pixels this close to the cleared area, and between FEATHER_MIN and WHITE_MIN, are faded out softly (no white halo around the logo). */
export const FEATHER_MIN = 150, FEATHER_PX = 2;
/** Give up (keep the original) if more than MAX_CLEARED of the logo's own area (the box around what is left) would be cleared, less than MIN_WHITE_BORDER of its border is white, or less than MIN_KEPT of the image is left. */
export const MAX_CLEARED = 0.6, MIN_WHITE_BORDER = 0.9, MIN_KEPT = 0.005;
/** Longest side of a hero image kept whole, in pixels. */
export const HERO_PX = 2048;
/** Longest side of a rendered card, in pixels. */
export const MAX_CARD_PX = 1536;
export const STYLES = [
  { id: 'mix', label: 'Mix', hint: 'Photos on the big panels, logo on the rest' },
  { id: 'logo', label: 'Logo on color', hint: 'Your color with your logo everywhere' },
  { id: 'photos', label: 'Photos', hint: 'Hero photos on every large panel' },
];
export const SAMPLE_JSON = JSON.stringify({
  logo: 'sample:logo', primaryColor: '#0B3C5D', secondaryColor: '#F2A900', companyName: 'Northwind Labs', tagLine: 'Better booths, faster',
  heroImages: ['sample:hero1', 'sample:hero2'],
}, null, 2);

// ── parsing ──────────────────────────────────────────────
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const normHex = (v) => { const m = typeof v === 'string' && HEX.exec(v.trim()); if (!m) return null; let h = m[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join(''); return `#${h.toLowerCase()}`; };
const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Pasted text often comes from Markdown or rich text: trailing backslashes, "\:" escapes, "&#x20;" entities, curly quotes, non-breaking spaces.
 * Clean those up so JSON.parse sees plain JSON.
 */
export function cleanPasted(raw) {
  let t = String(raw || '');
  for (let i = 0; i < 2; i++) {                                                 // twice: "&amp;#x20;" needs two passes
    t = t.replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
      .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }
  return t
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u00A0\u2000-\u200B\u202F\uFEFF]/g, ' ')
    .replace(/\\[ \t]*$/gm, '')                                                 // a backslash that ends a line (Markdown line break)
    .replace(/\\(?!["\\/bfnrtu])/g, '')                                         // "\:" "\_" "\-"… (Markdown escapes); real JSON escapes stay
    .replace(/^```(?:json)?\s*|\s*```$/g, '');                                   // a code fence around it
}
const lineOf = (src, msg) => { const m = /position (\d+)/.exec(msg || ''); if (!m) return ''; const pos = +m[1], line = src.slice(0, pos).split('\n').length; return ` (around line ${line})`; };

/**
 * Pasted text → { brand, notices, error }. Never throws: whatever is usable is kept, the rest becomes a notice.
 * `error` is set only when nothing usable is left (not JSON at all, or no logo, color or image).
 */
export function parseBrand(raw) {
  const notices = [];
  let obj = null, src = cleanPasted(raw).trim(), why = '';
  if (!src) return { brand: null, notices, error: 'Paste your brand JSON first.' };
  try { obj = JSON.parse(src); } catch (e) {
    why = lineOf(src, e.message);
    const a = src.indexOf('{'), b = src.lastIndexOf('}');                  // people paste with a sentence around it
    if (a >= 0 && b > a) { try { obj = JSON.parse(src.slice(a, b + 1)); } catch (e2) { why = lineOf(src.slice(a, b + 1), e2.message); } }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { brand: null, notices, error: `That is not valid JSON${why}. Check for a missing comma or quote; it should look like the example.` };
  const brand = { logo: text(obj.logo), primaryColor: normHex(obj.primaryColor), secondaryColor: normHex(obj.secondaryColor), companyName: text(obj.companyName), tagLine: text(obj.tagLine), heroImages: [] };
  if (obj.logo != null && !brand.logo) notices.push('"logo" should be an image address.');
  if (obj.primaryColor != null && !brand.primaryColor) notices.push('"primaryColor" is not a valid color (use something like #0B3C5D).');
  if (obj.secondaryColor != null && !brand.secondaryColor) notices.push('"secondaryColor" is not a valid color (use something like #F2A900).');
  if (obj.heroImages != null && !Array.isArray(obj.heroImages)) notices.push('"heroImages" should be a list of image addresses.');
  if (Array.isArray(obj.heroImages)) {
    brand.heroImages = obj.heroImages.map(text).filter(Boolean);
    if (brand.heroImages.length !== obj.heroImages.length) notices.push('Some entries in "heroImages" were empty and were skipped.');
  }
  const missing = ['logo', 'primaryColor', 'secondaryColor', 'companyName', 'tagLine'].filter((k) => !brand[k]);
  if (!brand.heroImages.length) missing.push('heroImages');
  if (missing.length) notices.push(`Missing: ${missing.join(', ')}. We will use what is there.`);
  if (!brand.logo && !brand.heroImages.length && !brand.primaryColor) return { brand: null, notices, error: 'We need at least a logo, a primary color or one hero image to work with.' };
  return { brand, notices, error: null };
}

// ── images ───────────────────────────────────────────────
// Built-in sample (so the flow can be tried without hosting anything): generated, no network.
function sampleSvg(kind, brand) {
  const p = brand.primaryColor || '#0B3C5D', s = brand.secondaryColor || '#F2A900';
  const svg = {
    logo: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="240" viewBox="0 0 800 240"><circle cx="120" cy="120" r="84" fill="${s}"/><path d="M78 150l42-72 42 72z" fill="#fff"/><text x="230" y="140" font-family="Arial,sans-serif" font-weight="700" font-size="64" fill="#fff">NORTHWIND</text></svg>`,
    hero1: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p}"/><stop offset="1" stop-color="${s}"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="1150" cy="330" r="260" fill="#fff" fill-opacity=".18"/><circle cx="500" cy="720" r="340" fill="#fff" fill-opacity=".12"/></svg>`,
    hero2: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><defs><linearGradient id="g" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s}"/><stop offset="1" stop-color="${p}"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><path d="M0 760 L520 420 L900 640 L1300 300 L1600 520 V1000 H0z" fill="#fff" fill-opacity=".2"/></svg>`,
  }[kind];
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
const isSvgUrl = (u) => /^data:image\/svg/i.test(u) || /\.svg(\?|#|$)/i.test(u);
/**
 * An SVG without width/height (only a viewBox) has no size in some browsers, and a small one rasterizes blurry.
 * Read its text, give it an explicit size (longest side SVG_PX) and return a data URL; null if it cannot be read.
 */
const SVG_PX = 1600;
async function sizedSvgUrl(url) {
  let txt;
  if (url.startsWith('data:')) { const i = url.indexOf(','); txt = /;base64/i.test(url.slice(0, i)) ? atob(url.slice(i + 1)) : decodeURIComponent(url.slice(i + 1)); }
  else { const r = await fetch(url, { mode: 'cors' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); txt = await r.text(); }
  const tag = /<svg\b[^>]*>/i.exec(txt); if (!tag) throw new Error('not an SVG');
  const num = (name) => { const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)\\s*(px)?\\s*["']`, 'i').exec(tag[0]); return m ? parseFloat(m[1]) : 0; };   // "100%" and "10em" do not count
  const vb = /viewBox\s*=\s*["']\s*([-0-9.eE]+)[\s,]+([-0-9.eE]+)[\s,]+([-0-9.eE]+)[\s,]+([-0-9.eE]+)\s*["']/i.exec(tag[0]);
  let w = num('width'), h = num('height');
  if (vb) { const vw = parseFloat(vb[3]), vh = parseFloat(vb[4]); if (vw > 0 && vh > 0) { if (!w && !h) { w = vw; h = vh; } else if (!h) h = (w * vh) / vw; else if (!w) w = (h * vw) / vh; } }
  if (!w || !h) throw new Error('the SVG has no width, height or viewBox');
  const k = SVG_PX / Math.max(w, h);
  const head = tag[0].replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/<svg\b/i, `<svg width="${Math.round(w * k)}" height="${Math.round(h * k)}"`);
  const out = txt.replace(tag[0], head);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(out)}`;
}
/** Load an image. Resolves { img, w, h } or null (CORS, 404…); `fails` collects a readable reason. */
async function loadImage(url, label, brand, fails) {
  let src = url.startsWith('sample:') ? sampleSvg(url.slice(7), brand) : url, svgErr = null;
  if (isSvgUrl(src)) { try { src = await sizedSvgUrl(src); } catch (e) { svgErr = e; } }   // on failure still try it as a plain image below
  return new Promise((resolve) => {
    const img = new Image();
    if (!/^(data|blob):/.test(src)) img.crossOrigin = 'anonymous';           // without it the canvas would be tainted and the texture unusable
    const timer = setTimeout(() => { fails.push(`${label} took too long to load.`); resolve(null); }, 15000);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth ? { img, w: img.naturalWidth, h: img.naturalHeight || img.naturalWidth } : (fails.push(`${label} has no size${svgErr ? ` (${svgErr.message})` : ''}. For an SVG, it needs a width and height or a viewBox.`), null)); };
    img.onerror = async () => {
      clearTimeout(timer);
      // tell a wrong address from a website that refuses other sites: a no-cors request only fails when the address cannot be reached at all
      let reachable = true;
      if (!/^(data|blob):/.test(src)) { try { await fetch(src, { mode: 'no-cors', cache: 'no-store' }); } catch (e) { reachable = false; } }
      console.info('[brand] could not load', label, src.slice(0, 200), reachable ? '(reachable: blocked by CORS or not an image)' : '(unreachable)');
      const why = svgErr ? ` (${svgErr.message})` : '';
      fails.push(reachable
        ? `${label} could not be used${why}: the website answered but does not let other sites use its images (CORS), or the link is not an image file. Upload-free fix: use another link, or paste the image as a data: URL.`
        : `${label} could not be reached${why}: check the address for typos (${src.slice(0, 80)}).`);
      resolve(null);
    };
    img.src = src;
  });
}
export async function loadBrandImages(brand) {
  const fails = [];
  let logo = brand.logo ? await loadImage(brand.logo, 'The logo', brand, fails) : null;
  if (logo) logo = removeLogoBackground(logo) || logo;
  const heroes = (await Promise.all(brand.heroImages.map((u, i) => loadImage(u, `Hero image ${i + 1}`, brand, fails)))).filter(Boolean);
  return { logo, heroes, fails };
}

/**
 * A JPG logo comes with a white background that would show as a plate on a colored card. Make the white that touches the image border transparent
 * (flood fill from the border, so whites inside the logo stay), with a soft edge. Returns { img, w, h } (a canvas) or null to keep the original:
 * already transparent, no clear white border, or it would clear too much.
 */
export function removeLogoBackground(src) {
  const MAXPX = 1600, k = Math.min(1, MAXPX / Math.max(src.w, src.h)), w = Math.max(1, Math.round(src.w * k)), h = Math.max(1, Math.round(src.h * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d', { willReadFrequently: true });
  try { x.drawImage(src.img, 0, 0, w, h); var data = x.getImageData(0, 0, w, h); } catch (e) { return null; }
  const d = data.data, N = w * h;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return null;                 // it already has transparency
  const m = (i) => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  let white = 0, border = 0;
  const edge = (i) => { const px = i % w, py = (i / w) | 0; return px === 0 || py === 0 || px === w - 1 || py === h - 1; };
  for (let i = 0; i < N; i++) if (edge(i)) { border++; if (m(i) >= WHITE_MIN) white++; }
  if (white / border < MIN_WHITE_BORDER) return null;                                // no clear white border
  const clear = new Uint8Array(N), stack = [];
  for (let i = 0; i < N; i++) if (edge(i) && m(i) >= WHITE_MIN) { clear[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), px = i % w, py = (i / w) | 0;
    for (const j of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1]) if (j >= 0 && !clear[j] && m(j) >= WHITE_MIN) { clear[j] = 1; stack.push(j); }
  }
  // how much of the logo's own area (the box around what is left) would go: a logo with wide margins is fine, one that turns to dust is not
  let x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0;
  for (let i = 0; i < N; i++) if (!clear[i]) { const px = i % w, py = (i / w) | 0; kept++; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  if (kept < N * MIN_KEPT) return null;                                              // nothing left
  let inBox = 0; for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) inBox += clear[py * w + px];
  if (inBox / ((x1 - x0 + 1) * (y1 - y0 + 1)) > MAX_CLEARED) return null;            // would eat the logo
  for (let i = 0; i < N; i++) if (clear[i]) d[i * 4 + 3] = 0;
  // soft edge: grayish pixels next to the cleared area fade with how white they are
  let frontier = [];
  for (let i = 0; i < N; i++) if (clear[i]) frontier.push(i);
  const seen = new Uint8Array(N);
  for (let step = 0; step < FEATHER_PX; step++) {
    const next = [];
    for (const i of frontier) {
      const px = i % w, py = (i / w) | 0;
      for (const j of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1]) {
        if (j < 0 || clear[j] || seen[j]) continue;
        seen[j] = 1; const mm = m(j);
        if (mm > FEATHER_MIN) d[j * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, (WHITE_MIN - mm) / (WHITE_MIN - FEATHER_MIN))) ) || 0;
        next.push(j);
      }
    }
    frontier = next;
  }
  x.putImageData(data, 0, 0);
  return { img: cv, w, h };
}

// ── template rules ───────────────────────────────────────
const cardSize = (aspect) => (aspect >= 1 ? { cw: MAX_CARD_PX, ch: Math.max(8, Math.round(MAX_CARD_PX / aspect)) } : { cw: Math.max(8, Math.round(MAX_CARD_PX * aspect)), ch: MAX_CARD_PX });
const makeCanvas = (aspect) => { const { cw, ch } = cardSize(aspect), c = document.createElement('canvas'); c.width = cw; c.height = ch; return c; };
const isDark = (hex) => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return 0.299 * r + 0.587 * g + 0.114 * b < 150; };

export const RULES = {
  /** Solid fill (primaryColor) with the logo centred at LOGO_SCALE. Without a logo (or with "No logo") the company name stands in. */
  logo({ aspect, brand, logo, useLogo }) {
    const cv = makeCanvas(aspect), x = cv.getContext('2d'), W = cv.width, H = cv.height;
    const bg = brand.primaryColor || brand.secondaryColor || '#ffffff';
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    if (logo && useLogo) {
      const s = Math.min((W * LOGO_SCALE) / logo.w, (H * LOGO_SCALE) / logo.h), w = logo.w * s, h = logo.h * s;
      x.imageSmoothingQuality = 'high'; x.drawImage(logo.img, (W - w) / 2, (H - h) / 2, w, h);
    } else if (brand.companyName) {
      x.fillStyle = isDark(bg) ? '#ffffff' : '#111111'; x.textAlign = 'center'; x.textBaseline = 'middle';
      let size = Math.min(H, W) * 0.14; x.font = `700 ${size}px Figtree, Arial, sans-serif`;
      const wide = W * LOGO_SCALE; if (x.measureText(brand.companyName).width > wide) { size *= wide / x.measureText(brand.companyName).width; x.font = `700 ${size}px Figtree, Arial, sans-serif`; }
      x.fillText(brand.companyName, W / 2, H / 2);
    }
    return cv;
  },
  /** The hero image as it is (whole, original aspect ratio, capped at HERO_PX): it is placed on one panel uncropped, and the user can move and scale it in the Graphic editor. */
  hero({ hero }) {
    const k = Math.min(1, HERO_PX / Math.max(hero.w, hero.h)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(hero.w * k)); cv.height = Math.max(1, Math.round(hero.h * k));
    const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(hero.img, 0, 0, cv.width, cv.height);
    return cv;
  },
};

// ── which surface gets which rule ────────────────────────
const sigOf = (g) => [g.img, g.cx, g.oy, g.scale, g.bw, g.bh, g.fit, g.deg, g.rot].join('|');
/** Is this a graphic Brand made and nobody touched since? */
export const isAutoBrand = (g) => !!(g && g.brand && g.img && g.brand.sig === sigOf(g));
/** Did Brand make it, and has someone edited it since? */
export const isEditedBrand = (g) => !!(g && g.brand && g.img && g.brand.sig !== sigOf(g));
export const hasBrandGfx = (items) => items.some((i) => Object.values(i.gfx || {}).some((g) => g && g.brand));

/** Surfaces of the booth that could be dressed, with their size and role: [{ key, uid, face, w, h, L, role, stack }] (see roles.js; templates do not use the role yet). */
export function surfaces(graph) {
  const out = [];
  for (const [key, geo] of graph.geo) {
    const { uid, face } = splitKey(key), it = graph.itemByUid.get(uid);
    if (!it || geo.w < MIN_SURFACE_W || geo.hasFabric === false || /led/i.test(it.modelId || '')) continue;
    const L = layout([key], graph.geo);
    if (L.h < 0.2) continue;
    out.push({ key, uid, face, w: L.stripW, h: L.h, L, pos: [geo.L.x + geo.R.x, geo.L.z + geo.R.z] });
  }
  const roles = classify(out, graph);
  for (const s of out) Object.assign(s, roles.get(s.key));
  return out.sort((a, b) => (a.pos[0] - b.pos[0]) || (a.pos[1] - b.pos[1]) || (a.key < b.key ? -1 : 1));
}
const isLarge = (s) => s.w >= LARGE_W && s.h >= LARGE_H;

/**
 * Decide a rule for every surface (key -> 'hero' | 'logo' | null). Pluggable: add rules here (per surface type, multi-panel…).
 * Each hero image goes whole on ONE panel: the large wall panel (fronts first) whose proportions are closest to the image, so little is left empty.
 * Every other surface gets the logo rule. `heroAspects[i]` is the aspect (w/h) of hero i; the result also carries `heroOf` (key -> hero index).
 */
export function assign(list, { style, heroAspects = [], logoOk }) {
  const out = new Map(); out.heroOf = new Map();
  if (!heroAspects.length && !logoOk) return out;
  const large = list.filter(isLarge), fronts = large.filter((s) => baseFace(s.face) === 'front');
  const pool = (style === 'photos' ? large : (fronts.length ? fronts : large)).slice();
  if (!pool.length) pool.push(...[...list].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, heroAspects.length));   // a small booth: its biggest surfaces
  if (style !== 'logo') heroAspects.forEach((asp, i) => {
    let best = -1, bestD = Infinity;
    pool.forEach((s, j) => { const d = Math.abs(Math.log((s.w / s.h) / asp)); if (d < bestD) { bestD = d; best = j; } });
    if (best >= 0) { const [s] = pool.splice(best, 1); out.heroOf.set(s.key, i); }
  });
  for (const s of list) out.set(s.key, out.heroOf.has(s.key) ? 'hero' : (logoOk ? 'logo' : null));
  return out;
}

/**
 * Render the cards and build the gfx for every surface that may be dressed.
 * Never touches a surface the user already set up: only empty ones, plus (with `replaceAuto`) ones Brand made itself and nobody edited.
 * @returns { patches: Map(uid -> { face: gfx }), count, notices }
 */
export async function planBrand({ brand, graph, items, style = 'mix', noLogo = false, replaceAuto = true, images }) {
  const notices = [];
  const imgs = images || await loadBrandImages(brand);
  notices.push(...imgs.fails);
  const wantsLogo = noLogo ? 'name' : (imgs.logo ? 'logo' : (brand.companyName && !brand.logo ? 'name' : null));
  const free = surfaces(graph).filter((s) => {
    const g = items.find((i) => i.uid === s.uid)?.gfx?.[s.face];
    return !g || !g.img || (replaceAuto && isAutoBrand(g));
  });
  const rules = assign(free, { style, heroAspects: imgs.heroes.map((h) => h.w / h.h), logoOk: !!imgs.logo && !noLogo || wantsLogo === 'name' || !!(brand.primaryColor || brand.secondaryColor) });
  const cache = new Map(), patches = new Map(); let count = 0;
  for (const s of free) {
    const rule = rules.get(s.key); if (!rule) continue;
    const aspect = s.w / s.h;
    let gfx;
    if (rule === 'hero') {
      const hi = rules.heroOf.get(s.key), hero = imgs.heroes[hi], ck = `hero${hi}`;
      if (!cache.has(ck)) cache.set(ck, await registerImage({ name: 'Brand photo', kind: 'raster', canvas: RULES.hero({ hero }) }));
      // the whole image, as large as fits inside the surface (fit, not fill): nothing is cropped
      const ia = hero.w / hero.h, bh = Math.min(s.w / ia, s.h);
      gfx = { set: newId('brand'), img: cache.get(ck), cx: s.w / 2, oy: 0, scale: 1, bw: bh * ia, bh, fit: 'fit', rot: 0, deg: 0 };
    } else {
      const ck = `${rule}:${Math.round(aspect * 20)}`;
      if (!cache.has(ck)) cache.set(ck, await registerImage({ name: 'Brand card', kind: 'raster', canvas: RULES[rule]({ aspect, brand, logo: imgs.logo, useLogo: !noLogo }) }));
      gfx = { set: newId('brand'), img: cache.get(ck), cx: s.w / 2, oy: 0, scale: 1, bw: s.w, bh: s.h, fit: 'fill', rot: 0, deg: 0 };
    }
    gfx.brand = { sig: sigOf(gfx), rule };
    if (!patches.has(s.uid)) patches.set(s.uid, {});
    patches.get(s.uid)[s.face] = gfx; count++;
  }
  if (!count) notices.push(imgs.fails.length ? 'Nothing could be applied because the images did not load.' : 'There was nothing to dress: every surface already has your own graphic, or the booth has no surfaces that can carry one.');
  return { patches, count, notices };
}

/** Items in → items out, with the planned graphics on their faces. */
export function applyPatches(items, patches) {
  return items.map((i) => (patches.has(i.uid) ? { ...i, gfx: { ...(i.gfx || {}), ...patches.get(i.uid) } } : i));
}
/** Take away what Brand made and nobody edited (an edited one stays, now as the user's own). */
export function stripBrand(items) {
  return items.map((i) => {
    if (!i.gfx || !Object.values(i.gfx).some((g) => g && g.brand)) return i;
    const gfx = {};
    for (const [f, g] of Object.entries(i.gfx)) {
      if (g && g.brand) { if (isAutoBrand(g)) continue; const { brand: _b, ...rest } = g; gfx[f] = rest; } else gfx[f] = g;
    }
    return { ...i, gfx: Object.keys(gfx).length ? gfx : undefined };
  });
}

// ── remembering the brand between visits ─────────────────
const KEY = 'moduluxe-brand:v1';
export const loadStoredBrand = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
export const saveStoredBrand = (state) => { try { state ? localStorage.setItem(KEY, JSON.stringify(state)) : localStorage.removeItem(KEY); } catch (e) { /* storage full: the brand just is not remembered */ } };
