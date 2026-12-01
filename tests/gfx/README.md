# Graphics regression tests

`npm run test:gfx` (after `npm run build`) runs two checks that guard the panel-graphics code in `src/three/graphics/`:

- `layout.test.mjs` — pure, in Node. Builds synthetic panels, headers and closets, joins them and edits their graphics, and compares the result with `expected/layout.json`.
- `snapshot.cjs` — in a headless Chrome. Loads 18 presets and one extra case (an Arch Lightbox added to The Core) in the real app, lists every face (position, size, height) and who can join whom, and compares with `expected/snapshot.json`. It needs:
  - `PLAYWRIGHT` — path of the playwright package if it is not installed in the project
  - `CHROME` — Chrome binary (default `/usr/bin/google-chrome`)
  - `LIB` — local copy of the model library (`Backdrop-3D-Library/models/backdrops/Moduluxe/`) so the GLBs load offline

When a change on purpose moves the expected values (a new model rule, a library fix), look at the diff, then run either script with `--update` and commit the new expected file.
The app exposes `window.__moduluxe` only when opened with `?test`.
