// Pure test of face layout and edit operations on synthetic panels (no browser, no GLB files).
//   node tests/gfx/layout.test.mjs            compare with tests/gfx/expected/layout.json
//   node tests/gfx/layout.test.mjs --update   rewrite the expected file
// GFX=<path> points the test at another module (default: the graphics barrel).
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gfx = await import(pathToFileURL(path.resolve(process.env.GFX || path.join(here, '../../src/three/graphics/index.js'))).href);
const { buildGraph, opEnsureSet, opAdd, opDetach, opRemove, opCleanup, canAdd } = gfx;

// ── builders ──────────────────────────────────────────────
const fabric = (o) => ({ mats: [{}], meshes: [{ visible: true }], top: 2.4, bot: 0, lo: 0, hi: 0, plane: 0, zc: 0, ...o });
function container(uid, modelId, x, z, rotY, faces, snaps = true) {
  const c = new THREE.Object3D();
  c.position.set(x, 0, z); c.rotation.y = rotY;
  c.userData = { uid, modelId, gfxEligible: true, gfxFaces: faces, snapPoints: snaps ? [{ name: 'snap_LM', x: -0.485, z: 0 }, { name: 'snap_RM', x: 0.485, z: 0 }] : [] };
  return c;
}
const panel = (uid, x, z, rotY = 0, top = 2.4, bot = 0) => container(uid, 'full_panel', x, z, rotY, { front: fabric({ lo: -0.485, hi: 0.485, top, bot }) });
const header = (uid, x, z) => container(uid, 'header_full_panel', x, z, 0, { front: fabric({ lo: -0.485, hi: 0.485, zc: 0, top: 2.8, bot: 2.4 }) }, false);
const closet = (uid, x, z) => container(uid, 'storage_double', x, z, 0, {
  front: fabric({ lo: -0.485, hi: 0.485, zc: 0.5 }), back: fabric({ lo: -0.485, hi: 0.485, zc: -1.5 }),
  left: fabric({ plane: -0.5, lo: -0.5, hi: 0.5 }), left2: fabric({ plane: -0.5, lo: -1.5, hi: -0.5 }),
  right: fabric({ plane: 0.5, lo: -0.5, hi: 0.5 }), right2: fabric({ plane: 0.5, lo: -1.5, hi: -0.5 }),
}, true);

const scene = (cs) => ({ children: cs });
const itemsOf = (cs) => cs.map((c) => ({ uid: c.userData.uid, modelId: c.userData.modelId }));
const norm = (v) => (typeof v === 'number' ? +v.toFixed(4) : v);
const dump = (items) => items.filter((i) => i.gfx).map((i) => ({ uid: i.uid, gfx: Object.fromEntries(Object.entries(i.gfx).filter(([, g]) => g).map(([f, g]) => [f, Object.fromEntries(Object.entries(g).map(([k, v]) => [k, k === 'set' ? 'S' + v.slice(0, 1) : norm(v)]))])) }));
const setIds = (items) => { const m = new Map(); return (id) => { if (!m.has(id)) m.set(id, 'g' + m.size); return m.get(id); }; };
// stable ids: replace each generated set id by g0, g1... in order of appearance
function stable(items) {
  const name = setIds(); const out = JSON.parse(JSON.stringify(dump(items)));
  for (const i of out) for (const g of Object.values(i.gfx)) g.set = name(g.set);
  return out;
}

// join `keys` one after another into the set of keys[0], like clicking "+"
function joinAll(cs, items, keys) {
  items = opEnsureSet(buildGraph(scene(cs), items), items, keys[0]);
  for (const k of keys.slice(1)) {
    const g = buildGraph(scene(cs), items), set = g.setOfKey.get(keys[0]);
    if (!canAdd(g, set, k)) throw new Error(`cannot add ${k} to ${set.keys} (geo: ${[...g.geo.keys()]})`);
    items = opAdd(g, items, set, k);
  }
  return items;
}
const sets = (cs, items) => buildGraph(scene(cs), items).sets.map((s) => ({ keys: s.keys, s0: [...s.s0].map(([k, v]) => [k, norm(v)]), stripW: norm(s.stripW), top: norm(s.top), bot: norm(s.bot), h: norm(s.h), par: [...s.par] }));

const result = {};

{ // 1. three panels in a row, joined left to right and right to left
  const cs = [panel('a', 0, 0), panel('b', 0.97, 0), panel('c', 1.94, 0)], items0 = itemsOf(cs);
  const lr = joinAll(cs, items0, ['a|front', 'b|front', 'c|front']);
  const rl = joinAll(cs, items0, ['c|front', 'b|front', 'a|front']);
  result.row = { lr: stable(lr), lrSets: sets(cs, lr), rl: stable(rl), rlSets: sets(cs, rl) };
  const g = buildGraph(scene(cs), lr);
  const mid = opDetach(g, lr, 'b|front');                        // taking the middle one out leaves two sets
  result.rowDetach = { items: stable(mid), sets: sets(cs, mid) };
  const edge = opRemove(g, lr, 'c|front'), middle = opRemove(g, lr, 'b|front');   // taking a panel out leaves it bare; the others keep the image where it was
  result.rowRemove = { edge: { items: stable(edge), sets: sets(cs, edge) }, middle: { items: stable(middle), sets: sets(cs, middle) } };
}
{ // 2. a corner: the second panel is turned a quarter and joins the end of the first
  const cs = [panel('a', 0, 0), panel('b', 0.485, -0.485, Math.PI / 2)], items = joinAll(cs, itemsOf(cs), ['a|front', 'b|front']);
  result.corner = { items: stable(items), sets: sets(cs, items) };
}
{ // 3. a header stacked over a panel shares its stretch of the strip and its height
  const cs = [panel('a', 0, 0), header('h', 0, 0)], items = joinAll(cs, itemsOf(cs), ['a|front', 'h|front']);
  result.stacked = { items: stable(items), sets: sets(cs, items), above: gfx.hasFaceAbove(buildGraph(scene(cs), items), 'a|front') };
  const alone = joinAll([cs[1]], itemsOf([cs[1]]), ['h|front']);
  result.headerAlone = sets([cs[1]], alone);
}
{ // 4. a closet: one face per panel of each long side, and who can join whom
  const cs = [closet('s', 0, 0)], items = itemsOf(cs), g = buildGraph(scene(cs), items), keys = [...g.geo.keys()].sort();
  result.closet = {
    faces: keys.map((k) => ({ k, L: [...g.geo.get(k).L.toArray()].map(norm), w: norm(g.geo.get(k).w) })),
    joins: Object.fromEntries(keys.map((a) => [a, keys.filter((b) => b !== a && canAdd(g, { keys: [a] }, b))])),
  };
  const run = joinAll(cs, items, ['s|left', 's|left2']);          // both panels of one long side as a single graphic
  result.closetSide = { items: stable(run), sets: sets(cs, run) };
}
{ // 5. leaving the editor drops sets that never got an image
  const cs = [panel('a', 0, 0)], items = opEnsureSet(buildGraph(scene(cs), itemsOf(cs)), itemsOf(cs), 'a|front');
  result.cleanup = stable(opCleanup(items));
}

{ // 6. tolerances: a small gap still joins (and counts in the strip), a big one does not
  const joins = (gap) => { const cs = [panel('a', 0, 0), panel('b', 0.97 + gap, 0)], g = buildGraph(scene(cs), opEnsureSet(buildGraph(scene(cs), itemsOf(cs)), itemsOf(cs), 'a|front'));
    return { can: canAdd(g, g.setOfKey.get('a|front'), 'b|front') }; };
  const gapped = (gap) => { const cs = [panel('a', 0, 0), panel('b', 0.97 + gap, 0)]; return sets(cs, joinAll(cs, itemsOf(cs), ['a|front', 'b|front'])); };
  result.gaps = { g0: joins(0), g15: joins(0.15), g25: joins(0.25), strip15: gapped(0.15) };
}
{ // 7. stacking tolerances: a header a little off the panel's top still stacks, one far off does not
  const stackAt = (bot) => { const h = header('h', 0, 0); h.userData.gfxFaces.front.bot = bot; h.userData.gfxFaces.front.top = bot + 0.4;
    const cs = [panel('a', 0, 0), h], g = buildGraph(scene(cs), itemsOf(cs)); return gfx.hasFaceAbove(g, 'a|front'); };
  const shifted = (dx) => { const cs = [panel('a', 0, 0), header('h', dx, 0)], g = buildGraph(scene(cs), itemsOf(cs)); return gfx.hasFaceAbove(g, 'a|front'); };
  result.stackTol = { exact: stackAt(2.4), near: stackAt(2.44), far: stackAt(2.5), sideways10: shifted(0.1), sideways20: shifted(0.2) };
}
{ // 8. a sliver of side wall (the edge of an ajar door leaf) is not a face
  const c = closet('s', 0, 0); c.userData.gfxFaces.right3 = fabric({ plane: 0.45, lo: 0.5, hi: 0.57 });
  const g = buildGraph(scene([c]), itemsOf([c]));
  result.sliver = { keys: [...g.geo.keys()].sort() };
}

const file = path.join(here, 'expected/layout.json'), text = JSON.stringify(result, null, 1) + '\n';
if (process.argv.includes('--update')) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); console.log('expected file written'); }
else if (fs.readFileSync(file, 'utf8') === text) console.log('layout: OK');
else { fs.writeFileSync('/tmp/layout.actual.json', text); console.log('layout: DIFFERENT (see /tmp/layout.actual.json)'); process.exit(1); }
