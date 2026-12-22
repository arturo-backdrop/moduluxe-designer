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

**How the pictures are made.** Since 2026-12-22 the templates follow the approved "Booth graphics rules" (Template Lab). Full description of the rules and the code that applies them: `docs/brand-templates.md`.

In short: one booth style for the whole booth (photo + brand color, or ribbon when there is no usable photo); panels on the same plane that touch each other (and the corner poles next to them) are ONE picture, sliced afterwards, so a photo runs onto the pole; one wall carries the message (logo + headline, never cut, once per booth); towers, headers, counter fronts and doors carry the logo; everything else is a clean photo, plain color or ribbon; counter and panel sides carry no logo. `gfx.brand.rule` stores the layout name (e.g. `wall-photo-lockup`). All numbers are in `templates/tune.js`.

The Graphic editor style chips: *Mix* (above), *Logo on color* (no photos), *Photos* (heroes on every wall and tower scene that can take one).

## Preview gallery (dev only)

`/dev/?brandgallery=1` (the dev preview and `vite dev`; not in production builds). Dresses 12 sample brands (dark, light, colorful, no tagline, no heroes, logo only, vertical logo, very wide logo, busy photos, logo-same-color-as-ground, plus a Backdrop stand-in) on the same booth, with the planner's real choices and notices. "Add brand JSON" renders your own brand (real URLs need CORS). `&preset=` and `&style=` pick the booth and style. Fixtures of real booths (`The Core`, `The Vortex`, `The Peak`, `Flow`, `The Bloom`) are in `src/brand/gallery/fixtures.json`.

## What is never touched

Generated graphics carry `gfx[face].brand = { sig, rule }`. *Re-apply* fills empty surfaces and refreshes graphics Brand made itself and nobody edited (the signature still matches). A graphic the user uploaded, moved, scaled, rotated or added panels to is never changed or removed.

## Engine hooks

- `graph.js`: `setRevealStyle({ up, ms })` makes the next images that land sweep bottom to top over `ms`; the shader has a `uRevUp` uniform.
- `Viewport.jsx`: `eng.brand.rise()` / `finishRise()` (panels grow from the floor one by one), `eng.gfx.freshGraph()`.
