// Edits: pure functions, items in → items out (so undo, autosave and presets work for free).
// A set's `key`s are `uid|face`; `graph` and `set` come from buildGraph.
import { splitKey, faceKey, newId, gfxPose, normDeg } from './common.js';
import { getImage } from './store.js';
import { buildChain, components, layout } from './layout.js';

// ── helpers ──────────────────────────────────────────────
const mapItems = (items, fn) => items.map((i) => fn(i) || i);
const gfxOf = (graph, key) => { const { uid, face } = splitKey(key); return graph.itemByUid.get(uid)?.gfx?.[face]; };
/** The graphic of a face in `items` (the graph can be a render behind the items an updater receives). */
const gfxIn = (items, key) => { const { uid, face } = splitKey(key); return items.find((i) => i.uid === uid)?.gfx?.[face]; };
const freshGfx = () => ({ set: newId('g'), img: null, cx: 0, oy: 0, scale: 1, bw: 1, bh: 1, fit: 'fill', rot: 0, deg: 0 });

/** Change (or, with null, remove) the graphic of one face. */
function setFace(items, key, patch) {
  const { uid, face } = splitKey(key);
  return mapItems(items, (i) => (i.uid !== uid ? null : { ...i, gfx: { ...(i.gfx || {}), [face]: patch === null ? undefined : { ...(i.gfx?.[face] || {}), ...patch } } }));
}
/**
 * Own size (bw, bh) of an image of `aspect` turned by `deg`, centred on a strip: 'fill' covers the whole strip (cropping),
 * anything else shows the whole image (letterboxed). Written with `deg` and rot 0, the format gfxPose reads first.
 */
function fillBase(stripW, height, aspect, fit, deg = 0) {
  const a = (deg * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const bh = fit === 'fill'
    ? Math.max((stripW * c + height * s) / aspect, stripW * s + height * c)
    : Math.min(stripW / (aspect * c + s), height / (aspect * s + c));
  return { bw: bh * aspect, bh, deg, rot: 0 };
}
/** Apply the same change to every face of a set. */
export function opUpdate(items, set, patch) {
  let out = items;
  for (const k of set.keys) out = setFace(out, k, patch);
  return out;
}

// ── sets ─────────────────────────────────────────────────
/** Make sure a face belongs to a set (empty until an image is placed). */
export function opEnsureSet(graph, items, key) {
  return gfxIn(items, key)?.set ? items : setFace(items, key, freshGfx());
}
// ── Repeat rows ──────────────────────────────────────────
// A row made with Repeat (items sharing a groupId that starts with `arr_`) shares one graphic per face direction:
// the same face of every module in the row joins one set, so the image runs across the whole row.
const isRow = (gid) => typeof gid === 'string' && gid.startsWith('arr_');
/** Same face of the other modules in the row of `key` (only those the graph knows). */
function rowKeys(graph, items, key) {
  const { uid, face } = splitKey(key), gid = items.find((i) => i.uid === uid)?.groupId;
  if (!isRow(gid)) return [key];
  const keys = items.filter((i) => i.groupId === gid).map((i) => faceKey(i.uid, face)).filter((k) => graph.geo.has(k));
  return keys.includes(key) ? keys : [key];
}
/** Like opEnsureSet, but a face of a Repeat row starts with the whole row in one set (when the row is one simple path). */
export function opEnsureRowSet(graph, items, key) {
  if (gfxIn(items, key)?.set) return items;
  const keys = rowKeys(graph, items, key).filter((k) => k === key || !gfxIn(items, k)?.set);
  if (keys.length < 2 || !buildChain(keys, graph.geo)) return setFace(items, key, freshGfx());
  const g = freshGfx();
  let out = items;
  for (const k of keys) out = setFace(out, k, g);
  return out;
}
/**
 * After a Repeat row changes length: every graphic on the source module spreads to the same face of each module
 * in the row and, if it has an image, is refitted to the new strip. `graph` must already contain the new modules.
 */
export function opRowRefit(graph, items, sourceUid) {
  const src = items.find((i) => i.uid === sourceUid);
  if (!src?.gfx || !isRow(src.groupId)) return items;
  let out = items;
  for (const [face, g] of Object.entries(src.gfx)) {
    if (!g?.set) continue;
    const keys = rowKeys(graph, out, faceKey(sourceUid, face));
    if (!buildChain(keys, graph.geo)) continue;
    const L = layout(keys, graph.geo), im = g.img ? getImage(g.img) : null;
    const patch = im ? { fit: g.fit || 'fill', scale: 1, oy: 0, cx: L.stripW / 2, ...fillBase(L.stripW, L.h, im.aspect, g.fit || 'fill', gfxPose(g).deg) } : {};
    for (const k of keys) out = setFace(out, k, { ...g, ...patch });
  }
  return out;
}

/** Drop sets that never got an image (called when leaving the editor). */
export function opCleanup(items) {
  return mapItems(items, (i) => {
    if (!i.gfx) return null;
    const g = { ...i.gfx };
    for (const f of Object.keys(g)) if (g[f] && !g[f].img) delete g[f];
    return { ...i, gfx: Object.keys(g).length ? g : undefined };
  });
}
/** Can this face join the set and still be one simple path? */
export function canAdd(graph, set, key) {
  if (!graph.geo.has(key) || set.keys.includes(key)) return false;
  return !!buildChain([...set.keys, key], graph.geo);
}
/** Take a face out of its set; what is left keeps the graphic where it was, in one or several sets. */
function removeFace(graph, items, key) {
  const old = graph.setOfKey.get(key); if (!old) return items;
  const rest = old.keys.filter((k) => k !== key);
  let out = setFace(items, key, null);
  components(rest, graph.geo).forEach((group, i) => {
    const L = layout(group, graph.geo), anchor = group[0], delta = L.s0.get(anchor) - old.s0.get(anchor), id = i === 0 ? old.id : newId('g');
    for (const k of group) out = setFace(out, k, { set: id, cx: old.g.cx + delta });
  });
  return out;
}
/**
 * Take a face out of its graphic and leave it bare. The faces that stay keep the image exactly where it was (nothing is refitted);
 * taking one from the middle splits the set in two and each part keeps its piece of the image.
 */
export function opRemove(graph, items, key) { return removeFace(graph, items, key); }
/** Give a face its own, empty set (its neighbours keep theirs). */
export function opDetach(graph, items, key) {
  return setFace(removeFace(graph, items, key), key, freshGfx());
}
/** Add a face to a set (taking it out of any set it had). The graphic grows to cover the new strip, on whichever side the face joins. */
export function opAdd(graph, items, set, key) {
  let out = removeFace(graph, items, key);
  const keys = [...set.keys, key], L = layout(keys, graph.geo), g = set.g;
  const anchor = set.keys[0], delta = L.s0.get(anchor) - set.s0.get(anchor);
  const im = g.img ? getImage(g.img) : null;
  // with an image: refit it to the longer strip (the strip's centre is the same whether the new panel went left or right)
  const patch = im
    ? { fit: g.fit || 'fill', scale: 1, oy: 0, cx: L.stripW / 2, ...fillBase(L.stripW, L.h, im.aspect, g.fit || 'fill', gfxPose(g).deg) }
    : { cx: g.cx + delta };
  for (const k of keys) out = setFace(out, k, { ...g, set: set.id, ...patch });
  return out;
}

// ── the image of a set ───────────────────────────────────
/** Put an image on a whole set, fresh: filling its panels, centred, not turned. */
export function opAssignImage(graph, items, set, imgId) {
  const im = getImage(imgId), base = fillBase(set.stripW, set.h, im.aspect, 'fill', 0);
  return opUpdate(items, set, { img: imgId, fit: 'fill', scale: 1, oy: 0, cx: set.stripW / 2, ...base });
}
export function opRefit(items, set, fit) {
  const im = getImage(set.g.img); if (!im) return items;
  return opUpdate(items, set, { fit, ...fillBase(set.stripW, set.h, im.aspect, fit, gfxPose(set.g).deg) });
}
export const opClearImage = (items, set) => opUpdate(items, set, { img: null });
/**
 * Turn the image to `deg` (clockwise, any angle). Its base size is refitted for the new angle with the same sizing mode,
 * so in 'fill' it grows to keep the panels covered; the user's scale and offsets stay.
 */
export function opRotateTo(items, set, deg) {
  const im = getImage(set.g.img); if (!im) return items;
  return opUpdate(items, set, fillBase(set.stripW, set.h, im.aspect, set.g.fit || 'fill', normDeg(deg)));
}
/** Turn the image a quarter turn clockwise from where it is. */
export const opRotate = (items, set) => opRotateTo(items, set, gfxPose(set.g).deg + 90);
