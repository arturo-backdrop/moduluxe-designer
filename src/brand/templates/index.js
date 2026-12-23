// ─────────────────────────────────────────────────────────────
// Brand templates: turn a brand (logo, colors, name, tagline, hero images) + a booth's surfaces into one picture per surface.
//
//   renderDesign({ surfaces, brand, assets })  ->  { slices: Map(surfaceKey -> canvas), plan, notes, palette }
//
// The rules are the approved "Booth graphics rules" (Template Lab, Arturo 2026-12-22); layouts.js says what goes on each kind of surface, engine.js how it is painted.
// All in the browser, canvas only, no server, no AI.
//   1. One booth style for every surface: photo + brand color, or (no usable photo) a ribbon. A multicolor logo keeps its colors: the ground changes instead.
//   2. Panels on the same plane that touch each other are designed as ONE picture and sliced, so a photo runs across them.
//      A corner pole is never designed alone: it is part of the picture of the panel next to it (one print). Text and logo stay on the panel.
//   3. One wall carries the message (logo + headline); headers, towers and counters carry the logo; the rest is photo, plain color or ribbon.
// A `surface` is { key, role, stack, w, h, modelId, pl: { L:[x,z], R:[x,z], n:[x,z], top, bot } } (see brand.js surfaces()).
// ─────────────────────────────────────────────────────────────
import { TUNE } from './tune.js';
import { lum, tint, shade } from './color.js';
import { analyzeHero } from './analyze.js';
import { makeCanvas, palette, prepLogo, nearBlack } from './engine.js';
import { paintObject } from './layouts.js';

export { TUNE };

/** Dev-only knobs to compare looks side by side (set window.__brandLook before running the flow). Defaults = the current rules. */
const DEFAULT_LOOK = { logo: 1, towerBody: 'photo', photoFirst: 'wall' };

let fontsReady = null;
/** The canvas needs the page font loaded before it draws text. */
export function ensureFonts() {
  if (!fontsReady) fontsReady = Promise.all(['400', '500', '900'].map((w) => (document.fonts ? document.fonts.load(`${w} 40px Figtree`).catch(() => {}) : null)));
  return fontsReady;
}

// ── geometry: surfaces → scenes ──────────────────────────
const SCENE_ROLES = new Set(['wall', 'storage', 'shelf', 'woodline', 'other', 'pole']);
/** A "side" face this big (m) is really a wall: the side of a storage unit or a deep box is a full panel to look at, so it gets photo like any wall. */
const BIG_SIDE_W = 0.6, BIG_SIDE_H = 1.0;
const isBigSide = (s) => s.role === 'side' && s.w >= BIG_SIDE_W && s.h >= BIG_SIDE_H;
const KIND_OF_ROLE = { header: 'header', counter: 'counter', console: 'counter', lightbox: 'counter', door: 'door', side: 'side', tv: 'side', canopy: 'canopy' };
const COUNTER_MODEL = /^counter_|^console_|corner_connector|lightbox$|^multimedia_/;

/** Position of a surface on its wall plane: u along the wall (m), v height (m), d depth, n the facing direction. */
export function placeOf(s) {
  const { L, R, n, top, bot } = s.pl, r = [n[1], -n[0]];
  const uL = L[0] * r[0] + L[1] * r[1], uR = R[0] * r[0] + R[1] * r[1];
  return { n, u0: Math.min(uL, uR), u1: Math.max(uL, uR), flip: uL > uR, d: L[0] * n[0] + L[1] * n[1], v0: bot, v1: top };
}
const touches = (a, b) => {
  if (a.n[0] * b.n[0] + a.n[1] * b.n[1] < 0.95 || Math.abs(a.d - b.d) > 0.12) return false;
  const gu = Math.max(a.u0, b.u0) - Math.min(a.u1, b.u1), gv = Math.max(a.v0, b.v0) - Math.min(a.v1, b.v1);
  return gu <= TUNE.SCENE_GAP_U && gv <= TUNE.SCENE_GAP_V;
};
/**
 * Group touching surfaces into scenes. `heads` are header surfaces: a header that sits on top of ONE narrow column (a tower) is the top of that tower
 * and joins its scene; a header over a wide wall stays a header of its own.
 */
function buildScenes(list, heads = []) {
  const items = list.map((s) => ({ s, p: placeOf(s) })), parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (touches(items[i].p, items[j].p)) parent[find(i)] = find(j);
  const widthOf = (g) => { const m = items.filter((_, i) => find(i) === g); return Math.max(...m.map((i) => i.p.u1)) - Math.min(...m.map((i) => i.p.u0)); };
  for (const h of heads) {
    const hp = placeOf(h); if (hp.u1 - hp.u0 > TUNE.TOWER_MAX_W + 0.1) continue;
    const under = [...new Set(items.map((it, i) => (touches(it.p, hp) ? find(i) : -1)).filter((g) => g >= 0))];
    if (under.length !== 1 || widthOf(under[0]) > TUNE.TOWER_MAX_W) continue;
    const it = { s: h, p: hp }; items.push(it); parent.push(under[0]);
  }
  const groups = new Map();
  items.forEach((it, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); });
  return [...groups.values()].map((its) => {
    const u0 = Math.min(...its.map((i) => i.p.u0)), u1 = Math.max(...its.map((i) => i.p.u1)), v0 = Math.min(...its.map((i) => i.p.v0)), v1 = Math.max(...its.map((i) => i.p.v1));
    const panels = its.filter((i) => i.s.role !== 'pole');
    const cu0 = panels.length ? Math.min(...panels.map((i) => i.p.u0)) : u0, cu1 = panels.length ? Math.max(...panels.map((i) => i.p.u1)) : u1;
    return { items: its, u0, u1, v0, v1, cu0, cu1, w: cu1 - cu0, h: v1 - v0, onlyPoles: !panels.length, front: its.some((i) => /^front/.test(i.s.face || 'front')), area: panels.reduce((a, i) => a + i.s.w * i.s.h, 0) };
  });
}

// ── towers: one print all the way around ─────────────────
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** World point (x,z) of the left end (u0) and right end (u1) of a scene, seen from outside. */
function endsOf(o) {
  const lo = o.parts.reduce((a, b) => (b.p.u0 < a.p.u0 ? b : a)), hi = o.parts.reduce((a, b) => (b.p.u1 > a.p.u1 ? b : a));
  return { a: lo.p.flip ? lo.s.pl.R : lo.s.pl.L, b: hi.p.flip ? hi.s.pl.L : hi.s.pl.R };
}
/**
 * Towers whose faces meet at a corner (the right end of one is the left end of the next, going around) are ONE print wrapped around the column:
 * the picture is drawn once as a long strip and each face takes its slice. Returns the objects with those towers replaced by one wrapped object each.
 */
function wrapTowers(objs) {
  const towers = objs.filter((o) => o.kind === 'tower' && o.scene), e = new Map(towers.map((o) => [o, endsOf(o)]));
  const next = new Map(), hasPrev = new Set();
  for (const a of towers) for (const b of towers) {
    if (a === b || next.has(a) || hasPrev.has(b)) continue;
    const na = a.parts[0].p.n, nb = b.parts[0].p.n;
    if (Math.abs(na[0] * nb[0] + na[1] * nb[1]) > 0.3 || dist2(e.get(a).b, e.get(b).a) > 0.12 || Math.abs(a.v1 - b.v1) > 0.15 || Math.abs(a.h - b.h) > 0.15) continue;
    next.set(a, b); hasPrev.add(b);
  }
  const seen = new Set(), out = objs.filter((o) => !towers.includes(o));
  const walk = (start) => { const chain = []; let o = start; while (o && !seen.has(o)) { seen.add(o); chain.push(o); o = next.get(o); } return chain; };
  const chains = [...towers.filter((o) => !hasPrev.has(o)).map(walk), ...towers.filter((o) => !seen.has(o)).map(walk)].filter((c) => c.length);
  for (const chain of chains) {
    if (chain.length === 1) { out.push(chain[0]); continue; }
    let off = 0; const parts = [], segs = [];
    for (const m of chain) { segs.push({ x: off, w: m.w }); for (const pt of m.parts) parts.push({ ...pt, ox: off + pt.p.u0 - m.u0 }); off += m.w; }
    out.push({ kind: 'tower', scene: true, wrapped: chain.length, parts, segs, u0: chain[0].u0, u1: chain[0].u0 + off, v1: Math.max(...chain.map((m) => m.v1)), w: off, h: Math.max(...chain.map((m) => m.h)), area: chain.reduce((a, m) => a + m.area, 0), coreW: off, padL: 0, padR: 0 });
  }
  return out;
}

// ── brand → what the painter needs ───────────────────────
function makeBrand(brand, assets, style, notes) {
  const logo = prepLogo(assets.logo || null);
  let p = brand.primaryColor, s = brand.secondaryColor;
  if (!p && s) { p = s; s = null; }
  if (!p) p = logo && lum(logo.info.main) < 0.5 ? '#f1f2f4' : '#1c2230';
  if (!s) s = lum(p) < 0.4 ? tint(p, 0.82) : shade(p, 0.62);
  // heroes: analyse, drop the unusable ones, the calmest and biggest first (the message wall gets the best one)
  const heroes = [];
  if (style !== 'logo') (assets.heroes || []).forEach((h, i) => {
    const a = analyzeHero(h); if (!a.ok) { notes.push(`Hero image ${i + 1} skipped: ${a.reason}.`); return; }
    heroes.push({ c: h.img, w: h.w, h: h.h, a, idx: i, q: a.busy + a.textBlocks - Math.min(h.w, h.h) / 20000 });
  });
  heroes.sort((x, y) => x.q - y.q);
  return { primary: p, secondary: s, name: brand.companyName || '', tagline: brand.tagLine || '', logo, heroes };
}

/**
 * Design every surface.
 * @param {object} o
 *   surfaces  [{ key, role, stack, w, h, face, modelId, pl }]
 *   brand     { primaryColor, secondaryColor, companyName, tagLine, … }
 *   assets    { logo: {img,w,h}|null, heroes: [{img,w,h}] }  (already loaded)
 *   keepScenes  also return each whole scene picture in plan[i].canvas (the dev gallery shows them)
 *   style     'mix' (default) | 'logo' (no photos) | 'photos' (same as mix: each photo once, on the biggest surfaces)
 * @returns { slices: Map(key -> canvas), plan: [{ kind, recipe, hero, w, h, keys, mainScene }], notes: [string], palette }
 */
export async function renderDesign({ surfaces, brand, assets, style = 'mix', keepScenes = false }) {
  await ensureFonts();
  const noteList = [], noted = new Set(), say = (t) => { if (!noted.has(t)) { noted.add(t); noteList.push(t); } };
  const b = makeBrand(brand, assets, style, noteList), pal = palette(b), slices = new Map(), plan = [];

  // objects to design: scenes of touching wall-like panels (with the poles next to them) + single surfaces
  const sceneSurfs = surfaces.filter((s) => (SCENE_ROLES.has(s.role) || isBigSide(s)) && s.pl && !(s.pl.n[0] === 0 && s.pl.n[1] === 0));
  const heads = surfaces.filter((s) => s.role === 'header' && s.pl && !(s.pl.n[0] === 0 && s.pl.n[1] === 0));
  let objs = buildScenes(sceneSurfs, heads).map((sc) => {
    const rows = new Set(sc.items.filter((i) => i.s.role !== 'pole').map((i) => Math.round(i.p.v0 / 0.15)));    // panels stacked on top of each other
    const kind = sc.onlyPoles ? 'pole' : sc.w >= TUNE.WIDE_MIN_W ? 'wall' : sc.w <= TUNE.TOWER_MAX_W && (rows.size >= 2 || sc.h >= TUNE.TOWER_MIN_H) ? 'tower' : 'panel';
    const parts = sc.items.map((i) => ({ s: i.s, p: i.p })).sort((a, c) => a.p.u0 - c.p.u0 || c.p.v1 - a.p.v1);
    return { kind, scene: true, parts, u0: sc.u0, u1: sc.u1, v1: sc.v1, w: sc.u1 - sc.u0, h: sc.h, area: sc.area * (sc.front ? 1.3 : 1), coreW: sc.w, padL: sc.cu0 - sc.u0, padR: sc.u1 - sc.cu1 };
  });
  const handled = new Set(objs.flatMap((o) => o.parts.map((p) => p.s.key)));
  for (const s of surfaces) {
    if (handled.has(s.key)) continue;
    let kind = KIND_OF_ROLE[s.role] || 'side'; const p = s.pl ? placeOf(s) : null;
    if (kind === 'side' && COUNTER_MODEL.test(s.modelId || '')) kind = 'counterSide';
    objs.push({ kind, scene: false, parts: [{ s, p }], u0: p ? p.u0 : 0, u1: p ? p.u1 : s.w, v1: p ? p.v1 : s.h, w: s.w, h: s.h, area: s.w * s.h, padL: 0, padR: 0 });
  }
  objs = wrapTowers(objs);
  objs.sort((a, c) => c.area - a.area);

  // booth-wide decisions
  const photo = b.heroes.length > 0;
  const darkRibbon = !photo && lum(b.primary) < 0.15;                       // a very dark brand color: near-black ground, the brand color as light
  const look = { ...DEFAULT_LOOK, ...(typeof window !== 'undefined' && window.__brandLook ? window.__brandLook : {}) };
  const ctx = {
    look, photo, tone: darkRibbon ? 'dark' : 'brand',
    logoCarrier: objs.some((o) => o.kind === 'tower' || o.kind === 'header'),
    heroNext: 0,
    // A photo is used ONCE in a booth (Arturo 2026-12-22). The message wall takes the best one, then the biggest surfaces (towers, walls) in size order;
    // when the photos run out the rest stays plain color / ribbon.
    takeHero(first) {
      return this.heroNext < b.heroes.length ? { i: this.heroNext++, variant: 0 } : null;
    },
  };
  // the message goes on ONE wall: the biggest front wall at least HEADLINE_MIN_W wide
  const main = objs.find((o) => (o.kind === 'wall' || o.kind === 'panel') && o.coreW >= TUNE.HEADLINE_MIN_W && !o.parts.every((p) => /^(back|left|right)/.test(p.s.face || '')));
  if (main) main.main = true;
  // message wall first so it gets the best photo, then the rest in size order
  const rank = (o) => (look.photoFirst === 'tower' ? (o.kind === 'tower' ? 2 : o.main ? 1 : 0) : (o.main ? 1 : 0));
  const order = [...objs].sort((a, c) => rank(c) - rank(a));

  for (const o of order) {
    const pm = Math.min(TUNE.MAX_PM, TUNE.MAX_CARD_PX / Math.max(o.w, o.h, 0.1));
    const W = Math.max(8, Math.round(o.w * pm)), H = Math.max(8, Math.round(o.h * pm)), cv = makeCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true });
    const c = { x, W, H, K: pm, b, pal, say, segs: o.segs ? o.segs.map((g) => ({ x: g.x * pm, w: g.w * pm })) : null, padL: Math.round(o.padL * pm), padR: Math.round(o.padR * pm), wx: o.u0, noHero: false };
    let layout = 'plain';
    try { layout = paintObject(c, ctx, o); } catch (e) { console.warn('[brand] layout failed', o.kind, e); x.fillStyle = b.primary; x.fillRect(0, 0, W, H); }
    plan.push({ kind: o.kind, recipe: layout, level: ctx.photo ? 'photo' : 'ribbon', hero: null, heroMode: null, w: o.w, h: o.h, keys: o.parts.map((p) => p.s.key), mainScene: !!o.main, canvas: keepScenes ? cv : undefined, wrapped: o.wrapped || 0, poles: !!(o.padL > 0.001 || o.padR > 0.001) });
    // slice the picture for every surface of the object (a pole gets its strip of the same print)
    for (const { s, p, ox } of o.parts) {
      const sw = Math.max(1, Math.round(s.w * pm)), sh = Math.max(1, Math.round(s.h * pm)), sc = makeCanvas(sw, sh), sx = sc.getContext('2d');
      if (!o.scene || !p) sx.drawImage(cv, 0, 0, W, H, 0, 0, sw, sh);
      else {
        const px = (o.segs ? ox : p.u0 - o.u0) * pm, py = (o.v1 - p.v1) * pm, pw = (p.u1 - p.u0) * pm, ph = (p.v1 - p.v0) * pm;
        if (p.flip) { sx.save(); sx.translate(sw, 0); sx.scale(-1, 1); }
        sx.drawImage(cv, px, py, pw, ph, 0, 0, sw, sh);
        if (p.flip) sx.restore();
      }
      slices.set(s.key, sc);
    }
  }
  return { slices, plan, notes: noteList, palette: { ch: photo ? 'photo' : darkRibbon ? 'dark ribbon' : 'ribbon', g1: pal.base, g2: darkRibbon ? nearBlack(b) : pal.base, accent: pal.acc } };
}
