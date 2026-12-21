// ─────────────────────────────────────────────────────────────
// Brand templates: turn a brand (logo, colors, name, tagline, hero images) + a booth's surfaces into one picture per surface.
//
//   renderDesign({ surfaces, brand, assets })  ->  { slices: Map(surfaceKey -> canvas), plan, notes }
//
// How it works (all in the browser, canvas only, no server, no AI):
//   1. Palette + character: ground colors that keep the logo readable; sober / modern / playful from the two brand colors.
//   2. Scenes: panels on the same plane that touch each other are designed as ONE picture and sliced, so a hero or a band can run across them.
//      Headers, counters, doors, sides and poles are designed on their own (src/brand/roles.js tells which is which).
//   3. Level per scene: L2 (it gets a usable hero), L1 (a headline: tagline, else the name), L0 (logo + colors). Always falls back a level.
//   4. A recipe (recipes.js) paints the picture. Constants live in tune.js.
// A `surface` is { key, role, stack, w, h, pl: { L:[x,z], R:[x,z], n:[x,z], top, bot } } (see brand.js surfaces()).
// ─────────────────────────────────────────────────────────────
import { TUNE } from './tune.js';
import { contrast, lum, mix, tint, shade, inferCharacter, rngFrom, rgbToHex, hsl, inkOn } from './color.js';
import { analyzeLogo, analyzeHero } from './analyze.js';
import { makeCanvas, cropLoss } from './draw.js';
import { RECIPES, recipeById, levelRank } from './recipes.js';

export { RECIPES, recipeById, TUNE };

let fontsReady = null;
/** The canvas needs the page font loaded before it draws text. */
export function ensureFonts() {
  if (!fontsReady) fontsReady = Promise.all(['400', '500', '900'].map((w) => (document.fonts ? document.fonts.load(`${w} 40px Figtree`).catch(() => {}) : null)));
  return fontsReady;
}

// ── palette ──────────────────────────────────────────────
/**
 * Colors every recipe draws with.
 *   g1/g2 ground gradient (the brand color, kept readable for the logo);  accent (secondary, kept visible on the ground).
 *   ch    sober | modern | playful
 */
export function makePalette(brand, lg) {
  let p = brand.primaryColor, s = brand.secondaryColor;
  if (!p && s) { p = s; s = null; }
  if (!p) p = lg && !lg.opaque ? (lg.lum > 0.5 ? '#1c2230' : '#f1f2f4') : '#1c2230';
  const ch = inferCharacter(p, s);
  if (!s) s = lum(p) < 0.4 ? tint(p, 0.82) : shade(p, 0.62);
  let g1 = p, groundChanged = null;
  if (lg && !lg.opaque && contrast(lg.color, p) < TUNE.LOGO_MIN_CONTRAST) {
    if (contrast(lg.color, s) >= TUNE.LOGO_MIN_CONTRAST + 1.0 && hsl(s).s > 0.1) { g1 = s; s = p; groundChanged = 'secondary'; }       // the logo reads on the secondary color: swap them
    else if (lg.lum >= 0.4) { g1 = shade(p, 0.72); groundChanged = 'darker'; }
    else { g1 = tint(p, 0.9); groundChanged = 'lighter'; }
  }
  let g2 = ch === 'sober' ? (lum(g1) > 0.25 ? shade(g1, 0.16) : tint(g1, 0.1)) : mix(g1, s, ch === 'playful' ? 0.38 : 0.2);
  if (lg && !lg.opaque && contrast(lg.color, g2) < TUNE.LOGO_MIN_CONTRAST - 0.4) g2 = lum(g1) > 0.25 ? shade(g1, 0.14) : tint(g1, 0.1);
  let accent = s; if (contrast(accent, g1) < 1.5) accent = lum(g1) > 0.5 ? shade(g1, 0.4) : tint(g1, 0.6);
  return { g1, g2, accent, ch, groundChanged, primary: p, secondary: s };
}

// ── geometry: surfaces → scenes ──────────────────────────
const SCENE_ROLES = new Set(['wall', 'storage', 'shelf', 'woodline', 'other']);
const KIND_OF_ROLE = { header: 'header', counter: 'counter', console: 'counter', lightbox: 'counter', door: 'door', side: 'side', tv: 'side', pole: 'pole', canopy: 'canopy' };

/** Position of a surface on its wall plane: u along the wall (m), v height (m), d depth, n the facing direction. */
export function placeOf(s) {
  const { L, R, n, top, bot } = s.pl, r = [n[1], -n[0]];
  const uL = L[0] * r[0] + L[1] * r[1], uR = R[0] * r[0] + R[1] * r[1];
  return { n, u0: Math.min(uL, uR), u1: Math.max(uL, uR), flip: uL > uR, d: L[0] * n[0] + L[1] * n[1], v0: bot, v1: top };
}
function buildScenes(list) {
  const items = list.map((s) => ({ s, p: placeOf(s) })), parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].p, b = items[j].p;
    if (a.n[0] * b.n[0] + a.n[1] * b.n[1] < 0.95 || Math.abs(a.d - b.d) > 0.12) continue;
    const gu = Math.max(a.u0, b.u0) - Math.min(a.u1, b.u1), gv = Math.max(a.v0, b.v0) - Math.min(a.v1, b.v1);
    if (gu <= TUNE.SCENE_GAP_U && gv <= TUNE.SCENE_GAP_V) parent[find(i)] = find(j);
  }
  const groups = new Map();
  items.forEach((it, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); });
  return [...groups.values()].map((its) => {
    const u0 = Math.min(...its.map((i) => i.p.u0)), u1 = Math.max(...its.map((i) => i.p.u1)), v0 = Math.min(...its.map((i) => i.p.v0)), v1 = Math.max(...its.map((i) => i.p.v1));
    return { items: its, u0, u1, v0, v1, w: u1 - u0, h: v1 - v0, front: its.some((i) => /^front/.test(i.s.face || 'front')), area: its.reduce((a, i) => a + i.s.w * i.s.h, 0) };
  });
}

// ── choosing a recipe ────────────────────────────────────
const KIND_SCENE = { wall: 'wall', tower: 'tower' };
function chooseRecipe(kind, level, { c, usage, rng, hero, mode, force }) {
  if (force && recipeById[force[kind]]) return recipeById[force[kind]];
  let cands = RECIPES.filter((r) => r.kind === kind && r.need === level && (mode === 'detail' ? true : !r.detail));
  if (level === 'L2' && mode === 'detail') cands = RECIPES.filter((r) => r.kind === kind && r.need === 'L2' && r.detail);
  if (!cands.length) { const lower = level === 'L2' ? 'L1' : 'L0'; return chooseRecipe(kind, lower, { c, usage, rng, hero: null, mode: null, force: null }); }
  let best = null;
  for (const r of cands) {
    let sc = 0.5;
    if (r.id === 'wall2_full') { const l = cropLoss(hero, c.W / c.H); sc = l <= TUNE.HERO_MAX_CROP + 0.08 ? 1.1 - l : 0.1; }
    else if (r.id === 'wall2_split') { const horiz = c.W >= c.H * 0.8, l = cropLoss(hero, horiz ? (c.W * 0.62) / c.H : c.W / (c.H * 0.58)); sc = 0.95 - 0.55 * l; }
    else if (r.id === 'wall2_band') { const l = cropLoss(hero, c.W / (c.H * 0.78)); sc = 0.9 - 0.55 * l; }
    else if (r.id === 'wall2_frame') sc = 0.6;
    sc += (rng() - 0.5) * 0.24 - 0.28 * (usage[r.id] || 0);
    if (!best || sc > best.sc) best = { r, sc };
  }
  return best.r;
}

/**
 * Design every surface.
 * @param {object} o
 *   surfaces  [{ key, role, stack, w, h, face, pl }]
 *   brand     { primaryColor, secondaryColor, companyName, tagLine, … }
 *   assets    { logo: {img,w,h}|null, heroes: [{img,w,h}] }  (already loaded; hero analysis is done here)
 *   style     'mix' (default) | 'logo' (no photos) | 'photos' (photos everywhere they fit)
 *   force     { wall: 'wall1_left', header: …, … } use this recipe per kind (the gallery)
 *   levelCap  'L0' | 'L1' | 'L2' limit the level (the gallery)
 * @returns { slices: Map(key -> canvas), plan: [{ kind, recipe, level, hero, w, h, keys }], notes: [string], palette }
 */
export async function renderDesign({ surfaces, brand, assets, style = 'mix', force = null, levelCap = 'L2', salt = '' }) {
  await ensureFonts();
  const notes = [], slices = new Map(), plan = [];
  const logo = assets.logo || null, lg = analyzeLogo(logo), pal = makePalette(brand, lg);
  if (pal.groundChanged) notes.push(`Ground color changed (${pal.groundChanged}) so the logo stays readable.`);
  // heroes: analyse, drop the unusable ones, best (calm, big) first
  const heroes = [];
  if (style !== 'logo' && levelRank[levelCap] >= 2) (assets.heroes || []).forEach((h, i) => {
    const a = analyzeHero(h); if (!a.ok) { notes.push(`Hero image ${i + 1} skipped: ${a.reason}.`); return; }
    heroes.push({ ...h, a, idx: i, q: a.busy + a.textBlocks - Math.min(h.w, h.h) / 20000 });
  });
  heroes.sort((x, y) => x.q - y.q);
  const seed = `${brand.companyName || ''}|${brand.primaryColor || ''}|${salt}`;
  const rng0 = rngFrom(seed), usage = {};
  const text = brand.tagLine || brand.companyName || null, capRank = levelRank[levelCap];

  // objects to design: scenes of touching wall-like panels + single surfaces
  const sceneSurfs = surfaces.filter((s) => SCENE_ROLES.has(s.role) && s.pl && !(s.pl.n[0] === 0 && s.pl.n[1] === 0));
  const scenes = buildScenes(sceneSurfs).map((sc) => ({ ...sc, kind: sc.w < TUNE.TOWER_MAX_W ? 'tower' : 'wall' }));
  scenes.sort((a, b) => (b.area * (b.front ? 1.3 : 1) - a.area * (a.front ? 1.3 : 1)));
  const objs = scenes.map((sc) => ({ kind: sc.kind, w: sc.w, h: sc.h, parts: sc.items.map((i) => ({ s: i.s, p: i.p })).sort((a, b) => a.p.u0 - b.p.u0 || b.p.v1 - a.p.v1), u0: sc.u0, v1: sc.v1, scene: true }));
  const handled = new Set(sceneSurfs.map((s) => s.key));
  for (const s of surfaces) {
    if (handled.has(s.key)) continue;
    const kind = KIND_OF_ROLE[s.role] || 'side'; const p = s.pl ? placeOf(s) : null;
    objs.push({ kind: kind === 'door' ? 'tower' : kind, door: kind === 'door', w: s.w, h: s.h, parts: [{ s, p }], u0: p ? p.u0 : 0, v1: p ? p.v1 : s.h, scene: false });
  }

  // heroes onto scenes: the biggest scene gets the best hero whole; one hero per wall; the rest get detail crops, every other one
  const wallish = objs.filter((o) => o.scene && (o.kind === 'wall' || o.kind === 'tower'));
  let hi = 0, detailToggle = 0;
  wallish.forEach((o, i) => {
    if (!heroes.length) return;
    if (o.kind === 'wall' && hi < heroes.length && (i === 0 || style === 'photos' || o.w >= 1.2)) { o.hero = heroes[hi++]; o.heroMode = 'full'; return; }
    if (style === 'photos' || (detailToggle++ % 2 === 0)) { o.hero = heroes[(i + hi) % heroes.length]; o.heroMode = 'detail'; }
  });
  // headline budget
  const budget = { ...TUNE.TEXT_BUDGET }; let wideSeen = 0;
  objs.forEach((o) => {
    o.main = o === objs[0] && o.scene;
    if (!text || capRank < 1) return;
    const k = o.kind === 'tower' && o.door ? 'tower' : o.kind;
    if (!(k in budget) || budget[k] <= 0) return;
    if (o.kind === 'wall' || o.kind === 'tower') {
      if (o.kind === 'wall' && o.w < TUNE.HEADLINE_MIN_W) return;
      if (o.kind === 'wall') { if (wideSeen++ % TUNE.HEADLINE_EVERY !== 0 && !o.hero) return; }
      else if (o.hero) return;
    }
    if (o.kind === 'counter' && o.w < 0.6) return;
    o.text = true; budget[k]--;
  });

  let n = 0;
  for (const o of objs) {
    const idx = n++, rng = rngFrom(`${seed}#${idx}`);
    const pm = Math.min(TUNE.MAX_PM, TUNE.MAX_CARD_PX / Math.max(o.w, o.h, 0.1));
    const W = Math.max(8, Math.round(o.w * pm)), H = Math.max(8, Math.round(o.h * pm));
    const cv = makeCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true });
    const level = capRank >= 2 && o.hero ? 'L2' : capRank >= 1 && o.text ? 'L1' : 'L0';
    const kindForRecipe = o.kind;
    const hero = o.hero || null;
    const c = { x, cv, W, H, pm, pal, ch: pal.ch, brand, logo, lg, hero, rng, main: !!o.main, headline: o.text ? text : null, zone: o.door ? { x: 0, y: 0, w: W, h: Math.max(H * 0.4, H - 1.25 * pm) } : null };
    const recipe = chooseRecipe(kindForRecipe, level, { c, usage, rng, hero, mode: o.heroMode === 'detail' ? 'detail' : null, force });
    usage[recipe.id] = (usage[recipe.id] || 0) + 1;
    try { recipe.fn(c); } catch (e) { console.warn('[brand] recipe failed', recipe.id, e); x.fillStyle = pal.g1; x.fillRect(0, 0, W, H); }
    plan.push({ kind: o.kind, recipe: recipe.id, level: recipe.need, hero: hero ? hero.idx : null, heroMode: c.heroMode || null, w: o.w, h: o.h, keys: o.parts.map((p) => p.s.key), text: !!c.headline, mainScene: !!o.main });
    // slice the picture for every surface of the object
    for (const { s, p } of o.parts) {
      const sw = Math.max(1, Math.round(s.w * pm)), sh = Math.max(1, Math.round(s.h * pm)), sc = makeCanvas(sw, sh), sx = sc.getContext('2d');
      if (!o.scene || !p) { sx.drawImage(cv, 0, 0, W, H, 0, 0, sw, sh); }
      else {
        const px = (p.u0 - o.u0) * pm, py = (o.v1 - p.v1) * pm, pw = (p.u1 - p.u0) * pm, ph = (p.v1 - p.v0) * pm;
        if (p.flip) { sx.save(); sx.translate(sw, 0); sx.scale(-1, 1); }
        sx.drawImage(cv, px, py, pw, ph, 0, 0, sw, sh);
        if (p.flip) sx.restore();
      }
      slices.set(s.key, sc);
    }
  }
  return { slices, plan, notes, palette: pal };
}

/** One recipe on one sample surface, for the gallery. `hero` may be null (the recipe then falls back to a plain brand field). */
export async function renderRecipe(recipeId, { brand, assets, w, h, main = false, salt = '' }) {
  await ensureFonts();
  const r = recipeById[recipeId], logo = assets.logo || null, lg = analyzeLogo(logo), pal = makePalette(brand, lg);
  const pm = Math.min(TUNE.MAX_PM, 520 / Math.max(w, h)), W = Math.max(8, Math.round(w * pm)), H = Math.max(8, Math.round(h * pm));
  const cv = makeCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true });
  let hero = null, skipped = null;
  if (r.need === 'L2') {
    for (const [i, hh] of (assets.heroes || []).entries()) { const a = analyzeHero(hh); if (a.ok) { hero = { ...hh, a, idx: i }; break; } skipped = a.reason; }
    if (!hero) return { canvas: null, note: skipped ? `hero skipped (${skipped})` : 'no hero' };
  }
  const text = brand.tagLine || brand.companyName || null;
  if (r.need === 'L1' && !text) return { canvas: null, note: 'no tagline or name' };
  const c = { x, cv, W, H, pm, pal, ch: pal.ch, brand, logo, lg, hero, rng: rngFrom(`${brand.companyName}|${recipeId}|${salt}`), main, headline: r.need !== 'L0' || r.kind === 'header' ? text : null, zone: null };
  try { r.fn(c); } catch (e) { return { canvas: cv, note: `error: ${e.message}` }; }
  return { canvas: cv, note: c.heroMode ? `hero: ${c.heroMode}` : '', palette: pal };
}
