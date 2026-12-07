// The backdrop.com logo: every graphic carries it once, in the bottom-right corner of the whole graphic (seen from outside),
// that is on the face at the right end of its strip.
// It is always on (no toggle) and is drawn by the panel shader, so the 3D view, screenshots, the AI render and the
// quote PDF all show it; the editor's unrolled view draws the same rectangle with `logoRect`.
// It is the white logo on a black plate, so it reads on any graphic.
import * as THREE from 'three';
import { notifyImagesChanged } from './store.js';

const IN = 0.0254;
export const LOGO_SCREEN = 0.1;                          // logo width as a share of the viewport height: the same size on screen at any zoom, on any graphic
export const LOGO_EDITOR_PX = 56;                        // its width in the editor's unrolled view, in CSS px
const LOGO_MARGIN = 0.2;                                 // gap to the right and bottom edges of the face, as a share of the logo's width
const LOGO_MAX_H_SHARE = 0.6;                            // never taller than this share of the face
const LOGO_FLOOR = 12 * IN;                               // the shared logo width never goes below 12" (a face that cannot hold it shrinks its own logo)
const LOGO_PAD = 0.25;                                   // black plate around the logo, as a share of the logo's height
export const LOGO_RADIUS = 0.3;                          // plate corner radius, as a share of the plate's height
export const LOGO_ASPECT = 821 / 314;                    // width / height of the artwork
const LOGO_TEX_W = 1024;

const BASE = import.meta.env?.BASE_URL ?? '/';                 // no env outside Vite (the Node tests)
const SRC = { light: `${BASE}backdrop-logo-inverse.png` };      // white text: it sits on a black plate

function makeLogo(url) {
  const canvas = document.createElement('canvas');
  canvas.width = 1; canvas.height = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 8;
  const entry = { tex, canvas, ready: false };
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      canvas.width = Math.min(LOGO_TEX_W, img.width); canvas.height = Math.round((canvas.width * img.height) / img.width);
      const x = canvas.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, canvas.width, canvas.height);
      tex.dispose(); tex.needsUpdate = true; entry.ready = true;
      notifyImagesChanged();
    };
    img.src = url;
  }
  return entry;
}
let logos = null;
/** { light }: { tex, canvas, ready }. Loaded once, on first use. */
export const getLogos = () => (logos ||= { light: makeLogo(SRC.light) });

/** The face of a set that carries the logo: the one that ends furthest right on the strip, the lowest of those (a header stacked on a panel ends there too). */
export function logoKey(set, geo) {
  let best = null, bx = -Infinity, by = Infinity;
  for (const k of set.keys) {
    const f = geo.get(k); if (!f || !f.hasFabric) continue;
    const x = set.s0.get(k) + f.w;
    if (x > bx + 0.01 || (Math.abs(x - bx) <= 0.01 && f.bot < by)) { best = k; bx = x; by = f.bot; }
  }
  return best;
}

/**
 * Where the logo sits on a face, in strip coordinates (x along the strip, y = height), or null when the face is too small.
 * `s0` is where the face starts on the strip; `geo` is its faceGeo (w, top, bot); `w` the logo width wanted (metres).
 * x0..y1 is the black plate; lx0..ly1 the (white) logo on it.
 */
export function logoRect(geo, s0, w) {
  w = Math.min(w, fits(geo));
  if (!(w > 0.01)) return null;
  const h = w / LOGO_ASPECT, pad = h * LOGO_PAD, m = w * LOGO_MARGIN, x1 = s0 + geo.w - m, y0 = geo.bot + m;
  const x0 = x1 - w - 2 * pad, y1 = y0 + h + 2 * pad;
  return { x0, x1, y0, y1, lx0: x0 + pad, lx1: x1 - pad, ly0: y0 + pad, ly1: y1 - pad };
}

/** Widest logo (metres) a face can hold. */
const fits = (geo) => {
  const fh = geo.top - geo.bot, k = 1 + (2 * LOGO_PAD) / LOGO_ASPECT + 2 * LOGO_MARGIN;
  return Math.min(geo.w / k, (fh * LOGO_MAX_H_SHARE) / (1 + 2 * LOGO_PAD) * LOGO_ASPECT);
};

/**
 * Size every graphic's logo for the camera. They all get the SAME real-world size (so they look alike on every panel,
 * only perspective makes the nearer ones bigger), and that size follows the zoom: it is LOGO_SCREEN of the viewport
 * height at the distance of the point the camera looks at, so it also looks the same whatever the size of the booth.
 * It is capped by the smallest face that carries a logo (never below LOGO_FLOOR), so no logo is cut off.
 * Called every frame; `mats(key)` gives the fabric materials of a face, `matU` their uniforms.
 */
export function placeLogos(graph, camera, target, mats, matU) {
  if (!graph) return;
  const perM = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / (camera.zoom || 1);   // viewport height per metre of distance
  let w = camera.position.distanceTo(target) * perM * LOGO_SCREEN;
  for (const set of graph.sets) { const geo = set.logoKey && graph.geo.get(set.logoKey); if (geo) w = Math.min(w, fits(geo)); }
  w = Math.max(w, LOGO_FLOOR);
  for (const set of graph.sets) {
    const lk = set.logoKey, geo = lk && graph.geo.get(lk), lr = geo ? logoRect(geo, set.s0.get(lk), w) : null;
    for (const key of set.keys) for (const mat of mats(key)) {
      const u = matU.get(mat); if (!u) continue;
      if (!lr) { u.uLogoOn.value = 0; continue; }
      u.uLogoRect.value.set(lr.x0, lr.y0, lr.x1, lr.y1); u.uLogoIn.value.set(lr.lx0, lr.ly0, lr.lx1, lr.ly1);
    }
  }
}
