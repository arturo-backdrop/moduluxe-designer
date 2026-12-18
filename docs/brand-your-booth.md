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

Text copied from Markdown or rich text is cleaned first (trailing `\`, `\:` escapes, `&#x20;` entities, curly quotes, code fences). Invalid JSON shows an error with the line; missing or invalid fields are reported and whatever is present is used. All fields are stored (in `localStorage`, key `moduluxe-brand:v1`); only the two rules below use them today.
Image addresses must allow other websites to load them (CORS). If one does not, the notice says which image failed and the rest still applies. `data:` URLs always work, and the sample uses generated images.

## Template rules (`src/brand/brand.js`, `RULES`)

| Rule | What it draws |
| --- | --- |
| `logo` | Solid `primaryColor` background with the logo centred at `LOGO_SCALE` (0.6) of the surface; the logo is fitted inside that box. With *No logo* (or no logo given) the company name is drawn instead. |
| `hero` | A hero image kept whole (original aspect ratio, never cropped) on ONE panel, as large as fits (`fit`, not `fill`). It is the real image, so in the Graphic editor the user can move it, scale it, or switch to Fill. |

`assign()` decides which rule each surface gets: each hero goes on one large wall panel (at least 0.8 m × 1.2 m, fronts first): the one whose proportions are closest to the image, so the least is left empty. Every other surface gets the logo rule (with no logo, the company name on the color). With no heroes, the logo rule is used everywhere. Every graphic-capable surface is dressed, including narrow tower sides and corner poles (logo rule, fitted inside the surface); only LED models and slivers the graphics engine does not treat as a panel are skipped.
Logos: a JPG's white background is removed automatically (white connected to the image border becomes transparent, soft edge, interior whites kept). It is skipped when the logo already has transparency, has no clear white border, or would lose more than `MAX_CLEARED` (60%) of its own area. Constants `WHITE_MIN`, `FEATHER_*`, `MAX_CLEARED` in `brand.js`. If the booth has no header, counter, etc., nothing is applied there.
More rules (per surface type, multi-panel graphics) plug into `RULES` and `assign()`; none are built yet.

## What is never touched

Generated graphics carry `gfx[face].brand = { sig, rule }`. *Re-apply* fills empty surfaces and refreshes graphics Brand made itself and nobody edited (the signature still matches). A graphic the user uploaded, moved, scaled, rotated or added panels to is never changed or removed.

## Engine hooks

- `graph.js`: `setRevealStyle({ up, ms })` makes the next images that land sweep bottom to top over `ms`; the shader has a `uRevUp` uniform.
- `Viewport.jsx`: `eng.brand.rise()` / `finishRise()` (panels grow from the floor one by one), `eng.gfx.freshGraph()`.
