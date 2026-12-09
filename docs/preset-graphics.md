# Presets with built-in graphics

A preset item can ship with graphics already on its panels. The customer sees them but cannot reuse or download the source files
(built-in images are not listed in the editor's "Use an image from this design" row and are never uploaded anywhere).
"Clear graphics" (bottom toolbar, only shown when the design has graphics) leaves every panel white; it is undoable.

## Format

Add `gfx` to any item of the preset JSON (same shape the app saves on scene items, see `src/three/graphics/index.js`):

```json
{ "modelId": "...", "x": 0, "z": 0, "rotY": 0,
  "gfx": { "front": { "set": "a", "img": "presets/graphics/core-front.webp",
                       "cx": 1.2, "oy": 0, "scale": 1, "bw": 2.4, "bh": 2.4, "fit": "fill", "deg": 0 } } }
```

- `img` is a path relative to the app base URL (or a full https URL) of an image hosted with the app, e.g. `public/presets/graphics/`.
- Faces that share the same `set` value (inside one preset) share one graphic across panels. Set ids are made unique each time the preset is loaded.
- Easiest way to author: place a graphic in the editor, copy the item's `gfx` from the saved design, and swap `img` for the hosted path.
