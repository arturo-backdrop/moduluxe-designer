// ─────────────────────────────────────────────────────────────
// Every number that shapes the brand templates lives here, so a look can be tuned without reading the recipes.
// Sizes are in METRES on the real surface unless the name says otherwise (the canvas is scaled so 1 m = `pm` pixels).
// ─────────────────────────────────────────────────────────────
export const TUNE = {
  // canvas
  MAX_CARD_PX: 1536,            // longest side of a rendered scene, in pixels
  MAX_PM: 700,                  // never more pixels per metre than this (small surfaces stay sharp but cheap)

  // scenes: surfaces on the same plane that touch each other are designed as ONE picture and then sliced
  SCENE_GAP_U: 0.15,            // max horizontal gap (m) between two panels of one scene
  SCENE_GAP_V: 0.06,            // max vertical gap (m)
  TOWER_MAX_W: 0.75,            // a scene narrower than this (m) uses the "tower" recipes
  HEADLINE_MIN_W: 0.9,          // a scene must be at least this wide (m) to carry a big headline
  HEADLINE_EVERY: 2,            // headline on every Nth wide wall scene (1 = all). Keeps a booth from repeating itself
  TEXT_BUDGET: { wall: 2, header: 1, tower: 1, counter: 1 },   // max scenes per kind that carry the headline text

  // logo
  LOGO_MIN_CONTRAST: 2.0,       // below this against what is under it, the logo gets a plate (or the ground changes)
  LOGO_BIG_W: 0.82,             // "big centred logo": box width as a fraction of the surface...
  LOGO_BIG_MAX_M: 1.8,          // ...but never wider than this (m)
  LOGO_BIG_MAX_H: 0.34,         // ...nor taller than this fraction of the surface height
  LOGO_SMALL_M: 0.6,           // "small logo with margin": box width (m)
  LOGO_SMALL_MAX_FRAC: 0.7,    // ...capped at this fraction of the surface width
  LOGO_SMALL_MAX_H: 0.12,       // ...and this fraction of the height
  MARGIN_M: 0.09,               // margin for corner logos and text (m); also capped to 9% of the shorter side
  PLATE_PAD: 0.28,              // plate padding around a logo, as a fraction of the logo height
  PLATE_BUSY: 0.16,             // a plate is also drawn when the area under the logo is this busy (luminance spread, 0-1)

  LOGO_WIDE_BOOST: 1.5,         // very wide logos (aspect over 4) get this much more width, so they do not shrink to a sliver

  // heroes
  HERO_MIN_PX: 560,             // a hero whose short side is smaller than this is skipped (too small to print)
  HERO_BUSY_MAX: 0.30,          // gradient density above this = too busy / looks like text or noise: skipped
  HERO_TEXT_BLOCKS_MAX: 0.20,   // share of analysis blocks that look like text/noise above which the hero is skipped
  HERO_MAX_CROP: 0.34,          // a hero is cropped (cover) only when it loses at most this share; otherwise it is kept whole
  HERO_DETAIL_ZOOM: 2.2,        // zoom of the "detail" crop used on side panels
  ANALYSIS_PX: 256,             // longest side of the downscaled copy used for pixel analysis

  // text
  HEADLINE_MAX_LINES: 5,
  HEADLINE_MAX_M: 0.34,         // biggest headline size (m of text height)
  NAME_FALLBACK_W: 0.7,

  // character (look) inference from the brand colors
  PLAYFUL_SAT: 0.62,            // primary saturation above this (with a lively secondary) = playful
  SOBER_SAT: 0.28,              // primary saturation below this = sober
  SOBER_DARK: 0.2,              // primary lightness below this (HSL) = sober, unless very saturated

  // decoration
  PLAYFUL_SHAPES: 3,
  VIGNETTE: 0.12,
};
