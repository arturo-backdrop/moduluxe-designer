// Finding the faces of a model: which fabric pieces are its front, back and sides, and where each one sits.
//
// `ensurePanel` runs on a loaded model and leaves `container.userData.gfxFaces`:
//   { front: Face, back: Face, left: Face, left2: Face, … }
//   Face = { mats, meshes, top, bot, lo, hi, plane, zc }
//   mats/meshes: the fabric pieces of the face; top/bot: heights; lo/hi: where it starts and ends along its own width
//   (x for front/back, z for sides); plane: x of a side wall; zc: z of a front/back face.
// `faceGeo` then turns a face into world coordinates for the editor.
import * as THREE from 'three';
import { FACES, FACE_DEF, PAINT_MAT, SIDED, NOSNAP, isPole, ON_FABRIC, CARVE, HORIZONTAL, LIGHTBOX, CONSOLE, fabricOf, MAX_SLAB, MIN_FACE, baseFace, isSide } from './common.js';
import { matU, matCenter, patchMaterial, markLed } from './shader.js';

const emptyFace = () => ({ mats: [], meshes: [], top: 0, bot: Infinity, lo: Infinity, hi: -Infinity, plane: 0, zc: 0, vlo: Infinity, vhi: -Infinity, yc: 0 });   // vlo/vhi/yc: depth and height of a horizontal face
const DEPTH = { back: 0.1 };      // how far behind the outermost fabric a face may reach: the door of a counter swings out ajar
const SIDE_REACH = 0.03;       // a side wall cannot reach past the module's front/back planes by more than this

/** Matrix that takes a mesh's space to the container's. */
export const toCont = (mesh, container) => {
  const m = new THREE.Matrix4();
  for (let p = mesh; p && p !== container; p = p.parent) m.premultiply(p.matrix);
  return m;
};

// ── closets: carve the outer faces out of one deep mesh ──
/** Closets: carve the OUTER faces (back, sides, door) out of a deep fabric mesh into one small mesh per direction. */
function splitShell(m, container, mc, center, only) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, nTri = (idx ? idx.count : pos.count) / 3;
  if (nTri < 1 || nTri > 5000) return [];
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();

  // which direction does each triangle face (outwards only)?
  const tris = []; let maxArea = 0;
  for (let t = 0; t < nTri; t++) {
    A.fromBufferAttribute(pos, vi(t, 0)).applyMatrix4(mc); B.fromBufferAttribute(pos, vi(t, 1)).applyMatrix4(mc); C.fromBufferAttribute(pos, vi(t, 2)).applyMatrix4(mc);
    n.copy(B).sub(A).cross(C.clone().sub(A));
    const area = n.length() / 2; if (area < 1e-9) continue;
    n.normalize();
    cen.copy(A).add(B).add(C).multiplyScalar(1 / 3);
    maxArea = Math.max(maxArea, area);
    let face = null, off0 = 0;
    for (const f of FACES) { const d = FACE_DEF[f].n; if (n.x * d[0] + n.y * d[1] + n.z * d[2] > 0.7) face = f; }
    if (face && only && !only.includes(face)) face = null;     // a direction this model does not offer as a face
    if (face) {
      const d = FACE_DEF[face].n, off = (cen.x - center.x) * d[0] + (cen.z - center.z) * d[2];
      if (off <= 0) face = null;                 // faces inwards (the lining of the shell)
      else off0 = off;
    }
    tris.push({ t, area, face, off: off0 });
  }
  if (only) {                                    // a counter has small pieces inside its body that face the same way: keep the outermost ones only
    const outer = {};
    for (const tr of tris) if (tr.face) outer[tr.face] = Math.max(outer[tr.face] ?? -Infinity, tr.off);
    for (const tr of tris) if (tr.face && tr.off < outer[tr.face] - (DEPTH[tr.face] || 0.01)) tr.face = null;
  }
  const take = new Map();                        // direction -> triangles (tiny ones are trim, not fabric)
  for (const tr of tris) {
    if (!tr.face || tr.area < maxArea * 0.002) continue;
    if (!take.has(tr.face)) take.set(tr.face, []);
    take.get(tr.face).push(tr.t);
  }
  if (!take.size) return [];

  const gather = (list) => {
    const out = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) {
      const arr = new at.array.constructor(list.length * 3 * at.itemSize);
      list.forEach((t, i) => {
        for (let k = 0; k < 3; k++) {
          const v = vi(t, k);
          for (let c = 0; c < at.itemSize; c++) arr[(i * 3 + k) * at.itemSize + c] = at.array[v * at.itemSize + c];
        }
      });
      out.setAttribute(name, new THREE.BufferAttribute(arr, at.itemSize, at.normalized));
    }
    return out;
  };
  const used = new Set(); take.forEach((list) => list.forEach((t) => used.add(t)));
  const rest = []; for (let t = 0; t < nTri; t++) if (!used.has(t)) rest.push(t);

  const parts = [];
  take.forEach((list, face) => {
    const sm = new THREE.Mesh(gather(list), m.material.clone());
    sm.name = `${m.name || 'paint'}|${face}`; sm.castShadow = m.castShadow; sm.receiveShadow = m.receiveShadow;
    sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
    sm.userData = { ...m.userData, gfxFace: face };
    m.parent.add(sm); parts.push(sm);
  });
  m.userData.gfxRest = true;                     // what is left of the original mesh is not a face
  if (rest.length) m.geometry = gather(rest); else m.visible = false;
  return parts;
}

// ── the Arch Lightbox: one lit mesh -> one mesh per plane ──
/** A mesh made of only the listed triangles of `g`, with every attribute. */
function gatherTriangles(g, list) {
  const idx = g.index, vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k), out = new THREE.BufferGeometry();
  for (const [name, at] of Object.entries(g.attributes)) {
    const arr = new at.array.constructor(list.length * 3 * at.itemSize);
    list.forEach((t, i) => {
      for (let k = 0; k < 3; k++) { const v = vi(t, k); for (let c = 0; c < at.itemSize; c++) arr[(i * 3 + k) * at.itemSize + c] = at.array[v * at.itemSize + c]; }
    });
    out.setAttribute(name, new THREE.BufferAttribute(arr, at.itemSize, at.normalized));
  }
  return out;
}
const PLANE_TOL = 0.03;            // triangles of a lightbox closer than this along their normal are the same plane
/**
 * The lit fabric of an Arch Lightbox is a single mesh: the front and back of both legs and the underside of the beam.
 * Carve one mesh per plane: `front`/`back` (the legs; the outer face of a leg is `front`/`back`, the one inside the arch gets a number) and `down` (the beam).
 * The original mesh stays, hidden, so the halo is still sized from the whole lightbox.
 */
function splitPlanes(m, container, mc) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, nTri = (idx ? idx.count : pos.count) / 3;
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();
  const tris = []; let maxArea = 0;
  for (let t = 0; t < nTri; t++) {
    A.fromBufferAttribute(pos, vi(t, 0)).applyMatrix4(mc); B.fromBufferAttribute(pos, vi(t, 1)).applyMatrix4(mc); C.fromBufferAttribute(pos, vi(t, 2)).applyMatrix4(mc);
    n.copy(B).sub(A).cross(C.clone().sub(A)); const area = n.length() / 2; if (area < 1e-9) continue;
    n.normalize(); cen.copy(A).add(B).add(C).multiplyScalar(1 / 3); maxArea = Math.max(maxArea, area);
    let dir = null;
    if (n.z > 0.7) dir = 'front'; else if (n.z < -0.7) dir = 'back'; else if (n.y < -0.7 && cen.y > 0.5) dir = 'down';   // the underside of a leg, at the floor, is not a face
    if (dir) tris.push({ t, area, dir, z: cen.z });
  }
  const faceOf = new Map();                                     // triangle -> face id
  for (const dir of ['front', 'back']) {
    const sign = dir === 'front' ? 1 : -1;                         // the outermost plane first ('front', 'back'), then the ones inside ('front2', 'back2')
    const list = tris.filter((tr) => tr.dir === dir && tr.area >= maxArea * 0.002).sort((a, b) => (b.z - a.z) * sign);
    let plane = -1, last = Infinity;
    for (const tr of list) { if (Math.abs(tr.z - last) > PLANE_TOL) plane++; last = tr.z; faceOf.set(tr.t, plane ? dir + (plane + 1) : dir); }
  }
  for (const tr of tris) if (tr.dir === 'down' && tr.area >= maxArea * 0.002) faceOf.set(tr.t, 'down');
  const take = new Map(); faceOf.forEach((face, t) => { if (!take.has(face)) take.set(face, []); take.get(face).push(t); });
  if (!take.size) return [];
  const parts = [];
  take.forEach((list, face) => {
    const sm = new THREE.Mesh(gatherTriangles(g, list), m.material.clone());
    sm.name = `${m.name || 'lit'}|${face}`; sm.castShadow = m.castShadow; sm.receiveShadow = m.receiveShadow;
    sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
    sm.userData = { ...m.userData, gfxFace: face }; m.parent.add(sm); parts.push(sm);
  });
  m.userData.gfxRest = true; m.visible = false;
  return parts;
}

// ── consoles: a panel with a table in front ──
const TABLE_Z = 0.3;               // fabric further in front than this (container z) belongs to the table, not to the panel
/**
 * A console is a panel with a table in front of it: a pedestal under the top, ~30 cm wide and ~35 cm deep. In the Console Module the panel
 * and the pedestal share one mesh; in the TV version the pedestal (`Table.001`) is a mesh of its own.
 * Carve the pedestal's outer faces out of the mesh: its front is `front2`, its outer sides `left` and `right`. The panel keeps `front`/`back`
 * (when the panel shares the mesh, it is carved out too). The inside walls of the pedestal and its other planes are not faces.
 * A mesh with no table in it (the panel alone) returns [] and is handled as any flat panel.
 */
function splitConsole(m, container, mc) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, nTri = (idx ? idx.count : pos.count) / 3;
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();
  const tris = []; let maxArea = 0;
  for (let t = 0; t < nTri; t++) {
    A.fromBufferAttribute(pos, vi(t, 0)).applyMatrix4(mc); B.fromBufferAttribute(pos, vi(t, 1)).applyMatrix4(mc); C.fromBufferAttribute(pos, vi(t, 2)).applyMatrix4(mc);
    n.copy(B).sub(A).cross(C.clone().sub(A)); const area = n.length() / 2; if (area < 1e-9) continue;
    n.normalize(); cen.copy(A).add(B).add(C).multiplyScalar(1 / 3); maxArea = Math.max(maxArea, area);
    let face = null, table = false;
    if (cen.z > TABLE_Z) {
      table = true;
      if (n.z > 0.7) face = 'front2';
      else if (Math.abs(n.x) > 0.7 && cen.x * Math.sign(n.x) > 0.05) face = n.x > 0 ? 'right' : 'left';   // outward only: the inside walls face the centre
    } else if (Math.abs(cen.z) < 0.1 && n.z > 0.7) face = 'front';                                       // the panel (its back is the toggle_back_panel mesh)
    tris.push({ t, area, face, table });
  }
  if (!tris.some((tr) => tr.table && tr.face && tr.area >= maxArea * 0.002)) return [];                      // no table in this mesh
  const take = new Map();
  for (const tr of tris) {
    if (!tr.face || (tr.table && tr.area < maxArea * 0.002)) continue;
    if (!take.has(tr.face)) take.set(tr.face, []);
    take.get(tr.face).push(tr.t);
  }
  const used = new Set(); take.forEach((list) => list.forEach((t) => used.add(t)));
  const rest = []; for (let t = 0; t < nTri; t++) if (!used.has(t)) rest.push(t);
  const parts = [];
  take.forEach((list, face) => {
    const sm = new THREE.Mesh(gatherTriangles(g, list), m.material.clone());
    sm.name = `${m.name || 'paint'}|${face}`; sm.castShadow = m.castShadow; sm.receiveShadow = m.receiveShadow;
    sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
    sm.userData = { ...m.userData, gfxFace: face }; m.parent.add(sm); parts.push(sm);
  });
  m.userData.gfxRest = true;                                                                                   // what is left of the mesh is not a face
  if (rest.length) m.geometry = gatherTriangles(g, rest); else m.visible = false;
  return parts;
}

// ── collecting the faces of a model ──────────────────────
const paintMaterialsOf = (m, name = PAINT_MAT) => (Array.isArray(m.material) ? m.material : [m.material]).filter((mat) => mat && mat.name === name);
const isSliver = (face, box, pole) => !pole && isSide(face) && box.max.z - box.min.z < MIN_FACE;   // the edge of a door leaf, not a panel

/**
 * Sort every fabric piece of the model into its face.
 * @returns the faces, front and back always present
 */
function collectFaces(container, meshes, { sided, zFront, zBack, only, horizontal, lightbox, console: isConsole, matName }) {
  const faces = Object.fromEntries(FACES.map((f) => [f, emptyFace()]));
  const pole = isPole(container.userData.modelId);                                                              // a corner pole: narrow on purpose, every side is a face
  if (horizontal || lightbox) faces.down = emptyFace();

  // the middle of the fabric, to tell the outside of a shell from its lining
  const union = new THREE.Box3();
  if (sided) meshes.forEach((m) => { m.geometry.computeBoundingBox(); union.union(m.geometry.boundingBox.clone().applyMatrix4(toCont(m, container))); });
  const center = union.isEmpty() ? new THREE.Vector3() : union.getCenter(new THREE.Vector3());

  const put = (face, m, mat, mc, box) => {
    if (!matU.has(mat)) patchMaterial(mat, mc.clone());
    if (face === 'front' && container.userData.modelId === 'single_led_panel') {                // demo: LED screen look
      markLed(mat);
      // the frame is almost coplanar with the screen: its edges peek through as hairlines between cabinets. Push the frame back (on a clone: the aluminum material is shared).
      if (!container.userData.ledFramePushed) {
        container.userData.ledFramePushed = true;
        container.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.name === 'Aluminum test') { o.material = o.material.clone(); Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }); } });
      }
    }
    matCenter.set(mat, box.getCenter(new THREE.Vector3()));
    const F = faces[face] || (faces[face] = emptyFace());
    F.mats.push(mat); F.meshes.push(m);
    F.top = Math.max(F.top, box.max.y); F.bot = Math.min(F.bot, box.min.y); F.zc = (box.min.z + box.max.z) / 2;
    if (isSide(face)) {
      // the edge of an ajar door leaf swings out past the front/back planes and would break the join with the neighbour
      F.lo = Math.min(F.lo, Math.max(box.min.z, zBack - SIDE_REACH)); F.hi = Math.max(F.hi, Math.min(box.max.z, zFront + SIDE_REACH));
      F.plane = (box.min.x + box.max.x) / 2;
    } else { F.lo = Math.min(F.lo, box.min.x); F.hi = Math.max(F.hi, box.max.x); }
  };
  const putDown = (m, mat, mc, box) => {                                                                       // a horizontal face: its width runs along x, its "height" along z
    if (!matU.has(mat)) patchMaterial(mat, mc.clone());
    matCenter.set(mat, box.getCenter(new THREE.Vector3()));
    const F = faces.down; F.mats.push(mat); F.meshes.push(m);
    F.lo = Math.min(F.lo, box.min.x); F.hi = Math.max(F.hi, box.max.x); F.vlo = Math.min(F.vlo, box.min.z); F.vhi = Math.max(F.vhi, box.max.z);
    F.yc = (box.min.y + box.max.y) / 2; F.top = box.max.y; F.bot = box.min.y;
  };
  // each flat panel of a wall gets its own face ('left', 'left2'…); a piece that overlaps one already there belongs to it
  const slotFor = (direction, box) => {
    for (let n = 1; ; n++) {
      const id = n === 1 ? direction : direction + n, F = faces[id];
      if (!F || !F.mats.length) return id;
      if (Math.min(box.max.z, F.hi) - Math.max(box.min.z, F.lo) > 0.01) return id;
    }
  };

  // Pieces of fabric too narrow to be a face (the end of a door leaf, a 4 cm return at a closet's doorway): left alone they keep the plain
  // fabric colour, a white stripe beside the graphic. They become caps of the nearest front/back face, which continues its edge over them.
  const caps = [];
  const cap = (m, mat, mc, box) => { if (!matU.has(mat)) patchMaterial(mat, mc.clone()); caps.push({ mat, z: (box.min.z + box.max.z) / 2 }); };
  const isBackPanel = (m) => { for (let o = m; o && o !== container; o = o.parent) if (/back_panel/i.test(o.name)) return true; return false; };
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    const mc = toCont(m, container), box = m.geometry.boundingBox.clone().applyMatrix4(mc);
    for (const mat of paintMaterialsOf(m, matName)) {
      if (horizontal) {                                                                                           // a canopy: only the fabric under it is a face (the back panel is the top)
        if (isBackPanel(m)) continue;
        putDown(m, mat, mc, box);
        continue;
      }
      if (lightbox) {                                                                                             // an Arch Lightbox: carved into one mesh per plane
        const parts = m.userData.gfxFace ? [m] : Array.isArray(m.material) ? [] : splitPlanes(m, container, mc);
        for (const sm of parts) {
          sm.geometry.computeBoundingBox();
          const smc = toCont(sm, container), sb = sm.geometry.boundingBox.clone().applyMatrix4(smc), face = sm.userData.gfxFace;
          if (face === 'down') putDown(sm, sm.material, smc, sb); else put(face, sm, sm.material, smc, sb);
        }
        continue;
      }
      if (isConsole) {                                                                                            // a console: the table's pedestal is carved into faces of its own
        const parts = m.userData.gfxFace ? [m] : Array.isArray(m.material) ? [] : splitConsole(m, container, mc);
        for (const sm of parts) {
          sm.geometry.computeBoundingBox();
          const smc = toCont(sm, container), sb = sm.geometry.boundingBox.clone().applyMatrix4(smc);
          put(sm.userData.gfxFace, sm, sm.material, smc, sb);
        }
        if (parts.length) continue;                                                                               // (a mesh with no table in it is a flat panel: handled below)
      }
      const carved = m.userData.gfxFace;
      if (carved) { if (!isSliver(carved, box, pole)) put(carved, m, mat, mc, box); else cap(m, mat, mc, box); continue; }                         // carved out of a shell earlier
      if (!only && !pole && box.max.z - box.min.z <= MAX_SLAB) { put((box.min.z + box.max.z) / 2 >= 0 ? 'front' : 'back', m, mat, mc, box); continue; }   // flat panel
      if (!sided) continue;                                                                                      // a deep box (counter): not a panel face
      if (!only && !pole && box.max.x - box.min.x <= MAX_SLAB) {                                                          // a flat side wall
        if (box.max.z - box.min.z >= MIN_FACE) put(slotFor((box.min.x + box.max.x) / 2 >= center.x ? 'right' : 'left', box), m, mat, mc, box);
        else cap(m, mat, mc, box);
        continue;
      }
      if (Array.isArray(m.material)) continue;
      for (const sm of splitShell(m, container, mc, center, only)) {                                                   // a deep shell: carve its outer faces
        sm.geometry.computeBoundingBox();
        const smc = toCont(sm, container), sb = sm.geometry.boundingBox.clone().applyMatrix4(smc);
        if (!isSliver(sm.userData.gfxFace, sb, pole)) put(sm.userData.gfxFace, sm, sm.material, smc, sb); else cap(sm, sm.material, smc, sb);
      }
    }
  }
  for (const [id, F] of Object.entries(faces)) {                                                                  // a side face narrower than MIN_FACE is dropped by the graph: cap it too
    if (pole || !isSide(id) || !F.mats.length || F.hi - F.lo >= MIN_FACE) continue;
    F.mats.forEach((mat, i) => caps.push({ mat, z: F.zc }));
    faces[id] = emptyFace();
  }
  const near = ['front', 'back'].filter((f) => faces[f].mats.length);
  for (const c of caps) {
    if (!near.length) break;
    const f = near.reduce((a, b) => (Math.abs(faces[a].zc - c.z) <= Math.abs(faces[b].zc - c.z) ? a : b));
    faces[f].mats.push(c.mat);                                                                                    // joins the face's uniforms; no matCenter: the whole piece counts as thickness
  }
  return faces;
}

/** Tell each face's shader which way it faces and where its strip starts. */
function aimShaders(faces, { noSnap, lm, rm }) {
  for (const [face, F] of Object.entries(faces)) {
    const d = FACE_DEF[baseFace(face)];
    for (const mat of F.mats) {
      const u = matU.get(mat); if (!u) continue;
      u.uN.value.set(d.n[0], d.n[1], d.n[2]); u.uAxis.value.set(d.r[0], d.r[1], d.r[2]); u.uUp.value.set(d.up[0], d.up[1], d.up[2]);
      const wc = matCenter.get(mat); if (wc) u.uMid.value = wc.x * d.n[0] + wc.y * d.n[1] + wc.z * d.n[2];
      if (isSide(face)) { u.uCenterP.value.set(F.plane, 0, (F.lo + F.hi) / 2); u.uHalfW.value = Math.max((F.hi - F.lo) / 2, 0.001); }
      else if (noSnap || face !== baseFace(face)) { u.uCenterP.value.set((F.lo + F.hi) / 2, 0, 0); u.uHalfW.value = Math.max((F.hi - F.lo) / 2, 0.001); }
      else { u.uCenterP.value.set((lm.x + rm.x) / 2, 0, 0); u.uHalfW.value = Math.abs(rm.x - lm.x) / 2; }
    }
  }
}

/**
 * Make sure the paint_color fabric of a panel is patched and its faces are known.
 * Safe to call again after a recolor (cloned materials lose the patch).
 * @returns the faces, or null when the model cannot carry a graphic
 */
export function ensurePanel(container) {
  const modelId = container.userData.modelId || '';
  const snaps = container.userData.snapPoints || [];
  const lm = snaps.find((p) => p.name.startsWith('snap_LM')), rm = snaps.find((p) => p.name.startsWith('snap_RM'));
  const horizontal = HORIZONTAL.test(modelId), lightbox = LIGHTBOX.test(modelId), matName = fabricOf(modelId), onFabric = ON_FABRIC.test(modelId), noSnap = !lm || !rm || onFabric || horizontal;     // no usable snaps: the ends of the fabric stand in
  if (noSnap && !NOSNAP.test(modelId) && !onFabric && !horizontal) return null;
  container.updateMatrixWorld(true);

  const only = CARVE[modelId], isConsole = CONSOLE.test(modelId), sided = SIDED.test(modelId) || !!only || isConsole;
  const meshes = [];
  container.traverse((m) => {
    if (!m.isMesh || m.userData.isMeta || !m.geometry || m.userData.gfxRest) return;
    if (paintMaterialsOf(m, matName).length) meshes.push(m);
  });
  const zs = snaps.filter((q) => /^snap_[LR]M/.test(q.name)).map((q) => q.z);
  const faces = collectFaces(container, meshes, { sided, zFront: zs.length && !onFabric && !isConsole ? Math.max(...zs) : Infinity, zBack: zs.length && !onFabric && !isConsole ? Math.min(...zs) : -Infinity, only, horizontal, lightbox, console: isConsole, matName });
  aimShaders(faces, { noSnap, lm, rm });

  container.userData.gfxFaces = faces;
  container.userData.gfxEligible = horizontal ? faces.down.mats.length > 0 : lightbox ? Object.values(faces).some((F) => F.mats.length > 0) : sided ? Object.values(faces).some((F) => F.mats.length > 0) : faces.front.mats.length > 0;
  return container.userData.gfxEligible ? faces : null;
}
export const isGraphicPanel = (container) => !!container?.userData.gfxEligible;

// ── a face in the world ──────────────────────────────────
/** Snap pair on the plane of a face. Closets have snaps on both the back and the front plane: the front face must use the front ones. */
function snapPair(container, direction) {
  const snaps = container.userData.snapPoints || [];
  const L = snaps.filter((p) => p.name.startsWith('snap_LM')), R = snaps.filter((p) => p.name.startsWith('snap_RM'));
  const frontOrBack = direction === 'front' || direction === 'back';
  if (!L.length || !R.length || !SIDED.test(container.userData.modelId || '') || !frontOrBack) return { lm: L[0], rm: R[0] };
  const sign = direction === 'front' ? 1 : -1;
  const outermost = (arr, wide) => {
    const zMax = Math.max(...arr.map((p) => p.z * sign)), near = arr.filter((p) => p.z * sign > zMax - 0.05);   // the snaps of that plane…
    return near.reduce((a, b) => (wide(b) > wide(a) ? b : a));                                                    // …and the widest of them
  };
  return { lm: outermost(L, (p) => -p.x), rm: outermost(R, (p) => p.x) };
}

/**
 * Where a face is in the world, for the editor and for joining faces.
 * L/R: its left and right ends seen from outside (y = 0); r: direction left to right; n: outward normal; w: width.
 */
export function faceGeo(container, faceId) {
  const F = container.userData.gfxFaces[faceId], direction = baseFace(faceId);
  let { lm, rm } = snapPair(container, direction);
  if (!lm || !rm || ON_FABRIC.test(container.userData.modelId || '') || (faceId !== direction && !isSide(direction))) { lm = { x: F.lo, z: F.zc }; rm = { x: F.hi, z: F.zc }; }   // numbered front/back faces (the table of a console) are not on the snap plane          // no snaps (headers): the ends of the fabric stand in
  const ry = container.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
  const world = (x, z) => new THREE.Vector3(container.position.x + x * c + z * s, 0, container.position.z - x * s + z * c);
  const turn = (v) => new THREE.Vector3(v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c);      // the piece only turns about the vertical

  const upW = turn(FACE_DEF[direction].up), vOff = container.position.x * upW.x + container.position.z * upW.z;   // world height (walls) or world position along `up` (canopy)
  let L, R, w, top = F.top, bot = Math.min(F.bot, F.top);
  if (direction === 'down') {
    // a horizontal face reads along its local -z (towards the wall it hangs from): its "height" runs along that axis
    const zc = (F.vlo + F.vhi) / 2;
    L = world(F.hi, zc); R = world(F.lo, zc); L.y = R.y = container.position.y + F.yc; w = F.hi - F.lo;
    top = vOff - F.vlo; bot = vOff - F.vhi;
  } else if (direction === 'front') { L = world(lm.x, lm.z); R = world(rm.x, rm.z); w = Math.abs(rm.x - lm.x); }
  else if (direction === 'back') { L = world(rm.x, rm.z); R = world(lm.x, lm.z); w = Math.abs(rm.x - lm.x); }
  else if (direction === 'right') { L = world(F.plane, F.hi); R = world(F.plane, F.lo); w = F.hi - F.lo; }
  else { L = world(F.plane, F.lo); R = world(F.plane, F.hi); w = F.hi - F.lo; }

  const hasFabric = F.meshes.some((m) => { for (let o = m; o; o = o.parent) if (o.visible === false) return false; return true; });
  // with no fabric on this side: can the user switch it on (back panel toggle), or does the model simply not have it (door leaf)?
  const canTurnOn = direction === 'back' && (container.userData.toggleMeshes || []).some((t) => /back_panel/i.test(t.name));
  // an item raised off the floor (a stacked LED panel) sits that much higher: heights and the image's origin follow it
  const lift = direction === 'down' ? 0 : container.position.y;
  if (lift) { L.y += lift; R.y += lift; top += lift; bot += lift; }
  return { L, R, r: turn(FACE_DEF[direction].r), n: turn(FACE_DEF[direction].n), w, top, bot, hasFabric, canTurnOn, down: direction === 'down', u: upW, vOff: direction === 'down' ? vOff : lift };
}
