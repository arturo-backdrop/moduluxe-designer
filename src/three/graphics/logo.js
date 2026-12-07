// The backdrop.com logo: every graphic carries it once, in the bottom-right corner of the whole graphic (seen from outside),
// that is on the face at the right end of its strip.
// It is always on (no toggle) and is drawn by the panel shader, so the 3D view, screenshots, the AI render and the
// quote PDF all show it; the editor's unrolled view draws the same rectangle with `logoRect`.
// It is the white logo on a black plate, so it reads on any graphic.
import * as THREE from 'three';
import { notifyImagesChanged } from './store.js';

const IN = 0.0254;
export const LOGO_WIDTH = 12 * IN;                       // the logo is 12" wide on every graphic (the plate around it is a little bigger)
export const LOGO_EDITOR_PX = 56;                        // its width in the editor's unrolled view, in CSS px
const LOGO_MARGIN = 0.35;                                 // gap to the right and bottom edges of the face, as a share of the logo's width
const LOGO_MAX_H_SHARE = 0.6;                            // never taller than this share of the face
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

// ── the logo in the 3D view: a plate of its own, not part of the graphic's projection ──
// One flat plate per graphic, lying on the bottom-right corner of its last face. Every plate is LOGO_WIDTH wide (12") at the
// distance the camera is looking at, and is scaled by its own distance from the camera (within a range) so that all of them
// look the same size on screen whatever the size of the panel or the graphic; zooming out shrinks them with the booth.
function makePlateTexture(logoCanvas) {
  const H = 256, pad = (H / (1 + 2 * LOGO_PAD)) * LOGO_PAD, lh = H - 2 * pad, lw = lh * LOGO_ASPECT, W = Math.round(lw + 2 * pad);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.beginPath(); x.roundRect(0, 0, W, H, H * LOGO_RADIUS); x.fill();
  x.imageSmoothingQuality = 'high'; x.drawImage(logoCanvas, pad, pad, lw, lh);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  return tex;
}

const ray = new THREE.Raycaster(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
const _p = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _z = new THREE.Vector3();
/** Create the plates (they live in `parent`). `update(graph, camera, target, meshesOf)` every frame (`meshesOf(key)`: the fabric meshes of a face); `dispose()` when the view goes away. */
export function createLogoPlates(parent) {
  const group = new THREE.Group(); group.name = 'backdrop-logo-plates'; parent.add(group);
  const geom = new THREE.PlaneGeometry(1, 1), mats = [], plates = new Map();   // set key -> mesh
  let tex = null, texFor = null;
  const material = () => {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    mats.push(m); return m;
  };
  const shared = material();
  return {
    group,
    update(graph, camera, target, meshesOf) {
      const L = getLogos().light;
      if (L.ready && texFor !== L.canvas) { tex?.dispose(); tex = makePlateTexture(L.canvas); texFor = L.canvas; shared.map = tex; shared.needsUpdate = true; }
      const live = new Set();
      for (const set of graph ? graph.sets : []) {
        const lk = set.logoKey, geo = lk && graph.geo.get(lk);
        if (!geo || !geo.hasFabric || geo.down || !set.g || !set.g.img || !tex) continue;
        const id = `${set.id}:${set.part}`; live.add(id);
        let mesh = plates.get(id);
        if (!mesh) { mesh = new THREE.Mesh(geom, shared); mesh.renderOrder = 5; mesh.frustumCulled = false; group.add(mesh); plates.set(id, mesh); }
        if (mesh.userData.graph !== graph) {                                           // where the fabric really is: the snap plane can sit behind it
          mesh.userData.graph = graph; mesh.userData.surf = -1;
          const objs = meshesOf ? meshesOf(lk) : [];
          if (objs.length) {                                                           // sample under the whole plate and take the most outward point (edges overlap, fabric bulges)
            const lw = LOGO_WIDTH * (1 + LOGO_MARGIN) + 0.05;
            for (const dx of [0.03, lw / 2, lw]) for (const y of [0.05, 0.2, 0.35]) {
              _o.copy(geo.R).addScaledVector(geo.r, -dx); _o.y = geo.bot + y; _o.addScaledVector(geo.n, 1); _d.copy(geo.n).negate();
              ray.set(_o, _d); ray.far = 2;
              const hit = ray.intersectObjects(objs, false)[0];
              if (hit) mesh.userData.surf = Math.max(mesh.userData.surf, 1 - hit.distance);   // signed distance of the fabric from the snap plane, along the normal
            }
          }
          if (mesh.userData.surf === -1) mesh.userData.surf = 0;
        }
        // where the plate's bottom-right corner goes: the face's right end, at the bottom (strip y = height), a margin in
        _p.copy(geo.R); _p.y = geo.bot;                                                // faces are walls: `up` is world up
        _c.copy(_p).addScaledVector(geo.n, mesh.userData.surf + 0.012);                // 12 mm off the fabric, so it never sinks into it
        const plateOf = (lw) => lw + (2 * LOGO_PAD * lw) / LOGO_ASPECT;
        // 12" wide, tucked a margin in from the corner; a face too narrow for that (a door leaf) gets a smaller margin, then a smaller plate, so it is never cut off
        const near = THREE.MathUtils.clamp(_c.distanceTo(camera.position) / Math.max(camera.position.distanceTo(target), 0.5), 0.6, 1.8);   // nearer than the focus: smaller, farther: bigger
        let logoW = LOGO_WIDTH * near; if (plateOf(logoW) > geo.w - 0.02) logoW = (geo.w - 0.02) / (plateOf(1));
        const h = logoW / LOGO_ASPECT, m = Math.max(0.01, Math.min(logoW * LOGO_MARGIN, geo.w - plateOf(logoW) - 0.01));
        const pw = plateOf(logoW), ph = h * (1 + 2 * LOGO_PAD);
        _c.addScaledVector(geo.r, -(m + pw / 2)).y += m + ph / 2;
        _m.makeBasis(geo.r, _z.set(0, 1, 0), geo.n);
        mesh.position.copy(_c); mesh.quaternion.setFromRotationMatrix(_m); mesh.scale.set(pw, ph, 1);
        mesh.visible = true;
      }
      for (const [id, mesh] of plates) if (!live.has(id)) { if (mesh.visible) mesh.visible = false; }
    },
    dispose() { parent.remove(group); geom.dispose(); mats.forEach((m) => m.dispose()); tex?.dispose(); },
  };
}
