// ─────────────────────────────────────────────────────────────
// Panel graphics — show a customer image/PDF/SVG on the fabric of
// Moduluxe panels (visualizer only, nothing here is meant for print).
//
// Data lives on the scene items, so undo, autosave and presets work for free:
//   item.gfx = { front?: Gfx, back?: Gfx }
//   Gfx      = { set, img, cx, oy, scale, bw, bh, fit }
// A "set" is one graphic plus the panel faces that share it. Every member of a
// set carries the same placement numbers. Images are stored in IndexedDB by id
// (localStorage is too small); items only keep the id.
//
// The graphic is projected with a shader instead of UVs. Each face gets a
// position on an "unrolled strip" (s0), so one graphic can run across several
// panels, around corners, and over panels that face opposite directions.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

const IS_COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
let MAX_TEX = 2048;
export function setMaxTexture(gpuMax) { MAX_TEX = Math.min(gpuMax || 2048, 2048); }

export const MAX_FILE = 40 * 1024 * 1024;
const PAINT_MAT = 'paint_color';
export const FACES = ['front', 'back', 'left', 'right'];          // the four directions; a wall made of several flat panels gets one face per panel: 'left', 'left2', 'left3'...
export const FACE_LABEL = { front: 'Front', back: 'Back', left: 'Left side', right: 'Right side' };
export const baseFace = (f) => f.replace(/\d+$/, '');
const isSide = (f) => { const b = baseFace(f); return b === 'left' || b === 'right'; };
// outward normal and left-to-right direction (seen from outside) of each face, in container space
const FACE_DEF = { front: { n: [0, 0, 1], r: [1, 0, 0] }, back: { n: [0, 0, -1], r: [-1, 0, 0] }, right: { n: [1, 0, 0], r: [0, 0, -1] }, left: { n: [-1, 0, 0], r: [0, 0, 1] } };
const SIDED = /^(storage_|header_(full|half|double)_panels)/;   // models whose side walls and deep shell (closets, 4-face headers) can carry graphics too
const NOSNAP = /^header_/;   // flat models without snap_LM/RM: the ends of the fabric stand in for them
const emptyFace = () => ({ mats: [], meshes: [], top: 0, bot: Infinity, lo: Infinity, hi: -Infinity, plane: 0, zc: 0 });
const emptyFaces = () => Object.fromEntries(FACES.map((f) => [f, emptyFace()]));
const MIN_FACE = 0.1;                         // metres: a piece of side wall narrower than this is an edge, not a panel
const MAX_SLAB = 0.25;                        // metres: thickest fabric piece we treat as a panel face (flat slabs ~0.003, door leaves ~0.17)
const V_TOL = 0.05, STACK_TOL = 0.15;         // metres: a face sits "on top of" another when its bottom meets the other's top and both ends line up
const JOIN_TOL = 0.2;                         // metres: ends closer than this are "touching"
const PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDF_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

export class GfxError extends Error {}

// ═════════════ image store (memory + IndexedDB) ═════════════
const images = new Map();                     // id -> { id, name, kind, canvas, tex, aspect }
const listeners = new Set();
export const onImagesChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());
export const getImage = (id) => images.get(id) || null;
/** Rough GPU memory used by the graphics' textures (RGBA + mipmaps), in MB. */
export function gfxMemoryMB() { let b = 0; images.forEach((im) => { if (im.tex && im.canvas) b += im.canvas.width * im.canvas.height * 4 * 1.34; }); return b / 1048576; }

const DB_NAME = 'moduluxe-gfx', STORE = 'images';
function openDb() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no indexedDB')); return; }
    const rq = indexedDB.open(DB_NAME, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function dbPut(rec) {
  try {
    const db = await openDb();
    await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(rec); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  } catch (e) { console.warn('Graphic could not be saved for the next visit:', e); }
}
async function dbGet(id) {
  try {
    const db = await openDb();
    const rec = await new Promise((res, rej) => { const rq = db.transaction(STORE).objectStore(STORE).get(id); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    db.close();
    return rec || null;
  } catch (e) { return null; }
}
/** Delete every saved graphic that no saved design uses any more (memory + this browser's IndexedDB). */
export async function clearSavedImages(keepIds = new Set()) {
  pruneImages(keepIds); emit();
  try {
    const db = await openDb();
    await new Promise((r) => {
      const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE), rq = st.getAllKeys();
      rq.onsuccess = () => { rq.result.forEach((k) => { if (!keepIds.has(k)) st.delete(k); }); };
      tx.oncomplete = r; tx.onerror = r;
    });
    db.close();
  } catch (e) { /* nothing saved */ }
}

function makeTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
const newId = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Register an ingested image: keeps it in memory and saves a copy for the next visit. */
export async function registerImage(res) {
  const id = newId('img');
  const tex = makeTexture(res.canvas);
  images.set(id, { id, name: res.name, kind: res.kind, canvas: res.canvas, tex, aspect: res.canvas.width / res.canvas.height, pdf: res.pdfDoc ? { doc: res.pdfDoc, page: res.page, numPages: res.numPages } : null });
  const blob = await new Promise((r) => res.canvas.toBlob(r, 'image/webp', 0.92));
  if (blob) await dbPut({ id, name: res.name, kind: res.kind, blob });
  emit();
  return id;
}
/** Load saved images back (after a refresh). Returns when every id is ready or known missing. */
export async function ensureImages(ids) {
  let changed = false;
  await Promise.all([...new Set(ids)].filter((id) => id && !images.has(id)).map(async (id) => {
    const rec = await dbGet(id);
    if (!rec) return;
    try {
      const bmp = await createImageBitmap(rec.blob);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      images.set(id, { id, name: rec.name, kind: rec.kind, canvas, tex: makeTexture(canvas), aspect: canvas.width / canvas.height, pdf: null });
      changed = true;
    } catch (e) { console.warn('Saved graphic could not be reopened:', e); }
  }));
  if (changed) emit();
}
/** Free GPU memory of images no item uses any more. */
export function pruneImages(usedIds) {
  for (const [id, im] of images) {
    if (usedIds.has(id)) continue;
    im.tex.dispose(); im.canvas.width = 0;
    if (im.pdf) { try { im.pdf.doc.destroy(); } catch (e) { /* gone */ } }
    images.delete(id);
  }
}

// ═════════════ ingest: PNG / JPG / WebP / GIF / AVIF / SVG / PDF ═════════════
const sizeFor = (w, h, max) => { const s = Math.min(1, max / Math.max(w, h)); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; };
const sizeForAspect = (a, max) => (a >= 1 ? { w: max, h: Math.max(1, Math.round(max / a)) } : { w: Math.max(1, Math.round(max * a)), h: max });
function drawScaled(src, sw, sh, tw, th) {          // halve step by step, then one last pass: sharp, no aliasing
  let cur = src, cw = sw, ch = sh;
  while (cw / 2 >= tw && ch / 2 >= th) {
    const nw = Math.ceil(cw / 2), nh = Math.ceil(ch / 2), c = document.createElement('canvas');
    c.width = nw; c.height = nh;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    if (cur !== src) cur.width = 0;
    cur = c; cw = nw; ch = nh;
  }
  const out = document.createElement('canvas'); out.width = tw; out.height = th;
  const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
  if (cur !== src) cur.width = 0;
  return out;
}
const loadImg = (url) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new GfxError('This file could not be read. It may be damaged. Try exporting it again.'));
  img.src = url;
});
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const LEN = { px: 1, pt: 4 / 3, in: 96, mm: 96 / 25.4, cm: 96 / 2.54 };
const parseLen = (v) => { if (!v) return 0; const m = /^\s*([\d.]+)\s*(px|pt|in|mm|cm)?\s*$/i.exec(v); return m ? parseFloat(m[1]) * (LEN[(m[2] || 'px').toLowerCase()] || 1) : 0; };

async function fromRaster(file, say) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url), ow = img.naturalWidth, oh = img.naturalHeight;
    if (!ow || !oh) throw new GfxError('This image has no readable size.');
    const t = sizeFor(ow, oh, MAX_TEX);
    say(t.w < ow ? `Optimizing ${ow} × ${oh} px…` : 'Preparing preview…');
    await nextFrame();
    return { canvas: drawScaled(img, ow, oh, t.w, t.h), kind: 'raster' };
  } finally { URL.revokeObjectURL(url); }
}
async function fromSvg(file, say) {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml'), svg = doc.documentElement;
  if (doc.querySelector('parsererror') || svg.nodeName.toLowerCase() !== 'svg') throw new GfxError('This SVG could not be read. Export it again as a plain SVG.');
  let w = parseLen(svg.getAttribute('width')), h = parseLen(svg.getAttribute('height'));
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) { if (!w || !h) { w = vb[2]; h = vb[3]; } }
  else if (w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  else throw new GfxError('This SVG has no size. Add a width, height or viewBox and try again.');
  const t = sizeForAspect(w / h, MAX_TEX);
  svg.setAttribute('width', t.w); svg.setAttribute('height', t.h);
  say('Drawing vector at preview size…');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = await loadImg(url), c = document.createElement('canvas');
    c.width = t.w; c.height = t.h; c.getContext('2d').drawImage(img, 0, 0, t.w, t.h);
    return { canvas: c, kind: 'svg' };
  } finally { URL.revokeObjectURL(url); }
}
let pdfReady = null;
function loadPdfJs() {
  if (pdfReady) return pdfReady;
  pdfReady = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = PDF_URL;
    s.onload = () => {
      try {
        const blob = new Blob([`importScripts("${PDF_WORKER_URL}");`], { type: 'text/javascript' });
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob); res();
      } catch (e) { pdfReady = null; rej(e); }
    };
    s.onerror = () => { pdfReady = null; rej(new GfxError('The PDF reader could not load. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return pdfReady;
}
export async function renderPdfPage(doc, n) {
  const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: MAX_TEX / Math.max(v1.width, v1.height) });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
  return { canvas: c, kind: 'pdf', pdfDoc: doc, page: n, numPages: doc.numPages };
}
async function fromPdf(file, say) {
  say('Loading PDF reader…'); await loadPdfJs(); say('Reading PDF…');
  let doc;
  try { doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; }
  catch (e) { throw new GfxError(e && e.name === 'PasswordException' ? 'This PDF is password protected. Remove the password and try again.' : 'This PDF could not be read. Export it again and retry.'); }
  say('Drawing page 1 at preview size…');
  return renderPdfPage(doc, 1);
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml', pdf: 'application/pdf' };
/** Read a file into a canvas at preview size. `say(text)` reports progress. */
export async function ingestFile(file, say = () => {}) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['heic', 'heif', 'tif', 'tiff', 'psd', 'ai', 'eps', 'cdr', 'indd'].includes(ext))
    throw new GfxError(`.${ext} files can't be opened in a browser. Export the artwork as PDF, PNG or SVG.`);
  const type = file.type || MIME[ext] || '';
  if (file.size > MAX_FILE) throw new GfxError(`This file is ${(file.size / 1048576).toFixed(0)} MB. The limit is 40 MB. Export a smaller version and try again.`);
  let res;
  if (type === 'application/pdf') res = await fromPdf(file, say);
  else if (type === 'image/svg+xml') res = await fromSvg(file, say);
  else if (/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) res = await fromRaster(file, say);
  else throw new GfxError('Use a PNG, JPG, WebP, SVG or PDF file.');
  res.name = file.name; res.bytes = file.size;
  return res;
}
/** Another page of a PDF already in memory. */
export async function ingestPdfPage(imgId, page) {
  const im = images.get(imgId);
  if (!im || !im.pdf) return null;
  const res = await renderPdfPage(im.pdf.doc, page);
  res.name = im.name;
  return res;
}

// ═════════════ the shader (patched into the existing paint_color material) ═════════════
const matCenter = new WeakMap();                    // material -> fabric center in container space (tells the outer half of a thick fabric)
const matU = new WeakMap();                         // material -> its uniforms (never in userData: clone() would JSON-copy them)
const blankTex = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })();

function patchMaterial(mat, meshToCont) {
  const u = {
    uGfx: { value: blankTex }, uHas: { value: 0 }, uOpacity: { value: 1 }, uReveal: { value: 1 }, uStripW: { value: 1 },
    uCenter: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(1, 1) },
    uS0: { value: 0 }, uHalfW: { value: 0.5 }, uMid: { value: -1e9 },
    uN: { value: new THREE.Vector3(0, 0, 1) }, uAxis: { value: new THREE.Vector3(1, 0, 0) }, uCenterP: { value: new THREE.Vector3() },
    uMeshToCont: { value: meshToCont },
  };
  matU.set(mat, u);
  mat.customProgramCacheKey = () => 'moduluxe-panel-gfx3';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uMeshToCont;\nvarying vec3 vGfxPos;\nvarying vec3 vGfxN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGfxPos = (uMeshToCont * vec4(transformed, 1.0)).xyz;\nvGfxN = mat3(uMeshToCont) * objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGfxPos;
varying vec3 vGfxN;
uniform sampler2D uGfx;
uniform float uHas, uOpacity, uReveal, uStripW, uS0, uHalfW, uMid;
uniform vec2 uCenter, uSize;
uniform vec3 uN, uAxis, uCenterP;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 gn = normalize(vGfxN);
  float onFace = step(0.5, dot(gn, uN));
  float along = dot(vGfxPos - uCenterP, uAxis);
  // the thickness of the fabric (its end faces) on the outer half of the panel: continue the graphic's edge over it
  float isCap = step(0.7, abs(dot(gn, uAxis))) * step(0.0, dot(vGfxPos, uN) - uMid);
  onFace = max(onFace, isCap);
  float sx = uS0 + uHalfW + mix(along, clamp(along, -uHalfW + 0.0005, uHalfW - 0.0005), isCap);
  vec2 gUv = (vec2(sx, vGfxPos.y) - uCenter) / uSize + 0.5;
  vec2 ins = step(vec2(0.0), gUv) * step(gUv, vec2(1.0));
  float wv = sx / uStripW;
  float k = clamp((uReveal * 1.3 - wv) / 0.3, 0.0, 1.0);
  vec4 g = texture2D(uGfx, gUv);
  float a = g.a * ins.x * ins.y * onFace * k * uOpacity * uHas;
  vec3 col = mix(diffuseColor.rgb, g.rgb, a);
  float sweep = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.12, 1.0, k)) * onFace * uHas;
  col += vec3(1.0, 0.84, 0.5) * sweep * 0.3 * step(uReveal, 0.995);
  diffuseColor.rgb = col;
}`);
  };
  mat.needsUpdate = true;
}

const toCont = (m, container) => { const mc = new THREE.Matrix4(); let p = m; while (p && p !== container) { mc.premultiply(p.matrix); p = p.parent; } return mc; };

/** Closets: carve the OUTER faces (back, sides, door) out of a deep fabric mesh into one small mesh per face. */
function splitShell(m, container, mc, center) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, nTri = (idx ? idx.count : pos.count) / 3;
  if (nTri < 1 || nTri > 5000) return [];
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();
  const tris = []; let maxA = 0;
  for (let t = 0; t < nTri; t++) {
    A.fromBufferAttribute(pos, vi(t, 0)).applyMatrix4(mc); B.fromBufferAttribute(pos, vi(t, 1)).applyMatrix4(mc); C.fromBufferAttribute(pos, vi(t, 2)).applyMatrix4(mc);
    n.copy(B).sub(A).cross(C.clone().sub(A)); const area = n.length() / 2; if (area < 1e-9) continue; n.normalize();
    cen.copy(A).add(B).add(C).multiplyScalar(1 / 3);
    maxA = Math.max(maxA, area);
    let face = null;
    for (const f of FACES) { const d = FACE_DEF[f].n; if (n.x * d[0] + n.y * d[1] + n.z * d[2] > 0.7) face = f; }
    if (face) {
      const d = FACE_DEF[face].n, off = (cen.x - center.x) * d[0] + (cen.z - center.z) * d[2];
      if (off <= 0) face = null;                 // faces inwards (the lining of the shell)
    }
    tris.push({ t, area, face });
  }
  const take = new Map();
  for (const tr of tris) if (tr.face && tr.area >= maxA * 0.002) { if (!take.has(tr.face)) take.set(tr.face, []); take.get(tr.face).push(tr.t); }
  if (!take.size) return [];
  const gather = (list) => {
    const out = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) {
      const arr = new at.array.constructor(list.length * 3 * at.itemSize);
      list.forEach((t, i) => { for (let k = 0; k < 3; k++) { const v = vi(t, k); for (let c2 = 0; c2 < at.itemSize; c2++) arr[(i * 3 + k) * at.itemSize + c2] = at.array[v * at.itemSize + c2]; } });
      out.setAttribute(name, new THREE.BufferAttribute(arr, at.itemSize, at.normalized));
    }
    return out;
  };
  const used = new Set(); take.forEach((l) => l.forEach((t) => used.add(t)));
  const rest = []; for (let t = 0; t < nTri; t++) if (!used.has(t)) rest.push(t);
  const parts = [];
  take.forEach((list, face) => {
    const sm = new THREE.Mesh(gather(list), m.material.clone());
    sm.name = `${m.name || 'paint'}|${face}`; sm.castShadow = m.castShadow; sm.receiveShadow = m.receiveShadow;
    sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
    sm.userData = { ...m.userData, gfxFace: face };
    m.parent.add(sm); parts.push(sm);
  });
  if (rest.length) { m.geometry = gather(rest); m.userData.gfxRest = true; }
  else { m.userData.gfxRest = true; m.visible = false; }
  return parts;
}

/** Make sure the paint_color fabric of a panel is patched. Safe to call again after a recolor (clones lose the patch). */
export function ensurePanel(container) {
  const sp = container.userData.snapPoints || [];
  const lm = sp.find((p) => p.name.startsWith('snap_LM')), rm = sp.find((p) => p.name.startsWith('snap_RM'));
  const noSnap = !lm || !rm;
  if (noSnap && !NOSNAP.test(container.userData.modelId || '')) return null;
  container.updateMatrixWorld(true);
  const sided = SIDED.test(container.userData.modelId || '');
  const faces = emptyFaces();
  const list = [];
  container.traverse((m) => {
    if (!m.isMesh || m.userData.isMeta || !m.geometry || m.userData.gfxRest) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.some((mat) => mat && mat.name === PAINT_MAT)) list.push(m);
  });
  // the middle of the fabric, to tell the outside of a shell from its lining
  const ub = new THREE.Box3();
  if (sided) list.forEach((m) => { m.geometry.computeBoundingBox(); ub.union(m.geometry.boundingBox.clone().applyMatrix4(toCont(m, container))); });
  const center = ub.isEmpty() ? new THREE.Vector3() : ub.getCenter(new THREE.Vector3());
  const zs = sp.filter((q) => /^snap_[LR]M/.test(q.name)).map((q) => q.z), zFront = zs.length ? Math.max(...zs) : Infinity, zBack = zs.length ? Math.min(...zs) : -Infinity;
  const put = (face, m, mat, mc, wb) => {
    if (!matU.has(mat)) patchMaterial(mat, mc.clone());
    matCenter.set(mat, wb.getCenter(new THREE.Vector3()));
    const F = faces[face] || (faces[face] = emptyFace());
    F.mats.push(mat); F.meshes.push(m); F.top = Math.max(F.top, wb.max.y); F.bot = Math.min(F.bot, wb.min.y); F.zc = (wb.min.z + wb.max.z) / 2;
    const side = isSide(face);
    // a side wall cannot reach past the module's front/back planes: the edge of an ajar door leaf swings out beyond them and would break the join with the neighbour
    F.lo = Math.min(F.lo, side ? Math.max(wb.min.z, zBack - 0.03) : wb.min.x); F.hi = Math.max(F.hi, side ? Math.min(wb.max.z, zFront + 0.03) : wb.max.x);
    if (side) F.plane = (wb.min.x + wb.max.x) / 2;
  };
  // each flat panel of a wall gets its own face; pieces that overlap one already there belong to it
  const slotFor = (base, wb) => {
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : base + n, F = faces[id];
      if (!F || !F.mats.length) return id;
      if (Math.min(wb.max.z, F.hi) - Math.max(wb.min.z, F.lo) > 0.01) return id;
    }
  };
  const handle = (m) => {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    m.geometry.computeBoundingBox();
    const mc = toCont(m, container), wb = m.geometry.boundingBox.clone().applyMatrix4(mc);
    mats.forEach((mat) => {
      if (!mat || mat.name !== PAINT_MAT) return;
      if (m.userData.gfxFace) return isSide(m.userData.gfxFace) && wb.max.z - wb.min.z < MIN_FACE ? undefined : put(m.userData.gfxFace, m, mat, mc, wb);   // carved out earlier (slivers: the edge of a door leaf, not a panel)
      if (wb.max.z - wb.min.z <= MAX_SLAB) return put((wb.min.z + wb.max.z) / 2 >= 0 ? 'front' : 'back', m, mat, mc, wb);   // flat panel: front or back
      if (!sided) return;                                                                                              // a deep box (counter): not a panel face
      if (wb.max.x - wb.min.x <= MAX_SLAB) return wb.max.z - wb.min.z < MIN_FACE ? undefined : put(slotFor((wb.min.x + wb.max.x) / 2 >= center.x ? 'right' : 'left', wb), m, mat, mc, wb);   // a flat side wall: each panel of the wall is its own face
      if (Array.isArray(m.material)) return;
      splitShell(m, container, mc, center).forEach((sm) => {
        sm.geometry.computeBoundingBox();
        const sb = sm.geometry.boundingBox.clone().applyMatrix4(toCont(sm, container));
        if (isSide(sm.userData.gfxFace) && sb.max.z - sb.min.z < MIN_FACE) return;   // a sliver (the edge of a door leaf), not a panel
        put(sm.userData.gfxFace, sm, sm.material, toCont(sm, container), sb);
      });
    });
  };
  list.forEach(handle);
  // where each face sits, for the shader
  for (const face of Object.keys(faces)) {
    const F = faces[face], d = FACE_DEF[baseFace(face)], side = isSide(face);
    for (const mat of F.mats) {
      const u = matU.get(mat); if (!u) continue;
      u.uN.value.set(d.n[0], d.n[1], d.n[2]); u.uAxis.value.set(d.r[0], d.r[1], d.r[2]);
      const wc = matCenter.get(mat); if (wc) u.uMid.value = wc.x * d.n[0] + wc.y * d.n[1] + wc.z * d.n[2];
      if (side) { u.uCenterP.value.set(F.plane, 0, (F.lo + F.hi) / 2); u.uHalfW.value = Math.max((F.hi - F.lo) / 2, 0.001); }
      else if (noSnap) { u.uCenterP.value.set((F.lo + F.hi) / 2, 0, 0); u.uHalfW.value = Math.max((F.hi - F.lo) / 2, 0.001); }
      else { u.uCenterP.value.set((lm.x + rm.x) / 2, 0, 0); u.uHalfW.value = Math.abs(rm.x - lm.x) / 2; }
    }
  }
  container.userData.gfxFaces = faces;
  container.userData.gfxEligible = sided ? Object.values(faces).some((F) => F.mats.length > 0) : faces.front.mats.length > 0;
  return container.userData.gfxEligible ? faces : null;
}
function isLive(container, mat) {
  let ok = false;
  container.traverse((m) => { if (ok || !m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material]; if (ms.includes(mat)) ok = true; });
  return ok;
}
export const isGraphicPanel = (container) => !!container?.userData.gfxEligible;

// ═════════════ geometry of faces and the chain across them ═════════════
export const faceKey = (uid, face) => `${uid}|${face}`;
export const splitKey = (k) => { const i = k.lastIndexOf('|'); return { uid: k.slice(0, i), face: k.slice(i + 1) }; };

/** Snap pair on the plane of a face. Closets have snaps on both the back and the front plane: the front face must use the front ones. */
function snapPair(container, face) {
  const sp = container.userData.snapPoints || [];
  const L = sp.filter((p) => p.name.startsWith('snap_LM')), R = sp.filter((p) => p.name.startsWith('snap_RM'));
  if (!L.length || !R.length || !SIDED.test(container.userData.modelId || '') || (face !== 'front' && face !== 'back')) return { lm: L[0], rm: R[0] };
  const sign = face === 'front' ? 1 : -1;
  const best = (arr, wide) => {
    const zMax = Math.max(...arr.map((p) => p.z * sign)), near = arr.filter((p) => p.z * sign > zMax - 0.05);
    return near.reduce((a, b) => (wide(b) > wide(a) ? b : a));   // the outermost one of that plane
  };
  return { lm: best(L, (p) => -p.x), rm: best(R, (p) => p.x) };
}
function faceGeo(container, faceId) {
  const f = container.userData.gfxFaces[faceId], face = baseFace(faceId);
  let { lm, rm } = snapPair(container, face);
  if (!lm || !rm) { lm = { x: f.lo, z: f.zc }; rm = { x: f.hi, z: f.zc }; }
  const ry = container.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
  const W = (x, z) => new THREE.Vector3(container.position.x + x * c + z * s, 0, container.position.z - x * s + z * c);
  const D = (v) => new THREE.Vector3(v[0] * c + v[2] * s, 0, -v[0] * s + v[2] * c);
  const def = FACE_DEF[face], n = D(def.n), r = D(def.r);
  let L, R, w;
  if (face === 'front') { L = W(lm.x, lm.z); R = W(rm.x, rm.z); w = Math.abs(rm.x - lm.x); }
  else if (face === 'back') { L = W(rm.x, rm.z); R = W(lm.x, lm.z); w = Math.abs(rm.x - lm.x); }
  else if (face === 'right') { L = W(f.plane, f.hi); R = W(f.plane, f.lo); w = f.hi - f.lo; }
  else { L = W(f.plane, f.lo); R = W(f.plane, f.hi); w = f.hi - f.lo; }
  const visible = f.meshes.some((m) => { let o = m; while (o) { if (o.visible === false) return false; o = o.parent; } return true; });
  // when there is no fabric on this side: can the user switch it on (back panel toggle), or does the model simply not have it (door leaf)?
  const canTurnOn = face === 'back' && (container.userData.toggleMeshes || []).some((t) => /back_panel/i.test(t.name));
  return { L, R, r, n, w, top: f.top, bot: Math.min(f.bot, f.top), hasFabric: visible, canTurnOn };
}
const vOverlap = (a, b) => Math.min(a.top, b.top) - Math.max(a.bot, b.bot) > 0.05;
const adj = (a, b) => a.R.distanceTo(b.L) < JOIN_TOL && a.r.dot(b.r) > -0.5 && vOverlap(a, b);
/** b sits right on top of a: same plane, bottom on a's top, same width */
const stackedOn = (b, a) => a.n.dot(b.n) > 0.99 && Math.abs(b.bot - a.top) < V_TOL && Math.abs(b.L.clone().sub(a.L).dot(a.n)) < 0.1
  && Math.abs(b.L.clone().sub(a.L).dot(a.r)) < STACK_TOL && Math.abs(b.R.clone().sub(a.R).dot(a.r)) < STACK_TOL;
/** Is there another face right on top of this one (a header over a panel)? Its badge then sits mid-height. */
export function hasFaceAbove(graph, key) {
  const a = graph.geo.get(key); if (!a) return false;
  for (const [k, b] of graph.geo) if (k !== key && stackedOn(b, a)) return true;
  return false;
}
function stackParents(keys, geo) {
  const m = new Map();
  for (const b of keys) for (const a of keys) if (a !== b && stackedOn(geo.get(b), geo.get(a))) { m.set(b, a); break; }
  return m;
}

/** One simple path through the faces (what snap points do), with any faces stacked on top following their base; or null if they are not that. */
function buildChain(keys, geo) {
  if (!keys.length) return [];
  const par = stackParents(keys, geo), bases = keys.filter((k) => !par.has(k));
  if (!bases.length) return null;
  const next = new Map(), hasPrev = new Set();
  for (const a of bases) {
    let best = null, bd = JOIN_TOL;
    for (const b of bases) {
      if (a === b || !vOverlap(geo.get(a), geo.get(b))) continue;
      const d = geo.get(a).R.distanceTo(geo.get(b).L);
      if (d < bd && geo.get(a).r.dot(geo.get(b).r) > -0.5) { bd = d; best = b; }
    }
    if (best) { next.set(a, best); hasPrev.add(best); }
  }
  const starts = bases.filter((k) => !hasPrev.has(k));
  // a closed ring (the four sides of a closet): every face has a successor; walk it from the first face
  if (starts.length === 0 && bases.length > 2 && bases.every((k) => next.has(k))) starts.push(bases[0]);
  if (starts.length !== 1) return null;
  const out = [], seen = new Set();
  let cur = starts[0];
  while (cur && !seen.has(cur)) { out.push(cur); seen.add(cur); cur = next.get(cur); }
  if (out.length !== bases.length) return null;
  // faces stacked on top, lowest first
  let pending = keys.filter((k) => par.has(k));
  while (pending.length) {
    const ready = pending.filter((k) => out.includes(par.get(k)));
    if (!ready.length) return null;
    out.push(...ready); pending = pending.filter((k) => !ready.includes(k));
  }
  return out;
}
function components(keys, geo) {
  const par = keys.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const a = geo.get(keys[i]), b = geo.get(keys[j]); if (adj(a, b) || adj(b, a) || stackedOn(a, b) || stackedOn(b, a)) par[find(i)] = find(j); }
  const groups = new Map();
  keys.forEach((k, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); });
  return [...groups.values()];
}
/** Order the faces and give each its place on the strip. A face stacked on another takes the same stretch of the strip. */
function layout(keys, geo) {
  const chain = buildChain(keys, geo) || keys.slice(), par = stackParents(chain, geo);
  const s0 = new Map(); let s = 0, prev = null;
  chain.forEach((k) => {
    const f = geo.get(k), p = par.get(k);
    if (p && s0.has(p)) { s0.set(k, s0.get(p) + f.L.clone().sub(geo.get(p).L).dot(geo.get(p).r)); return; }
    if (prev) { const pv = geo.get(prev); if (pv.r.dot(f.r) > 0.99) s += Math.max(0, f.L.clone().sub(pv.R).dot(pv.r)); }
    s0.set(k, s); s += f.w; prev = k;
  });
  const top = Math.max(...chain.map((k) => geo.get(k).top), 0.1), lo = Math.min(...chain.map((k) => geo.get(k).bot)), bot = lo < 0.1 ? 0 : Math.min(lo, top - 0.1);   // panels start at the floor; a lone header only covers its own height
  return { chain, s0, par, stripW: Math.max(s, 0.01), top, bot, h: top - bot };
}

/** Everything the editor and the shader need, computed from the live scene. */
export function buildGraph(itemGroup, items) {
  const geo = new Map(), itemByUid = new Map(items.map((i) => [i.uid, i]));
  for (const c of itemGroup.children) {
    const uid = c.userData.uid; if (!uid || c.userData.isArrayClone) continue;
    if (!c.userData.gfxEligible) continue;
    for (const face of Object.keys(c.userData.gfxFaces)) { if (!c.userData.gfxFaces[face].mats.length) continue; const g = faceGeo(c, face); if (g.w < MIN_FACE && baseFace(face) !== 'front' && baseFace(face) !== 'back') continue; geo.set(faceKey(uid, face), g); }
  }
  const bySet = new Map();
  for (const [k] of geo) {
    const { uid, face } = splitKey(k), g = itemByUid.get(uid)?.gfx?.[face];
    if (!g || !g.set) continue;
    if (!bySet.has(g.set)) bySet.set(g.set, []);
    bySet.get(g.set).push(k);
  }
  const sets = [], setOfKey = new Map();
  for (const [id, keys] of bySet) {
    components(keys, geo).forEach((ck, i) => {
      const L = layout(ck, geo), g = itemByUid.get(splitKey(ck[0]).uid).gfx[splitKey(ck[0]).face];
      const set = { id, part: i, keys: L.chain, s0: L.s0, par: L.par, stripW: L.stripW, top: L.top, bot: L.bot, h: L.h, g };
      sets.push(set); L.chain.forEach((k) => setOfKey.set(k, set));
    });
  }
  return { geo, sets, setOfKey, itemByUid };
}

// ═════════════ push the graph into the materials ═════════════
const reveals = new WeakMap();                      // material -> { from, t0 }
export function applyGraph(itemGroup, items, graph) {
  const g = graph || buildGraph(itemGroup, items);
  const now = performance.now();
  for (const c of itemGroup.children) {
    const uid = c.userData.uid, faces = c.userData.gfxFaces;
    if (!uid || !c.userData.gfxEligible) continue;
    for (const face of Object.keys(faces)) {
      const key = faceKey(uid, face), set = g.setOfKey.get(key), gx = set && g.itemByUid.get(uid)?.gfx?.[face], im = gx && gx.img ? getImage(gx.img) : null;
      for (const mat of faces[face].mats) {
        const u = matU.get(mat); if (!u) continue;
        if (!set || !im || !g.geo.get(key).hasFabric) { u.uHas.value = 0; u.uGfx.value = blankTex; reveals.delete(mat); continue; }
        const prevTex = u.uGfx.value;
        u.uHas.value = 1; u.uGfx.value = im.tex; u.uS0.value = set.s0.get(key); u.uStripW.value = set.stripW;
        u.uCenter.value.set(gx.cx, gx.oy + set.bot + set.h / 2); u.uSize.value.set(gx.bw * gx.scale, gx.bh * gx.scale);
        if (prevTex !== im.tex) { u.uReveal.value = 0; reveals.set(mat, { t0: now }); }
      }
    }
  }
}
/** Advance the "paint sweep" that plays when an image first lands. Returns true while animating. */
export function tickGraphics(itemGroup, now) {
  let busy = false;
  for (const c of itemGroup.children) {
    const faces = c.userData.gfxFaces; if (!faces) continue;
    for (const face of Object.keys(faces)) for (const mat of faces[face].mats) {
      const r = reveals.get(mat), u = matU.get(mat); if (!r || !u) continue;
      const t = Math.min(1, (now - r.t0) / 1150), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      u.uReveal.value = e; if (t >= 1) reveals.delete(mat); else busy = true;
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
    s += `${c.userData.uid}:${c.position.x.toFixed(3)},${c.position.z.toFixed(3)},${c.rotation.y.toFixed(3)}:${Object.keys(c.userData.gfxFaces).map((f) => (c.userData.gfxFaces[f].meshes.some((m) => m.visible) ? 1 : 0)).join('')}:${it?.gfx ? JSON.stringify(it.gfx) : ''};`;
  }
  return s;
}

// ═════════════ edits (pure: items in → items out) ═════════════
const mapItems = (items, fn) => items.map((i) => fn(i) || i);
function setFace(items, key, patch) {
  const { uid, face } = splitKey(key);
  return mapItems(items, (i) => (i.uid !== uid ? null : { ...i, gfx: { ...(i.gfx || {}), [face]: patch === null ? undefined : { ...(i.gfx?.[face] || {}), ...patch } } }));
}
const fillBase = (stripW, top, aspect, fit) => {
  const wide = stripW / top > aspect;
  return fit === 'fill' ? (wide ? { bw: stripW, bh: stripW / aspect } : { bw: top * aspect, bh: top }) : (wide ? { bw: top * aspect, bh: top } : { bw: stripW, bh: stripW / aspect });
};
const gfxOf = (graph, key) => { const { uid, face } = splitKey(key); return graph.itemByUid.get(uid)?.gfx?.[face]; };
export const setIdOf = (graph, key) => graph.setOfKey.get(key) || null;

/** Make sure a face belongs to a set (empty until an image is placed). Returns the new items. */
export function opEnsureSet(graph, items, key) {
  if (gfxOf(graph, key)?.set) return items;
  return setFace(items, key, { set: newId('g'), img: null, cx: 0, oy: 0, scale: 1, bw: 1, bh: 1, fit: 'fill' });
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
/** Put an image on a whole set, fitted to its panels. */
export function opAssignImage(graph, items, set, imgId) {
  const im = getImage(imgId), base = fillBase(set.stripW, set.h, im.aspect, 'fill');
  let out = items;
  for (const k of set.keys) out = setFace(out, k, { img: imgId, fit: 'fill', scale: 1, oy: 0, cx: set.stripW / 2, ...base });
  return out;
}
export function opUpdate(items, set, patch) { let out = items; for (const k of set.keys) out = setFace(out, k, patch); return out; }
export function opRefit(items, set, fit) {
  const im = getImage(set.g.img); if (!im) return items;
  return opUpdate(items, set, { fit, ...fillBase(set.stripW, set.h, im.aspect, fit) });
}
export function opClearImage(items, set) { return opUpdate(items, set, { img: null }); }
/** Can this face join the set and still be one simple path? */
export function canAdd(graph, set, key) {
  if (!graph.geo.has(key) || set.keys.includes(key)) return false;
  return !!buildChain([...set.keys, key], graph.geo);
}
// take a face out of its set; what is left keeps the graphic where it was, in one or several sets
function removeFace(graph, items, key) {
  const old = graph.setOfKey.get(key); if (!old) return items;
  const rest = old.keys.filter((k) => k !== key);
  let out = setFace(items, key, null);
  if (!rest.length) return out;
  components(rest, graph.geo).forEach((ck, i) => {
    const L = layout(ck, graph.geo), anchor = ck[0], delta = L.s0.get(anchor) - old.s0.get(anchor), id = i === 0 ? old.id : newId('g');
    for (const k of ck) out = setFace(out, k, { set: id, cx: old.g.cx + delta });
  });
  return out;
}
/** Give a face its own, empty set (its neighbours keep theirs). */
export function opDetach(graph, items, key) {
  const out = removeFace(graph, items, key);
  return setFace(out, key, { set: newId('g'), img: null, cx: 0, oy: 0, scale: 1, bw: 1, bh: 1, fit: 'fill' });
}
/** Add a face to a set (taking it out of any set it had). The graphic grows to cover the new strip, on whichever side the face joins. */
export function opAdd(graph, items, set, key) {
  let out = removeFace(graph, items, key);
  const keys = [...set.keys, key], L = layout(keys, graph.geo), anchor = set.keys[0], delta = L.s0.get(anchor) - set.s0.get(anchor), g = set.g;
  const im = g.img ? getImage(g.img) : null;
  // with an image: refit it to the longer strip (the strip's centre is the same whether the new panel went left or right)
  const patch = im ? { fit: g.fit || 'fill', scale: 1, oy: 0, cx: L.stripW / 2, ...fillBase(L.stripW, L.h, im.aspect, g.fit || 'fill') } : { cx: g.cx + delta };
  for (const k of keys) out = setFace(out, k, { ...g, set: set.id, ...patch });
  return out;
}
export const usedImageIds = (items) => { const s = new Set(); items.forEach((i) => { if (i.gfx) for (const f of Object.keys(i.gfx)) if (i.gfx[f]?.img) s.add(i.gfx[f].img); }); return s; };
