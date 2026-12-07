// ─────────────────────────────────────────────────────────────
// Panel graphics — show a customer image/PDF/SVG on the fabric of
// Moduluxe panels (visualizer only, nothing here is meant for print).
//
// Data lives on the scene items, so undo, autosave and presets work for free:
//   item.gfx = { front?: Gfx, back?: Gfx, left?: Gfx, left2?: Gfx, … }
//   Gfx      = { set, img, cx, oy, scale, bw, bh, fit, deg }  (bw/bh: the image's own size; deg: clockwise turn. Old saves: rot = quarter turns)
// A "set" is one graphic plus the panel faces that share it. Every member of a
// set carries the same placement numbers. Images are stored in IndexedDB by id
// (localStorage is too small); items only keep the id.
//
// The graphic is projected with a shader instead of UVs. Each face gets a
// position on an "unrolled strip" (s0), so one graphic can run across several
// panels, around corners, over panels that face opposite directions, and under
// a header stacked on top.
//
// Modules (each imports only from the ones above it):
//   common   faces, model rules, tolerances, ids
//   store    uploaded images: memory, GPU textures, IndexedDB
//   ingest   PNG/JPG/WebP/GIF/AVIF/SVG/PDF file → canvas
//   shader   the patch added to the fabric material
//   faces    which fabric pieces of a model are its faces, and where they are
//   layout   how faces join and where each sits on the strip
//   graph    scene → graph, graph → materials
//   ops      edits (pure: items in → items out)
//   logo     the backdrop.com logo every graphic carries (bottom-right of the whole graphic, always on)
// ─────────────────────────────────────────────────────────────
export { GfxError, FACES, ALL_FACES, FACE_LABEL, LIGHTBOX, ARCH, baseFace, faceKey, splitKey } from './common.js';
export { getImage, registerImage, ensureImages, clearSavedImages, onImagesChanged, usedImageIds, gfxMemoryMB } from './store.js';
export { ingestFile, ingestPdfPage, setMaxTexture } from './ingest.js';
export { ensurePanel, isGraphicPanel } from './faces.js';
export { hasFaceAbove } from './layout.js';
export { buildGraph, applyGraph, tickGraphics, graphSignature, setGlowTint } from './graph.js';
export { opEnsureSet, opEnsureRowSet, opRowRefit, opCleanup, opDetach, opRemove, opAdd, opAssignImage, opUpdate, opRefit, opRotate, opRotateTo, opClearImage, canAdd } from './ops.js';
export { gfxPose, normDeg } from './common.js';
export { getLogos, logoRect, createLogoPlates, LOGO_EDITOR_PX, LOGO_RADIUS } from './logo.js';
