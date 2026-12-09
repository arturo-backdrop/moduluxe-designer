# Server contract (what Backdrop's server process depends on)

`moduluxe-designer` and `Backdrop-3D-Library` are production-critical: Backdrop's server team pulls from both and serves
the result at https://designer.backdrop.com/. This document records what that process relies on, so nobody breaks it by accident.
**Do not move, rename or restructure anything listed here without Arturo's OK and a heads-up to the server team.**

Legend: **[V]** verified in the repos / a build, **[L]** seen in the live site's resource list (not re-fetched), **[I]** inferred (confirm with the server team; sections 5-6 list what they have since confirmed).

## 1. App repo (`arturo-backdrop/moduluxe-designer`)

| Item | Value | |
|---|---|---|
| Build | `npm ci` then `npm run build` (= `vite build`), Node 20 in our workflows, output `dist/` | [V] |
| Deploy config | `deploy.config.js` at repo root, exports `DEPLOY` (`base`, `manifestUrl`, `presetsUrl`, `assetsDir`, `youtubeId`, ...). It is listed in `.gitignore` **but is tracked in git**, so it ships with the repo. | [V] |
| Base path | `DEPLOY.base` (repo has `/moduluxe-designer/`, GitHub Pages). Live site uses `/`. `VITE_BASE` env overrides it. | [V] repo, [L] live |
| Manifest URL | repo: `https://raw.githubusercontent.com/arturo-backdrop/Backdrop-3D-Library/main/models/manifest-client.json`. Live: `https://designer.backdrop.com/3d-models/manifest-client.json` | [V] / [L] |
| Static files in `public/` (copied to site root) | `backdrop-logo.png`, `backdrop-logo-inverse.png`, `fonts/Figtree-{Regular,Medium,Black}.ttf`, `textures/environment.exr`, `textures/floor_{basecolor,normal,roughness}.png`, `presets/linear-3m.json` | [V] |
| Favicon | `index.html` asks for `<base>favicon.svg` but **`public/favicon.svg` does not exist** in the repo. Live requests `/favicon.svg`. | [V] / [L] |
| Output | `dist/index.html` + hashed `dist/assets/index-*.js|css` (default `assets` dir) | [V] |
| External runtime deps | jsDelivr (`@tabler/icons-webfont@2.44.0`), YouTube embed (`DEPLOY.youtubeId`), Cloudflare Web Analytics beacon (added on the live site, not in this repo) | [V] / [L] |
| Build flags | `VITE_SHOW_PANOLED=1` shows PanoLED; unset in prod (hidden via `hideLed` in `src/manifest.js`) | [V] |
| Our GitHub workflows | `deploy.yml` (push main, publishes to gh-pages root), `deploy-dev.yml` (push dev, gh-pages `/dev/`). Not used by the server [I]. | [V] |

Live `deploy.config.js` therefore differs from the repo at least in `base` (`/`) and `manifestUrl` [I]: the server team must edit or overwrite that file on their side.
If the repo's `deploy.config.js` changes shape (renamed keys), their override can silently break.

## 2. Library repo (`arturo-backdrop/Backdrop-3D-Library`, public)

| Item | Value | |
|---|---|---|
| Client manifest | `models/manifest-client.json`: object with three tables `models`, `accessories`, `presets`; sizes in **inches** | [V] |
| Model GLBs | `models/backdrops/Moduluxe/*.glb`, accessories `models/accesories/acc_*.glb` (sic, one "c"), props `models/props/` | [V] |
| Presets | `models/presets/<Name>.json` (26 files, `items[]` with `modelId`, `x`, `z`, `rotY`, `socketStates`, `gfx`...) | [V] |
| Thumbnails | `thumbnails/Moduluxe/*.png`, `thumbnails/Presets/*_Thumbnail.png`, `thumbnails/Props/` | [V] |
| URL form in manifest | every `model_url`/`image_url` is an absolute `https://raw.githubusercontent.com/arturo-backdrop/Backdrop-3D-Library/main/<path>`, percent-encoded, sometimes `?v=N` cache-buster | [V] |
| Not used by Moduluxe | `models/manifest.json` (old Booth Planner format), `manifest_builder.html` | [V] |

## 3. How the live site differs (the server's own copy)

From the live resource list [L]: manifest at `/3d-models/manifest-client.json`; models at `/3d-models/models/backdrops/Moduluxe/<File>.glb`;
presets at `/3d-models/models/presets/<Name>.json`; thumbnails at `/3d-models/thumbnails/{Moduluxe,Presets}/<File>.png`.
So the server mirrors the library tree under `/3d-models/`, with the manifest placed at the root of that folder (in the library it lives in `models/`), and the manifest URLs are rewritten from the GitHub raw prefix to `https://designer.backdrop.com/3d-models/` [I]. The live copy is old (does not match the repos today) [per Arturo].

Consequences: (a) paths *under* `models/` and `thumbnails/` are the contract, so renames in the library break their rewrite; (b) any new manifest field/URL form (e.g. a non-raw URL) may not survive their rewrite; (c) preset built-in graphics use `lib:` paths relative to the app base [V in `src/three/graphics/store.js`] and would need to be copied too.

## 4. What the CI check enforces (`.github/workflows/contract-check.yml`, PRs into `main` only)

`scripts/check-contract.mjs` after a build with `VITE_BASE=/`: required app files exist; `deploy.config.js` imports and has `base`/`manifestUrl`; `build` script unchanged; library manifest parses (3 tables, unique ids, positive sizes); every referenced GLB / thumbnail / preset exists in the library `main`; preset `modelId`s exist; `dist/index.html` refs all start with `/` and exist, hashed bundle present. Known gaps show as warnings (missing `favicon.svg`). It changes nothing and deploys nothing.

## 5. Confirmed by the server team (reply relayed by Arturo, 2026-12-09)

- They pull the designer `main` repo and the 3D models repo **side by side**, run a **script that copies the models into the designer repo** (so they become public static files of the site), and push the whole thing.
- Deploy is **Cloudflare Pages via its GitHub integration**: it runs the build command itself. So the build (`npm ci` + `npm run build`, `dist/`) is the contract, and the host-specific settings (`base`, `manifestUrl`) are set on their side.
- In their words: "you can really update whatever you want and we can change our side if needed"; in general they take all files from the 3D library and put them into the designer.

Also confirmed by Arturo earlier: the server team are contributors on both repos; they pull only when Arturo says and test before going live; `deploy.config.js` is the split point (tracked in git, keep its shape).

## 6. Consequences and open points

1. **Which folders does the copy script take?** `models/` only, or the whole library root? The large `.blend`/`.psd` work files (`Models1.blend*`, `thumbnails/Moduluxe/Thumbnails.psd`) were removed from the library's `main` on 2026-12-09 (commit 19b906f, revertable with `git revert`), so nothing over 25 MiB should remain in the working tree. Git history still contains them. Unknown whether they still filter folders. `check-contract.mjs` now warns about any file over 25 MiB under `models/` and `thumbnails/` (informative only).
2. **Everything copied is public.** Whatever lands in the copied folders is downloadable at `designer.backdrop.com/3d-models/...` even if the manifest hides it (e.g. PanoLED hidden via `hideLed`). Until PanoLED (or any internal model) is public, its GLB must not sit in a folder the script copies, or must be excluded by the script.
3. **Delivery zip is probably unnecessary.** They already copy files from the repo checkout, so a versioned zip adds a step for them. Better: keep paths stable and tell them when something changes. Only revisit if the 25 MiB / private-files filtering turns out painful.
4. The manifest URL rewrite (raw GitHub prefix to `/3d-models/`) is still inferred: it is not clear whether they edit `deploy.config.js` only or also rewrite the manifest. The checks in section 4 assume absolute raw URLs.

### Questions still worth asking them
- Does the copy script take only `models/` (+ `thumbnails/`) or the whole library root? Any exclude list?
- How does `manifestUrl` end up as `/3d-models/manifest-client.json` (they edit `deploy.config.js`, rewrite the manifest, or place a copy)?
- Which branch of each repo do they pull (always `main`)? Do they commit the copied models back into the designer repo (that would make `main` huge)?
- Is it OK for us to add a new top-level folder in the library for internal/private models that their script ignores?
