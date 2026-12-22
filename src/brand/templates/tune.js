// ─────────────────────────────────────────────────────────────
// Numbers that shape the brand templates. They are the "starting values" of the approved Booth graphics rules
// (Template Lab review, 2026-12-22). Sizes are in METRES on the real surface unless the name says otherwise (1 m = `K` canvas pixels).
// ─────────────────────────────────────────────────────────────
export const TUNE = {
  // canvas
  MAX_CARD_PX: 1536,            // longest side of a rendered scene, in pixels
  MAX_PM: 700,                  // never more pixels per metre than this

  // scenes: surfaces on the same plane that touch each other (panels, and the poles next to them) are designed as ONE picture and sliced
  SCENE_GAP_U: 0.15,            // max horizontal gap (m) between two parts of one scene
  SCENE_GAP_V: 0.06,            // max vertical gap (m)
  WIDE_MIN_W: 1.5,              // a scene at least this wide (m) is a "wide wall", narrower is a single panel
  TOWER_MIN_H: 2.9,             // or a narrow scene at least this tall (m), or with panels stacked on top of each other, is a tower
  TOWER_MAX_W: 1.3,
  HEADLINE_MIN_W: 0.9,          // the wall that carries the message must be at least this wide (m)

  // look (lab sliders)
  LOGO_SCALE: 1.05,
  HEAD_SCALE: 0.5,              // headline letter size: about 16-21 cm on a wide wall, 8-9 cm on a single panel
  MARGIN: 1.15,                 // 11.5 cm around logo and text, 16 cm on wide walls
  GRADIENT: 0.25,               // light and shade on solid color
  MOTIF: 0.45,                  // ribbon strength
  MAX_WORDS: 10,                // up to this many words a tagline can be a headline; longer is set complete and small, or left out

  // logo
  WIDE_LOGO_ASPECT: 6,          // wider than this (times its height) is a "very wide" logo: up to 90% of the width, and a hint to ask for a compact one
  NARROW_SURFACE_M: 1.2,        // a very wide logo on a surface narrower than this (m) gets the hint

  // photos
  BUSY: 0.105,                  // text-zone busyness above which the photo gets no text
  HERO_MIN_PX: 560,             // a hero whose short side is smaller than this is skipped (too small to print)
  HERO_BUSY_MAX: 0.30,          // gradient density above this = too busy / looks like text or noise: skipped
  HERO_TEXT_BLOCKS_MAX: 0.20,
  ANALYSIS_PX: 256,             // longest side of the downscaled copy used for pixel analysis
};
