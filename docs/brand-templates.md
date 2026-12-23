# Brand templates ("Brand your booth")

The brand pictures are drawn by `src/brand/templates/` from the approved **Booth graphics rules**
(Template Lab review by Arturo, 2026-12-22). Everything runs in the browser on canvas: no server, no AI.

## Files

| File | Job |
|---|---|
| `index.js` | `renderDesign()`: builds scenes from the surfaces, picks the booth style, paints each scene, slices it back into one picture per surface |
| `layouts.js` | What goes on each kind of object (message wall, quiet wall, tower, header, counter front, sides, door, pole-only) |
| `engine.js` | How things are painted: grounds, ribbon, headline text, logo (by area), photo crop + calm text zone, lockup |
| `tune.js` | The "starting values" (margins, headline size, logo scale, ribbon strength, thresholds) |
| `analyze.js`, `color.js` | Photo analysis (skip busy / tiny / text-like heroes), color helpers |

## Rules, in code

1. **One booth style** for every surface: photo + brand color (there is a usable photo) or ribbon (no photo, or style "Logo on color").
   A very dark brand color gives a near-black ground with the brand color as the ribbon light. A multicolor logo is never recolored: the ground changes instead.
2. **One job per surface.** Logo: counter front, tower top (top third), header, door (high). Message: ONE wall (the biggest front wall, at least 0.9 m wide).
   Everything else: clean photo, plain color or ribbon. Counter and panel sides never carry a logo.
3. **Headline once, never cut.** Up to 10 words it is a headline; longer, it is set complete and small under the logo (or left out if it would be unreadable).
   No tagline = logo only (the name is never written when the logo is there). Text is written as typed.
4. **Photo fills the whole panel**, no cards or bands. The crop and the text zone are chosen together (calmest area high up). A busy photo gets only the logo; if even that does not fit, it stays clean.
   Shade comes from the edge in the photo's own color, only as strong as needed for 4.5:1.
5. **Poles continue the panel next to them.** A corner pole is part of the scene of the panel it touches (same plane): the scene is rendered once, panel + pole, and the pole strip is sliced off. Text and logo stay on the panel, on its left.
6. **Logo by area, not width.** Very wide logos (more than 6x as wide as tall) may use 90% of the width; on a narrow surface (< 1.2 m) a note asks for a compact or stacked version. These notes show up in the Brand flow notices.
7. Rejected layouts are not coded: arches, frames, bands over photos, diagonal cuts, stripes, vertical/rotated logos, photo fading into dark, logo low with headline low.

## Dev preview

`/?brandgallery=1` (dev only): every sample brand on a fixed booth. `&preset=<booth>` and `&style=mix|logo|photos` pick the booth and style.
Fixtures live in `src/brand/gallery/fixtures.json`; "Tower + wall + pole + counter" and "The Peak + corner poles" were added to test towers and poles.

## Known gaps

* Font is Figtree (the app font), not Montserrat as in the lab.
* Each photo is used ONCE per booth (Arturo, 2026-12-22): the message wall takes the best one, then towers and the biggest walls in size order; when photos run out the rest is plain color or ribbon. A side face at least 0.6 m wide and 1 m tall counts as a wall.
* Towers whose faces meet at corners are one print wrapped around the column (one long strip, each face takes its slice), with the logo on the colored top of every face.
* Panel sides do not yet continue the photo (they are plain brand color, which the rules allow).
* The "light wall + dark counter" booth style from the lab is not a style of its own; a light brand color just turns the counter near-black.
