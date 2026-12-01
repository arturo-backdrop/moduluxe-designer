// How faces relate to each other, and how a graphic runs across them.
//
// Faces are joined into a "set" that shares one graphic. The set is laid out on an unrolled strip:
//   - faces side by side form a chain (a simple path, what snap points do); the strip is the chain end to end
//   - a face stacked on top of another (a header over a panel) takes the same stretch of the strip
// A face here is the object `faceGeo` returns: { L, R, r, n, w, top, bot }.
import { JOIN_TOL, V_TOL, STACK_TOL } from './common.js';

const vOverlap = (a, b) => Math.min(a.top, b.top) - Math.max(a.bot, b.bot) > 0.05;
/** b starts where a ends, and they do not point back at each other. */
const adjacent = (a, b) => a.R.distanceTo(b.L) < JOIN_TOL && a.r.dot(b.r) > -0.5 && vOverlap(a, b);
/** b sits right on top of a: same plane, bottom on a's top, same width. */
export const stackedOn = (b, a) => a.n.dot(b.n) > 0.99
  && Math.abs(b.bot - a.top) < V_TOL
  && Math.abs(b.L.clone().sub(a.L).dot(a.n)) < 0.1
  && Math.abs(b.L.clone().sub(a.L).dot(a.r)) < STACK_TOL
  && Math.abs(b.R.clone().sub(a.R).dot(a.r)) < STACK_TOL;

/** Is there another face right on top of this one (a header over a panel)? Its badge then sits mid-height. */
export function hasFaceAbove(graph, key) {
  const a = graph.geo.get(key); if (!a) return false;
  for (const [k, b] of graph.geo) if (k !== key && stackedOn(b, a)) return true;
  return false;
}
/** key of a stacked face -> key of the face under it */
export function stackParents(keys, geo) {
  const parents = new Map();
  for (const b of keys) for (const a of keys) if (a !== b && stackedOn(geo.get(b), geo.get(a))) { parents.set(b, a); break; }
  return parents;
}

/** One simple path through the faces, with any faces stacked on top following their base; or null if they are not that. */
export function buildChain(keys, geo) {
  if (!keys.length) return [];
  const parents = stackParents(keys, geo), bases = keys.filter((k) => !parents.has(k));
  if (!bases.length) return null;

  // each base's successor: the closest one that starts where it ends
  const next = new Map(), hasPrev = new Set();
  for (const a of bases) {
    let best = null, bestDist = JOIN_TOL;
    for (const b of bases) {
      if (a === b || !vOverlap(geo.get(a), geo.get(b))) continue;
      const d = geo.get(a).R.distanceTo(geo.get(b).L);
      if (d < bestDist && geo.get(a).r.dot(geo.get(b).r) > -0.5) { bestDist = d; best = b; }
    }
    if (best) { next.set(a, best); hasPrev.add(best); }
  }
  const starts = bases.filter((k) => !hasPrev.has(k));
  // a closed ring (the four sides of a closet): every face has a successor; walk it from the first face
  if (starts.length === 0 && bases.length > 2 && bases.every((k) => next.has(k))) starts.push(bases[0]);
  if (starts.length !== 1) return null;

  const chain = [], seen = new Set();
  for (let cur = starts[0]; cur && !seen.has(cur); cur = next.get(cur)) { chain.push(cur); seen.add(cur); }
  if (chain.length !== bases.length) return null;

  // the stacked faces, lowest first
  let pending = keys.filter((k) => parents.has(k));
  while (pending.length) {
    const ready = pending.filter((k) => chain.includes(parents.get(k)));
    if (!ready.length) return null;
    chain.push(...ready); pending = pending.filter((k) => !ready.includes(k));
  }
  return chain;
}

/** Split faces into groups that touch each other (side by side or stacked). */
export function components(keys, geo) {
  const root = keys.map((_, i) => i), find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = geo.get(keys[i]), b = geo.get(keys[j]);
      if (adjacent(a, b) || adjacent(b, a) || stackedOn(a, b) || stackedOn(b, a)) root[find(i)] = find(j);
    }
  }
  const groups = new Map();
  keys.forEach((k, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); });
  return [...groups.values()];
}

/**
 * Order the faces and give each its place on the strip. A face stacked on another takes the same stretch of the strip.
 * @returns { chain, s0, par, stripW, top, bot, h }
 *   s0: key -> where its face starts on the strip; par: stacked key -> base key;
 *   stripW: strip length; top/bot/h: the vertical extent the graphic covers
 */
export function layout(keys, geo) {
  const chain = buildChain(keys, geo) || keys.slice(), par = stackParents(chain, geo);
  const s0 = new Map(); let s = 0, prev = null;
  for (const k of chain) {
    const f = geo.get(k), p = par.get(k);
    if (p && s0.has(p)) { s0.set(k, s0.get(p) + f.L.clone().sub(geo.get(p).L).dot(geo.get(p).r)); continue; }
    if (prev) { const pv = geo.get(prev); if (pv.r.dot(f.r) > 0.99) s += Math.max(0, f.L.clone().sub(pv.R).dot(pv.r)); }   // a gap between flat neighbours
    s0.set(k, s); s += f.w; prev = k;
  }
  const flat = chain.some((k) => geo.get(k).down);                  // a horizontal face (canopy) has no floor: its "height" is a position along its depth
  const tops = chain.map((k) => geo.get(k).top), top = flat ? Math.max(...tops) : Math.max(...tops, 0.1);
  const lowest = Math.min(...chain.map((k) => geo.get(k).bot));
  const bot = !flat && lowest < 0.1 ? 0 : Math.min(lowest, top - 0.1);       // panels start at the floor; a lone header only covers its own height
  return { chain, s0, par, stripW: Math.max(s, 0.01), top, bot, h: top - bot };
}
