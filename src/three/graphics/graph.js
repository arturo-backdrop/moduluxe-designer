// The graph: everything the editor and the shader need, computed from the live scene, and pushing it into the materials.
import { MIN_FACE, faceKey, splitKey, baseFace, gfxPose } from './common.js';
import { faceGeo } from './faces.js';
import { components, layout } from './layout.js';
import { getImage, glowColorOf } from './store.js';
import { matU, blankTex } from './shader.js';
import { getLogos, logoKey, placeLogos } from './logo.js';

/**
 * Faces in the scene, and the sets of faces that share a graphic.
 * @returns { geo: key -> faceGeo, sets: [{ id, part, keys, s0, par, stripW, top, bot, h, g }], setOfKey: key -> set, itemByUid }
 *   `g` is the placement every member of the set carries (img, cx, oy, scale, bw, bh, fit)
 */
export function buildGraph(itemGroup, items) {
  const geo = new Map(), itemByUid = new Map(items.map((i) => [i.uid, i]));
  for (const c of itemGroup.children) {
    const uid = c.userData.uid;
    if (!uid || !c.userData.gfxEligible || !c.userData.gfxFaces) continue;
    for (const [face, F] of Object.entries(c.userData.gfxFaces)) {
      if (!F.mats.length) continue;
      const g = faceGeo(c, face), direction = baseFace(face);
      if (g.w < MIN_FACE && direction !== 'front' && direction !== 'back') continue;   // the clipped edge of a door leaf
      geo.set(faceKey(uid, face), g);
    }
  }
  const keysOfSet = new Map();                      // set id -> faces carrying it
  for (const [k] of geo) {
    const { uid, face } = splitKey(k), g = itemByUid.get(uid)?.gfx?.[face];
    if (!g || !g.set) continue;
    if (!keysOfSet.has(g.set)) keysOfSet.set(g.set, []);
    keysOfSet.get(g.set).push(k);
  }
  const sets = [], setOfKey = new Map();
  for (const [id, keys] of keysOfSet) {
    // the same id can end up on faces that are not next to each other: each group that is, is a set of its own
    components(keys, geo).forEach((group, part) => {
      const L = layout(group, geo), first = splitKey(group[0]), g = itemByUid.get(first.uid).gfx[first.face];
      const set = { id, part, keys: L.chain, s0: L.s0, par: L.par, stripW: L.stripW, top: L.top, bot: L.bot, h: L.h, g };
      set.logoKey = logoKey(set, geo);                                              // the face with the backdrop.com logo
      sets.push(set); L.chain.forEach((k) => setOfKey.set(k, set));
    });
  }
  return { geo, sets, setOfKey, itemByUid };
}

// ── push the graph into the materials ────────────────────
const reveals = new WeakMap();                      // material -> { t0 } while its "paint sweep" plays

export function applyGraph(itemGroup, items, graph) {
  const g = graph || buildGraph(itemGroup, items), now = performance.now();
  for (const c of itemGroup.children) {
    const uid = c.userData.uid, faces = c.userData.gfxFaces, tints = { front: [], back: [] };
    if (!uid || !c.userData.gfxEligible) continue;
    for (const [face, F] of Object.entries(faces)) {
      const key = faceKey(uid, face), set = g.setOfKey.get(key), gx = set && g.itemByUid.get(uid)?.gfx?.[face];
      const im = gx && gx.img ? getImage(gx.img) : null;
      for (const mat of F.mats) {
        const u = matU.get(mat); if (!u) continue;
        if (!set || !im || !g.geo.get(key).hasFabric) {
          // the graphic is gone: play the paint sweep backwards on the image that was showing, then clear it
          const r = reveals.get(mat);
          if (u.uHas.value && !(r && r.out)) { if (u.uReveal.value > 0.001) reveals.set(mat, { t0: now, out: true, from: u.uReveal.value }); else { u.uHas.value = 0; u.uGfx.value = blankTex; reveals.delete(mat); } }
          else if (!u.uHas.value) { u.uGfx.value = blankTex; reveals.delete(mat); }
          continue;
        }
        { const r = reveals.get(mat); if (r && r.out) { reveals.delete(mat); u.uReveal.value = 1; } }   // it came back (undo) while fading out
        if (mat === F.mats[0]) { const gc = glowColorOf(gx.img), side = face.startsWith('back') ? 'back' : face.startsWith('front') ? 'front' : null; if (gc && side) tints[side].push(gc); }
        const prevTex = u.uGfx.value;
        u.uHas.value = 1; u.uGfx.value = im.tex; u.uS0.value = set.s0.get(key); u.uStripW.value = set.stripW;
        u.uVOff.value = g.geo.get(key).vOff; const P = gfxPose(gx); u.uRot.value = (P.deg * Math.PI) / 180;
        u.uCenter.value.set(gx.cx, gx.oy + set.bot + set.h / 2); u.uSize.value.set(P.iw * gx.scale, P.ih * gx.scale);
        const L = getLogos();                       // the backdrop.com logo, once per graphic, always on (sized and placed by `placeLogosFor`)
        u.uLogo.value = L.light.tex; u.uLogoOn.value = set.logoKey && L.light.ready ? 1 : 0;
        if (prevTex !== im.tex) { u.uReveal.value = 0; reveals.set(mat, { t0: now }); }
      }
    }
    setGlowTint(c, tints);
  }
}
/** Size the graphics' logos for the camera (every frame): the same size on screen whatever the zoom. */
export function placeLogosFor(itemGroup, graph, camera, target) {
  if (!graph) return;
  const byUid = new Map(itemGroup.children.map((c) => [c.userData.uid, c]));
  placeLogos(graph, camera, target, (key) => { const { uid, face } = splitKey(key); return byUid.get(uid)?.userData.gfxFaces?.[face]?.mats || []; }, matU);
}
/** A lit fabric (a lightbox) glows on each side with the colour of that side's images (their average), or with its own colour where a side has none. */
export function setGlowTint(container, colors) {
  const mean = (cols) => (cols.length ? cols[0].clone().setRGB(cols.reduce((a, k) => a + k.r, 0) / cols.length, cols.reduce((a, k) => a + k.g, 0) / cols.length, cols.reduce((a, k) => a + k.b, 0) / cols.length) : null);
  const tint = { front: mean(colors.front), back: mean(colors.back) };
  container.userData.glowTint = tint;
  container.traverse((o) => {
    if (!o.userData.isEmissivePlane) return;
    const u = o.material.uniforms, base = o.userData.baseGlow;
    if (o.userData.glowSide === 'back') u.uColor.value.copy(tint.back || base);
    else { u.uColor.value.copy(tint.front || base); if (u.uColor2) u.uColor2.value.copy(tint.back || base); }
  });
}
/** Advance the "paint sweep" that plays when an image first lands. Returns true while animating. */
export function tickGraphics(itemGroup, now) {
  let busy = false;
  for (const c of itemGroup.children) {
    const faces = c.userData.gfxFaces; if (!faces) continue;
    for (const F of Object.values(faces)) for (const mat of F.mats) {
      const r = reveals.get(mat), u = matU.get(mat); if (!r || !u) continue;
      const t = Math.min(1, (now - r.t0) / 1150), eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      if (r.out) {                                   // the sweep backwards, from wherever it was
        u.uReveal.value = r.from * (1 - eased);
        if (t >= 1) { u.uHas.value = 0; u.uGfx.value = blankTex; u.uReveal.value = 1; reveals.delete(mat); } else busy = true;
        continue;
      }
      u.uReveal.value = eased;
      if (t >= 1) reveals.delete(mat); else busy = true;
    }
  }
  return busy;
}
/** Cheap fingerprint: when it changes (panel moved, face hidden, gfx edited) the graph is recomputed. */
export function graphSignature(itemGroup, items) {
  let s = '';
  for (const c of itemGroup.children) {
    if (!c.userData.gfxEligible) continue;
    const it = items.find((i) => i.uid === c.userData.uid);
    const shown = Object.values(c.userData.gfxFaces).map((F) => (F.meshes.some((m) => m.visible) ? 1 : 0)).join('');
    s += `${c.userData.uid}:${c.position.x.toFixed(3)},${c.position.z.toFixed(3)},${c.rotation.y.toFixed(3)}:${shown}:${it?.gfx ? JSON.stringify(it.gfx) : ''};`;
  }
  return s;
}
