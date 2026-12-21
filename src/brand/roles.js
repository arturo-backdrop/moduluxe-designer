// ─────────────────────────────────────────────────────────────
// Surface roles for "Brand your booth": WHAT a surface is, so a template rule can say "counter: big centred logo".
//
// Roles come from data the app already has, so no manifest field and no GLB change is needed:
//   1. the model id         (MODEL_ROLES: first matching rule wins; EXCEPTIONS: exact ids that override it)
//   2. the face direction   (a side or underside face is its own role, whatever model it belongs to)
//   3. the scene            (is the surface stacked on / under another one: tower base, middle, top)
// Pluggable: add a rule to MODEL_ROLES or an id to EXCEPTIONS; nothing else changes. Nothing here draws anything.
// ─────────────────────────────────────────────────────────────
import { baseFace, isSide } from '../three/graphics/common.js';

/** The roles a surface can have. `wall` is the fallback for a flat panel. */
export const ROLES = ['wall', 'header', 'counter', 'door', 'pole', 'side', 'canopy', 'lightbox', 'console', 'storage', 'shelf', 'tv', 'woodline', 'led', 'other'];

/** Role of a model's front/back faces, by id. First match wins. Order matters (specific before general). */
export const MODEL_ROLES = [
  [/^corner_pole/, 'pole'],
  [/^single_led|led_panel|panoled/i, 'led'],
  [/^door_/, 'door'],
  [/^header_/, 'header'],
  [/lightbox$/, 'lightbox'],
  [/^(full|half)_panel_canopy$|^woodline_top$/, 'canopy'],
  [/^woodline_/, 'woodline'],
  [/^counter_|^corner_connector$/, 'counter'],
  [/^console_/, 'console'],
  [/^multimedia_/, 'tv'],
  [/^storage_/, 'storage'],
  [/^shelves_|_(\d+_)?shel(f|ves)$/, 'shelf'],
  [/^(full|half|quarter)_panel/, 'wall'],
];
/** Exact ids that the rules above get wrong. Role here wins over MODEL_ROLES. Example: { half_panel_half_height: 'header' } */
export const EXCEPTIONS = {};

/** Surfaces this close (m) count as stacked: the upper one's bottom meets the lower one's top. */
export const STACK_V_TOL = 0.05;
/** …when their ends line up within this (m) along the wall. */
export const STACK_H_TOL = 0.15;

/** Role of one model + face, ignoring the scene. */
export function baseRole(modelId, face) {
  const dir = baseFace(face || 'front');
  if (dir === 'down') return 'canopy';
  const id = modelId || '';
  if (isSide(dir) && !/^corner_pole/.test(id)) return 'side';
  if (EXCEPTIONS[id]) return EXCEPTIONS[id];
  for (const [re, role] of MODEL_ROLES) if (re.test(id)) return role;
  return 'other';
}

// position of a point along the wall direction r (unit, world)
const along = (v, r) => v.x * r.x + v.z * r.z;
const wallRange = (g) => { const a = along(g.L, g.r), b = along(g.R, g.r); return [Math.min(a, b), Math.max(a, b)]; };
const sameWall = (a, b) => {
  const d = a.n.x * b.n.x + a.n.z * b.n.z;
  if (d < 0.95) return false;
  return Math.abs((a.L.x - b.L.x) * a.n.x + (a.L.z - b.L.z) * a.n.z) < 0.3;     // same plane (within the depth of a module)
};
const overlaps = (a, b) => { const [a0, a1] = wallRange(a), [b0, b1] = wallRange(b); return Math.min(a1, b1) - Math.max(a0, b0) > -STACK_H_TOL && Math.min(a1, b1) - Math.max(a0, b0) > 0.5 * Math.min(a1 - a0, b1 - b0) - STACK_H_TOL; };

/**
 * Where a surface sits in a stack of surfaces on the same wall: 'single' | 'base' | 'middle' | 'top'.
 * `all` is the list of { uid, geo } of every surface in the booth. Only vertical faces stack.
 */
export function stackPosition(self, all) {
  const g = self.geo;
  if (!g || g.down) return 'single';
  const other = all.filter((o) => o.uid !== self.uid && o.geo && !o.geo.down && sameWall(g, o.geo) && overlaps(g, o.geo));
  const below = other.some((o) => Math.abs(o.geo.top - g.bot) < STACK_V_TOL && g.bot > STACK_V_TOL);
  const above = other.some((o) => Math.abs(g.top - o.geo.bot) < STACK_V_TOL);
  if (below && above) return 'middle';
  if (below) return 'top';
  if (above) return 'base';
  return 'single';
}

/**
 * Classify every surface of a booth.
 * @param {Array} list    [{ key, uid, face, w, h }] (from brand.surfaces)
 * @param {object} graph  { geo: key -> faceGeo, itemByUid }
 * @returns Map(key -> { role, stack, modelId }) where stack is 'single' | 'base' | 'middle' | 'top'
 */
export function classify(list, graph) {
  const all = list.map((s) => ({ uid: s.uid, geo: graph.geo.get(s.key) }));
  const out = new Map();
  list.forEach((s, i) => {
    const modelId = graph.itemByUid.get(s.uid)?.modelId || '';
    out.set(s.key, { role: baseRole(modelId, s.face), stack: stackPosition(all[i], all), modelId });
  });
  return out;
}
