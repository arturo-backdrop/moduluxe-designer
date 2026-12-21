# Brand your booth

A button in the bottom toolbar ("Brand your booth", right after "Clear graphics") dresses the empty surfaces of a finished booth with a customer's brand.
Code: `src/brand/` (templates, planning, state) and `src/components/BrandFlow.jsx` (screens). The result is ordinary panel graphics (`item.gfx`), so undo, autosave and saved designs work as usual.

## Flow

1. Click **Brand your booth** (needs at least one item in the design).
2. (Only when started from the toolbar) "Is your design finished?" → *Brand it now* / *I'll finish my design first* (asked once; afterwards only a quiet "New panels added. Dress them?" nudge after a brand was applied).
   After "Start with a preset" the paste screen opens right away (a preset is a complete booth).
3. Paste the brand JSON (or "Fill in a sample").
4. Loading screen → panels rise one by one from the floor → graphics sweep on bottom to top, all surfaces at once (~1.5 s). The rise is capped at about 1 s however many pieces there are. The camera is locked while it plays. **Skip** jumps to the end; afterwards **Replay**, **Start over** and **Keep it**.
5. Later, inside the Graphic panel ("Brand" section): style chips (Mix / Logo on color / Photos), *No logo*, *Re-apply brand*, *Remove brand*, *Change brand*.

## Input (for now: pasted JSON, no website, no proxy, no AI)

```json
{ "logo": "url_to_logo", "primaryColor": "#HEX", "secondaryColor": "#HEX", "companyName": "name", "tagLine": "tagline", "heroImages": ["url_1", "url_2"] }
```

Text copied from Markdown or rich text is cleaned first (trailing `\`, `\:` escapes, `&#x20;` entities, curly quotes, code fences). Invalid JSON shows an error with the line; missing or invalid fields are reported and whatever is present is used. All fields are stored (in `localStorage`, key `moduluxe-brand:v1`); the templates use them.
Image addresses must allow other websites to load them (CORS). If one does not, the notice says which image failed and the rest still applies. `data:` URLs always work, and the sample uses generated images.

## Templates (`src/brand/templates/`)

Everything is analysed and drawn in the browser (canvas): no server, no AI. Entry point `renderDesign()` in `templates/index.js`; `brand.js planBrand()` turns the pictures into panel graphics.

**Palette and character.** `makePalette()` builds a ground gradient from the primary color (secondary as accent). If the logo would not read on it (contrast below `LOGO_MIN_CONTRAST`) the ground switches to the secondary color or a lighter/darker shade; a plate is drawn behind a logo only when the area under it is still too close or too busy. The look is inferred from the colors: **sober** (grey, black, very dark or very pale), **playful** (saturated and lively with a contrasting secondary: bold shapes, uppercase black type), **modern** (everything else: soft glow).

**Scenes.** Panels on the same plane that touch each other are designed as ONE picture and then sliced, so a hero or a band runs across them. Headers, counters, doors, sides, poles and canopies are designed on their own. Which is which comes from `roles.js`.

**Levels (it always falls back, never blank).**
- **L0** logo + colors: ground, big logo on counters/towers/the main wall, small logo with margin elsewhere.
- **L1** plus tagline (or the company name): a big headline on wide walls, a header, a tower. `HEADLINE_EVERY` and `TEXT_BUDGET` stop a booth from repeating it on every panel.
- **L2** plus hero images: the biggest wall scene gets the best hero (cropped only up to `HERO_MAX_CROP`, otherwise kept whole over a soft backdrop); the headline goes in the quietest zone found by pixel analysis, with a soft pool behind it only if needed. One hero per wall scene; side scenes get alternating detail crops. Heroes smaller than `HERO_MIN_PX`, or too busy / text-like (checked on a 256 px copy), are skipped with a notice.

**Recipes** (`recipes.js`, about 4-6 per kind): wall, tower, header, counter, side, pole, canopy; e.g. `wall2_full`, `wall2_band`, `wall1_block`, `counter0_logo`. Each brand picks among them with a seeded choice (same brand, same look), penalising a recipe already used on the booth. `gfx.brand.rule` stores the recipe id. All the numbers (logo sizes in metres, margins, thresholds, text budget) are in `templates/tune.js`.

The Graphic editor style chips: *Mix* (above), *Logo on color* (no photos), *Photos* (heroes on every wall and tower scene that can take one).

## Preview gallery (dev only)

`/dev/?brandgallery=1` (the dev preview and `vite dev`; not in production builds). Tab **Booth** dresses 12 sample brands (dark, light, colorful, no tagline, no heroes, logo only, vertical logo, very wide logo, busy photos, logo-same-color-as-ground, plus a Backdrop stand-in) on the same booth, with the planner's real choices and notices. Tab **Templates** shows every recipe on every brand. "variation seed" shows other picks; "Add brand JSON" renders your own brand (real URLs need CORS). Fixtures of real booths (`The Core`, `The Vortex`, `The Peak`, `Flow`, `The Bloom`) are in `src/brand/gallery/fixtures.json`.

## What is never touched

Generated graphics carry `gfx[face].brand = { sig, rule }`. *Re-apply* fills empty surfaces and refreshes graphics Brand made itself and nobody edited (the signature still matches). A graphic the user uploaded, moved, scaled, rotated or added panels to is never changed or removed.

## Engine hooks

- `graph.js`: `setRevealStyle({ up, ms })` makes the next images that land sweep bottom to top over `ms`; the shader has a `uRevUp` uniform.
- `Viewport.jsx`: `eng.brand.rise()` / `finishRise()` (panels grow from the floor one by one), `eng.gfx.freshGraph()`.
