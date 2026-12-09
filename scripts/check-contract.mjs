// Checks the "server contract" (docs/server-contract.md): the files, paths and manifest
// references that Backdrop's server process depends on. Read-only; changes nothing.
//
// Usage: node scripts/check-contract.mjs [--library <path to Backdrop-3D-Library checkout>] [--dist <dir>] [--base /]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const LIB = arg('library', null);
const DIST = arg('dist', 'dist');
const BASE = arg('base', '/');
const RAW = 'https://raw.githubusercontent.com/arturo-backdrop/Backdrop-3D-Library/main/';

const errors = [], warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);
const exists = (p) => fs.existsSync(p);
const readJson = (p, what) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { err(`${what}: cannot parse ${p} (${e.message})`); return null; } };

// ── 1. App repo: files the server build needs ─────────────────
for (const f of ['package.json', 'package-lock.json', 'index.html', 'vite.config.js', 'deploy.config.js', 'src/main.jsx',
  'public/backdrop-logo.png', 'public/backdrop-logo-inverse.png', 'public/textures/environment.exr',
  'public/textures/floor_basecolor.png', 'public/textures/floor_normal.png', 'public/textures/floor_roughness.png',
  'public/fonts/Figtree-Regular.ttf', 'public/fonts/Figtree-Medium.ttf', 'public/fonts/Figtree-Black.ttf']) {
  if (!exists(f)) err(`missing required app file: ${f}`);
}
if (!exists('public/favicon.svg')) warn('public/favicon.svg is missing (index.html and the live site request it; likely 404 unless the server adds it)');
const pkg = readJson('package.json', 'package.json');
if (pkg && pkg.scripts?.build !== 'vite build') err(`package.json scripts.build changed (expected "vite build", got "${pkg.scripts?.build}")`);

let DEPLOY = null;
try { DEPLOY = (await import(pathToFileURL(path.resolve('deploy.config.js')).href)).DEPLOY; } catch (e) { err(`deploy.config.js cannot be imported: ${e.message}`); }
if (DEPLOY) {
  for (const k of ['base', 'manifestUrl']) if (!DEPLOY[k]) err(`deploy.config.js: DEPLOY.${k} is missing`);
  if (DEPLOY.base && !(DEPLOY.base.startsWith('/') && DEPLOY.base.endsWith('/'))) err(`deploy.config.js: base must start and end with "/" (got ${DEPLOY.base})`);
  if (DEPLOY.assetsDir) warn(`deploy.config.js: assetsDir is set (${DEPLOY.assetsDir}); the live site uses "assets"`);
}

// ── 2. Library: manifest and everything it references ─────────
if (!LIB) warn('no --library given: manifest checks skipped');
else if (!exists(LIB)) err(`library path not found: ${LIB}`);
else {
  // Backdrop's copy script puts library files under the public site (Cloudflare Pages: 25 MiB per file max).
  // Warn about anything that big in the folders the live site is known to mirror.
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const root of ['models', 'thumbnails'])
    if (exists(path.join(LIB, root)))
      for (const f of walk(path.join(LIB, root)))
        if (fs.statSync(f).size > 25 * 1024 * 1024) warn(`library: ${path.relative(LIB, f)} is over 25 MiB (Cloudflare Pages per-file limit; breaks the deploy if the copy script takes it)`);
  const mp = path.join(LIB, 'models/manifest-client.json');
  const m = exists(mp) ? readJson(mp, 'manifest-client.json') : (err(`missing ${mp}`), null);
  if (m) {
    for (const t of ['models', 'accessories', 'presets']) if (!Array.isArray(m[t])) err(`manifest-client.json: "${t}" must be an array`);
    const local = (u, ctx) => {
      if (!u) return null;
      if (!u.startsWith(RAW)) { warn(`${ctx}: URL is not under the library raw prefix: ${u}`); return null; }
      const rel = decodeURIComponent(u.slice(RAW.length).split('?')[0]);
      const p = path.join(LIB, rel);
      if (!exists(p)) err(`${ctx}: referenced file does not exist in the library: ${rel}`);
      return p;
    };
    const ids = new Set();
    for (const x of m.models || []) {
      if (!x.id || !x.name) err(`model without id/name: ${JSON.stringify(x).slice(0, 80)}`);
      if (ids.has(x.id)) err(`duplicate model id: ${x.id}`); ids.add(x.id);
      if (!x.model_url) err(`model ${x.id}: model_url is empty`); else local(x.model_url, `model ${x.id}`);
      local(x.image_url, `model ${x.id} thumbnail`);
      for (const k of ['width', 'depth', 'height']) if (!(parseFloat(x[k]) > 0)) err(`model ${x.id}: ${k} must be a positive number (inches)`);
    }
    const accNames = new Set((m.accessories || []).map(a => a.name?.trim().toLowerCase()));
    for (const a of m.accessories || []) { local(a.model_url, `accessory ${a.name}`); local(a.image_url, `accessory ${a.name} thumbnail`); }
    for (const x of m.models || []) {
      for (const n of String(x.accessories || '').split(',').map(s => s.trim()).filter(Boolean))
        if (!accNames.has(n.toLowerCase())) err(`model ${x.id}: unknown accessory "${n}"`);
    }
    const pids = new Set();
    for (const p of m.presets || []) {
      if (pids.has(p.id)) err(`duplicate preset id: ${p.id}`); pids.add(p.id);
      const f = local(p.model_url, `preset ${p.id}`);
      local(p.image_url, `preset ${p.id} thumbnail`);
      if (f && exists(f)) {
        const d = readJson(f, `preset ${p.id}`);
        const items = Array.isArray(d) ? d : d?.items;
        if (!Array.isArray(items)) { if (d) err(`preset ${p.id}: file has no "items" array`); continue; }
        for (const it of items) {
          const mid = it.modelId || it.catalogId;
          if (!ids.has(mid)) err(`preset ${p.id}: unknown modelId "${mid}"`);
          for (const g of Object.values(it.gfx || {})) {
            const img = g?.img;
            if (!img || /^https?:\/\//.test(img)) continue;
            const rel = img.replace(/^lib:/, '').replace(/^\/+/, '');
            if (!exists(path.join('public', rel)) && !exists(path.join(LIB, rel)))
              warn(`preset ${p.id}: built-in graphic "${img}" not found in public/ or the library (app loads it from <base>${rel})`);
          }
        }
      }
    }
    console.log(`manifest: ${m.models?.length} models, ${m.accessories?.length} accessories, ${m.presets?.length} presets checked`);
  }
}

// ── 3. Build output (base path) ───────────────────────────────
if (exists(DIST)) {
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(r => r[1]).filter(u => !/^https?:/.test(u));
  if (!refs.length) err('dist/index.html has no local asset references');
  for (const u of refs) {
    if (!u.startsWith(BASE)) err(`dist/index.html: "${u}" does not start with base "${BASE}"`);
    else if (!exists(path.join(DIST, u.slice(BASE.length)))) (u.endsWith('favicon.svg') ? warn : err)(`dist/index.html: "${u}" is not in dist/`);
  }
  if (!refs.some(u => /assets\/index-.*\.js$/.test(u))) err('dist/index.html: no hashed assets/index-*.js bundle found');
  for (const f of ['backdrop-logo.png', 'textures/environment.exr', 'textures/floor_basecolor.png', 'fonts/Figtree-Regular.ttf'])
    if (!exists(path.join(DIST, f))) err(`dist/ is missing ${f} (public/ not copied?)`);
  console.log(`dist: base "${BASE}" OK (${refs.length} local refs)`);
} else err(`dist directory not found: ${DIST} (run the build first)`);

warns.forEach(w => console.log(`::warning::${w}`));
errors.forEach(e => console.log(`::error::${e}`));
console.log(`\ncontract check: ${errors.length} error(s), ${warns.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
