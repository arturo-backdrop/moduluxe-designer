# Server contract (what Backdrop's server process depends on)

`moduluxe-designer` and `Backdrop-3D-Library` are production-critical: Backdrop's server team pulls from both and serves
the result at https://designer.backdrop.com/. This document records what that process relies on, so nobody breaks it by accident.
**Do not move, rename or restructure anything listed here without Arturo's OK and a heads-up to the server team.**

Legend: **[V]** verified in the repos / a build, **[L]** seen in the live site's resource list (not re-fetched), **[I]** inferred (confirm with the server team).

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
| Not used by Moduluxe | `models/manifest.json` (old Booth Planner format), `manifest_builder.html`, `Models1.blend*` | [V] |

## 3. How the live site differs (the server's own copy)

From the live resource list [L]: manifest at `/3d-models/manifest-client.json`; models at `/3d-models/models/backdrops/Moduluxe/<File>.glb`;
presets at `/3d-models/models/presets/<Name>.json`; thumbnails at `/3d-models/thumbnails/{Moduluxe,Presets}/<File>.png`.
So the server mirrors the library tree under `/3d-models/`, with the manifest placed at the root of that folder (in the library it lives in `models/`), and the manifest URLs are rewritten from the GitHub raw prefix to `https://designer.backdrop.com/3d-models/` [I]. The live copy is old (does not match the repos today) [per Arturo].

Consequences: (a) paths *under* `models/` and `thumbnails/` are the contract, so renames in the library break their rewrite; (b) any new manifest field/URL form (e.g. a non-raw URL) may not survive their rewrite; (c) preset built-in graphics use `lib:` paths relative to the app base [V in `src/three/graphics/store.js`] and would need to be copied too.

## 4. What the CI check enforces (`.github/workflows/contract-check.yml`, PRs into `main` only)

`scripts/check-contract.mjs` after a build with `VITE_BASE=/`: required app files exist; `deploy.config.js` imports and has `base`/`manifestUrl`; `build` script unchanged; library manifest parses (3 tables, unique ids, positive sizes); every referenced GLB / thumbnail / preset exists in the library `main`; preset `modelId`s exist; `dist/index.html` refs all start with `/` and exist, hashed bundle present. Known gaps show as warnings (missing `favicon.svg`). It changes nothing and deploys nothing.

## 5. Open questions for the server team

1. Does your pull of the two repos use credentials (deploy key, token), or anonymous HTTPS? Both repos are public today; would anything break if one became private?
2. How do you update: manual, cron, webhook, CI? How often, and from which branch (`main` only)? Who triggers it?
3. Is there a staging URL where we can check a build before it goes to designer.backdrop.com? If not, can we get one?
4. How do you build: `npm ci && npm run build` on your side, or do you copy a `dist/` we produce? Node version?
5. How do you handle `deploy.config.js` (it is tracked): overwritten, patched, or kept locally? Which values do you set (`base`, `manifestUrl`, others)?
6. How are the manifest URLs rewritten from `raw.githubusercontent.com/...` to `/3d-models/...`: a script? Does it assume the `models/` and `thumbnails/` layout and the `.glb`/`.png`/`.json` types?
7. Do you copy the whole library or a subset (what is excluded: `.blend`, `manifest.json`, `props/`)?
8. `favicon.svg` is requested but not in the repo: do you add it yourselves?
9. Cloudflare Web Analytics is on the live page: injected by you at the edge or in the HTML? Can we add GA4/GTM there?
10. Caching: CDN/Cloudflare cache rules for `/3d-models/` (we use `?v=N` on thumbnails), and how do we purge after an update?
11. Can you notify us before changing your process, and tell us a failed deploy happened (any alerting)?
