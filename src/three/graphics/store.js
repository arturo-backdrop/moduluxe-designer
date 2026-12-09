// The image store: every graphic a customer uploaded, in memory (with its GPU texture) and in IndexedDB for the next visit.
// localStorage is too small for images, so items only keep the image id.
import * as THREE from 'three';
import { newId } from './common.js';
import { isQuotaError, reportStorageFull } from '../../storageNotice.js';

const images = new Map();                     // id -> { id, name, kind, canvas, tex, aspect, pdf }
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

export const onImagesChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getImage = (id) => images.get(id) || null;

// Built-in graphics: images that ship with a preset (hosted with the app, never uploaded by the customer).
// Their id is `lib:<path>`; they reload from that path (relative to the app base), not from IndexedDB,
// and the editor does not offer them for reuse.
const LIB = 'lib:';
export const isLibImage = (id) => typeof id === 'string' && id.startsWith(LIB);
const libUrl = (id) => /^https?:\/\//.test(id.slice(LIB.length)) ? id.slice(LIB.length) : (import.meta.env.BASE_URL || '/') + id.slice(LIB.length).replace(/^\/+/, '');
/**
 * Preset items → fresh copies of their graphics for one placement: image paths become `lib:` ids and each
 * set gets a new id (so loading the same preset twice never joins the two copies into one graphic).
 */
export function instantiateGfx(gfx, tag) {
  if (!gfx || typeof gfx !== 'object') return undefined;
  const out = {};
  for (const [face, g] of Object.entries(gfx)) {
    if (!g || !g.img) continue;
    out[face] = { ...g, img: isLibImage(g.img) ? g.img : LIB + g.img, set: `${g.set || face}_${tag}` };
  }
  return Object.keys(out).length ? out : undefined;
}
/** Ids of every image the items use. */
export const usedImageIds = (items) => {
  const used = new Set();
  for (const item of items) for (const g of Object.values(item.gfx || {})) if (g?.img) used.add(g.img);
  return used;
};
/** Rough GPU memory used by the graphics' textures (RGBA + mipmaps), in MB. */
export function gfxMemoryMB() {
  let bytes = 0;
  images.forEach((im) => { if (im.tex && im.canvas) bytes += im.canvas.width * im.canvas.height * 4 * 1.34; });
  return bytes / 1048576;
}

// ── IndexedDB ────────────────────────────────────────────
const DB_NAME = 'moduluxe-gfx', STORE = 'images';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
    const rq = indexedDB.open(DB_NAME, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}
async function dbPut(record) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) { console.warn('Graphic could not be saved for the next visit:', e); if (isQuotaError(e)) reportStorageFull(); }
}
async function dbGet(id) {
  try {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const rq = db.transaction(STORE).objectStore(STORE).get(id);
      rq.onsuccess = () => resolve(rq.result); rq.onerror = () => reject(rq.error);
    });
    db.close();
    return record || null;
  } catch (e) { return null; }
}

// ── textures ─────────────────────────────────────────────
function makeTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
const entryOf = (id, res, canvas, pdf) => ({ id, name: res.name, kind: res.kind, canvas, tex: makeTexture(canvas), aspect: canvas.width / canvas.height, pdf });

// ── lifecycle ────────────────────────────────────────────
/** Register an ingested image: keeps it in memory and saves a copy for the next visit. Returns its id. */
export async function registerImage(res) {
  const id = newId('img');
  const pdf = res.pdfDoc ? { doc: res.pdfDoc, page: res.page, numPages: res.numPages } : null;
  images.set(id, entryOf(id, res, res.canvas, pdf));
  const blob = await new Promise((resolve) => res.canvas.toBlob(resolve, 'image/webp', 0.92));
  if (blob) await dbPut({ id, name: res.name, kind: res.kind, blob });
  emit();
  return id;
}
/** Load saved images back (after a refresh). Returns when every id is ready or known missing. */
export async function ensureImages(ids) {
  let changed = false;
  const missing = [...new Set(ids)].filter((id) => id && !images.has(id));
  await Promise.all(missing.map(async (id) => {
    if (isLibImage(id)) {
      try {
        const blob = await (await fetch(libUrl(id))).blob();
        const bmp = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width; canvas.height = bmp.height;
        canvas.getContext('2d').drawImage(bmp, 0, 0);
        images.set(id, entryOf(id, { name: 'Built-in graphic', kind: 'raster' }, canvas, null));
        changed = true;
      } catch (e) { console.warn('Built-in graphic could not be loaded:', id, e); }
      return;
    }
    const rec = await dbGet(id);
    if (!rec) return;
    try {
      const bmp = await createImageBitmap(rec.blob);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      images.set(id, entryOf(id, rec, canvas, null));
      changed = true;
    } catch (e) { console.warn('Saved graphic could not be reopened:', e); }
  }));
  if (changed) emit();
}
/** Free the GPU memory of images no item uses any more. */
function pruneImages(usedIds) {
  for (const [id, im] of images) {
    if (usedIds.has(id)) continue;
    im.tex.dispose(); im.canvas.width = 0;
    if (im.pdf) { try { im.pdf.doc.destroy(); } catch (e) { /* already gone */ } }
    images.delete(id);
  }
}
/** Delete every saved graphic that no saved design uses any more (memory + this browser's IndexedDB). */
export async function clearSavedImages(keepIds = new Set()) {
  pruneImages(keepIds); emit();
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE), rq = st.getAllKeys();
      rq.onsuccess = () => { rq.result.forEach((k) => { if (!keepIds.has(k)) st.delete(k); }); };
      tx.oncomplete = resolve; tx.onerror = resolve;
    });
    db.close();
  } catch (e) { /* nothing saved */ }
}

// ── glow color ───────────────────────────────────────────
/** The color a lit fabric's halo takes from an image: its average, lifted so the glow stays readable (null: nothing to average). */
export function glowColorOf(id) {
  const im = images.get(id); if (!im) return null;
  if (im.glow !== undefined) return im.glow;
  const N = 12, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im.canvas, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  if (!n) return (im.glow = null);
  const col = new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace), hsl = {};
  col.getHSL(hsl, THREE.SRGBColorSpace);
  col.setHSL(hsl.h, Math.min(1, hsl.s * 1.4 + 0.05), Math.min(0.65, Math.max(0.5, hsl.l)), THREE.SRGBColorSpace);
  return (im.glow = col);
}
