// The backdrop.com logo: every graphic carries it once, in the bottom-right corner of the whole graphic (seen from outside),
// that is on the face at the right end of its strip.
// It is always on (no toggle) and is drawn by the panel shader, so the 3D view, screenshots, the AI render and the
// quote PDF all show it; the editor's unrolled view draws the same rectangle with `logoRect`.
// The light or dark version is picked by how bright the panel is under the logo (the shader samples it).
import * as THREE from 'three';
import { notifyImagesChanged } from './store.js';

const IN = 0.0254;
export const LOGO_MARGIN = 2 * IN;                       // from the right and bottom edges of the face
const LOGO_SHARE = 0.3;                                  // of the width of the face it sits on…
const LOGO_MIN = 12 * IN, LOGO_MAX = 24 * IN;            // …within these widths
const LOGO_MAX_H_SHARE = 0.3;                            // and never taller than this share of the face
export const LOGO_ASPECT = 821 / 314;                    // width / height of the artwork
const LOGO_TEX_W = 1024;

const BASE = import.meta.env?.BASE_URL ?? '/';                 // no env outside Vite (the Node tests)
const SRC = { dark: `${BASE}backdrop-logo.png`, light: `${BASE}backdrop-logo-inverse.png` };   // dark text for light panels, white text for dark ones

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
/** { dark, light }: each { tex, canvas, ready }. Loaded once, on first use. */
export const getLogos = () => (logos ||= { dark: makeLogo(SRC.dark), light: makeLogo(SRC.light) });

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
 * `s0` is where the face starts on the strip; `geo` is its faceGeo (w, top, bot).
 */
export function logoRect(geo, s0) {
  const fh = geo.top - geo.bot;
  let w = Math.min(Math.max(geo.w * LOGO_SHARE, LOGO_MIN), LOGO_MAX, geo.w - 2 * LOGO_MARGIN);
  w = Math.min(w, (fh * LOGO_MAX_H_SHARE) * LOGO_ASPECT);
  if (!(w > 1 * IN)) return null;
  const h = w / LOGO_ASPECT, x1 = s0 + geo.w - LOGO_MARGIN, y0 = geo.bot + LOGO_MARGIN;
  return { x0: x1 - w, x1, y0, y1: y0 + h };
}
