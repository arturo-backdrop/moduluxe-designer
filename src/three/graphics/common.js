// Shared vocabulary of the panel-graphics modules: faces, which models can carry graphics, tolerances, ids.

export class GfxError extends Error {}

export const PAINT_MAT = 'paint_color';                            // name of the fabric material in the GLBs
export const EMISSIVE_MAT = 'emissive_color';                      // the lit fabric of a lightbox
export const MAX_FILE = 40 * 1024 * 1024;                          // largest file a customer can upload

// ── faces ────────────────────────────────────────────────
// The four directions. A wall made of several flat panels gets one face per panel ('left', 'left2', 'left3'…),
// so a face id is a direction plus an optional number; `baseFace` gives the direction back.
export const FACES = ['front', 'back', 'left', 'right'];
export const FACE_LABEL = { front: 'Front', back: 'Back', left: 'Left side', right: 'Right side', down: 'Underside' };
/** The faces the editor can offer. `down` is a horizontal face (canopies): it is not one of the four wall directions in FACES. */
export const ALL_FACES = [...FACES, 'down'];
export const baseFace = (face) => face.replace(/\d+$/, '');
export const isSide = (face) => { const b = baseFace(face); return b === 'left' || b === 'right'; };
/**
 * Outward normal `n`, left-to-right direction `r` and the direction `up` of the image (seen from outside), in container space.
 * Walls read upwards; the underside of a canopy reads towards the wall it hangs from (local -z), as seen by someone standing in the booth.
 */
export const FACE_DEF = {
  front: { n: [0, 0, 1], r: [1, 0, 0], up: [0, 1, 0] },
  back: { n: [0, 0, -1], r: [-1, 0, 0], up: [0, 1, 0] },
  right: { n: [1, 0, 0], r: [0, 0, -1], up: [0, 1, 0] },
  left: { n: [-1, 0, 0], r: [0, 0, 1], up: [0, 1, 0] },
  down: { n: [0, -1, 0], r: [-1, 0, 0], up: [0, 0, -1] },
};

/** A face of one scene item, e.g. `storage_1|left2`. */
export const faceKey = (uid, face) => `${uid}|${face}`;
export const splitKey = (key) => { const i = key.lastIndexOf('|'); return { uid: key.slice(0, i), face: key.slice(i + 1) }; };

export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ── which models can carry graphics ──────────────────────
/** The Corner Pole: a ~4 cm square post that fills the gap where two panels meet at an angle. All four of its sides carry graphics (each only ~4 cm wide). */
export const POLE = /^corner_pole/;
export const isPole = (modelId) => POLE.test(modelId || '');
export const SIDED = /^(storage_|header_(full|half|double)_panels|corner_pole)/;   // side walls and a deep shell (closets, 4-face headers) can carry graphics too
export const NOSNAP = /^header_/;                                      // flat models without snap_LM/RM: the ends of the fabric stand in for them
// Counters: the snaps sit on the ends of the top slab, which overhangs the body by ~11 cm, so the fabric is not snap to snap.
// Their faces start and end where the fabric does (the Counter Connector fills the gap between two bodies, the Corner's
// fabric meets the next body exactly), which keeps a graphic continuous across a run of counters.
export const HORIZONTAL = /^(full|half)_panel_canopy$/;                // a horizontal slab: its one face is the underside (`down`)
export const ON_FABRIC = /^(counter_|corner_connector)|_arch_lightbox$/;
/** A lightbox: its fabric is `emissive_color` (not `paint_color`) and the image lights up. The simple ones are two flat lit faces in one mesh (`front`, `back`), carved by plane. */
export const LIGHTBOX = /lightbox$/;
/** The Arch Lightbox: two lit legs (front and back of each, so `front`, `front2`, `back`, `back2`) and a lit beam (`down`). */
export const ARCH = /_arch_lightbox$/;
/** A console: a panel with a table in front. The table's pedestal is carved out of the fabric as its own faces (`front2`, `left`, `right`). */
export const CONSOLE = /^console_module/;
export const fabricOf = (modelId) => (LIGHTBOX.test(modelId) ? EMISSIVE_MAT : PAINT_MAT);
/** Deep counters keep all their fabric in one box: only these outer directions are carved out of it as faces. */
export const CARVE = { counter_small: ['front', 'left', 'right', 'back'], counter_medium: ['front', 'left', 'right', 'back'], counter_connector: ['front'], corner_connector: ['front', 'right'] };

// ── tolerances (metres) ──────────────────────────────────
export const MIN_FACE = 0.1;       // a piece of side wall narrower than this is an edge (a door leaf's), not a panel
export const MAX_SLAB = 0.25;      // thickest fabric piece taken as a panel face (flat slabs ~0.003, door leaves ~0.17)
export const JOIN_TOL = 0.2;       // face ends closer than this are "touching"
export const V_TOL = 0.05;         // a face sits on top of another when its bottom meets the other's top within this…
export const STACK_TOL = 0.15;     // …and both ends line up within this

/** Wrap an angle to [-180, 180). */
export const normDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
/**
 * How a graphic lies on the strip: its clockwise angle in degrees and the image's own (unturned) size, before `scale`.
 * Old saves have no `deg`: they kept quarter turns in `rot` and the turned box in bw/bh (a quarter turn swapped them).
 */
export function gfxPose(g) {
  if (g.deg != null) return { deg: g.deg, iw: g.bw, ih: g.bh };
  const q = g.rot || 0;
  return { deg: normDeg(q * 90), iw: q % 2 ? g.bh : g.bw, ih: q % 2 ? g.bw : g.bh };
}
