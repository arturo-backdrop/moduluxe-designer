// Headless check of the graphics geometry in the real app: loads presets, lists every face and who can join whom,
// and compares with tests/gfx/expected/snapshot.json.
//   node tests/gfx/snapshot.cjs [--update] [preset ...]      (run `npm run build` first)
// Needs: playwright (PLAYWRIGHT env = path of the package, or installed), Chrome (CHROME env), and a local copy of the
// model library (LIB env) so the GLBs load without the network. It starts `vite preview` itself on PORT (default 4179).
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const LIB = process.env.LIB || '/home/claude/backdrop-3d-library/models/backdrops/Moduluxe/';
const PORT = process.env.PORT || 4179;
const EXPECTED = require('path').join(__dirname, 'expected/snapshot.json');
const PRESETS = ['The Core', 'The Vortex', 'The Ultra', 'The Apex', 'The Peak', 'Pulse', 'The Astra', 'The Spotlight',
  'The Bloom', 'The Vault', 'The Alcove', 'The Phoenix', 'The Onyx', 'The Nook', 'The Astra Flex', 'Flow', 'The Supreme', 'The Span'];   // The Astra Flex and before it cover shelves, console and TV models; Bloom, Phoenix and Flow cover counters, corners and connectors; Supreme and Span cover canopies

async function openPreset(browser, name) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
  await page.route(/\.glb(\?.*)?$/, (r) => {
    const name = decodeURIComponent(r.request().url().split('?')[0].split('/').pop());
    const f = [LIB + name, LIB + '../FireFlies/' + name].find((q) => fs.existsSync(q));     // the Arch Lightbox lives in the FireFlies folder
    if (f) r.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) });
    else r.continue();
  });
  await page.goto(`http://localhost:${PORT}/?q=0&test=1`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.click('text=Start With a Preset'); await page.waitForTimeout(600);
  await page.click('text=' + name); await page.waitForTimeout(300);
  await page.click('text=Use this preset');
  await page.waitForFunction(() => window.__moduluxe && window.__moduluxe.eng() && window.__moduluxe.eng().gfx.graph().geo.size > 0, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  return page;
}

// everything a face looks like to the editor, with ids that do not change between runs
async function snapshotOf(page) {
  return page.evaluate(() => {
    const { eng, gfx } = window.__moduluxe, g = eng().gfx.graph();
    const f3 = (v) => v.toArray().map((x) => +x.toFixed(3)).join(',');
    const norm = (k) => k.replace(/_\d{10,}/g, '');
    const byName = (a, b) => (norm(a) < norm(b) ? -1 : norm(a) > norm(b) ? 1 : 0);     // uids carry a timestamp that can tick mid-load: order by the normalized name
    const keys = [...g.geo.keys()].sort(byName);
    const faces = keys.map((k) => { const v = g.geo.get(k), it = g.itemByUid.get(k.split('|')[0]); return { k: norm(k), m: it && it.modelId, L: f3(v.L), R: f3(v.R), n: f3(v.n), w: +v.w.toFixed(3), top: +v.top.toFixed(3), bot: +v.bot.toFixed(3), fabric: v.hasFabric, above: gfx.hasFaceAbove(g, k) }; });
    const joins = keys.map((a) => norm(a) + ' -> ' + keys.filter((b) => b !== a && gfx.canAdd(g, { keys: [a] }, b)).map(norm).sort().join(' '));
    return { faces, joins };
  });
}

// the Arch Lightbox is in no preset: add one to an open design and report only its faces
const ARCH = 'Arch Lightbox';
async function openArch(browser) {
  const page = await openPreset(browser, 'The Core');
  await page.evaluate(() => window.__moduluxe.setItems((prev) => [...prev, { uid: 'arch_test_1', kind: 'model', x: 6, z: 0, rotY: 0, color: '#ffd27a', yOffset: 0, parentUid: null, localOffset: null, pivotX: 6, pivotZ: 0, groupIds: [], modelId: '3_5ft_arch_lightbox', socketStates: {}, toggleStates: {}, catalogId: '3_5ft_arch_lightbox' }]));
  await page.waitForFunction(() => [...window.__moduluxe.eng().gfx.graph().geo.keys()].some((k) => k.startsWith('arch_test_1|')), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const all = await snapshotOf(page);
  await page.close();
  return { faces: all.faces.filter((f) => f.k.startsWith('arch_test_1|')), joins: all.joins.filter((j) => j.startsWith('arch_test_1|')) };
}

// the five simple lightboxes (two lit faces each) are in no preset either; two 3.5ft ones side by side check that they join
const LIGHTBOXES = 'Lightboxes';
async function openLightboxes(browser) {
  const page = await openPreset(browser, 'The Core');
  const add = (uid, modelId, x) => ({ uid, kind: 'model', x, z: 0, rotY: 0, color: '#ffd27a', yOffset: 0, parentUid: null, localOffset: null, pivotX: x, pivotZ: 0, groupIds: [], modelId, socketStates: {}, toggleStates: {}, catalogId: modelId });
  const items = [add('lb_a', '3_5ft_lightbox', 6), add('lb_b', '3_5ft_lightbox', 7.0668), add('lb_c', '6_5ft__lightbox', 12), add('lb_d', '10ft_lightbox', 17), add('lb_e', '5ft_angled_lightbox', 22), add('lb_f', '8ft_angled_lightbox', 26)];
  await page.evaluate((its) => window.__moduluxe.setItems((prev) => [...prev, ...its]), items);
  await page.waitForFunction(() => { const k = [...window.__moduluxe.eng().gfx.graph().geo.keys()]; return ['lb_a', 'lb_b', 'lb_c', 'lb_d', 'lb_e', 'lb_f'].every((u) => k.some((x) => x.startsWith(u + '|'))); }, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const all = await snapshotOf(page);
  await page.close();
  return { faces: all.faces.filter((f) => f.k.startsWith('lb_')), joins: all.joins.filter((j) => j.startsWith('lb_')) };
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch (e) { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('vite preview did not start');
}

(async () => {
  const update = process.argv.includes('--update'), asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const names = asked.length ? asked : [...PRESETS, ARCH, LIGHTBOXES];
  const server = spawn('npx', ['vite', 'preview', '--port', PORT, '--strictPort'], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const actual = {};
    for (const n of names) {
      if (n === ARCH) actual[n] = await openArch(browser);
      else if (n === LIGHTBOXES) actual[n] = await openLightboxes(browser);
      else { const page = await openPreset(browser, n); actual[n] = await snapshotOf(page); await page.close(); }
      console.log(`${n}: ${actual[n].faces.length} faces`);
    }
    const expected = fs.existsSync(EXPECTED) ? JSON.parse(fs.readFileSync(EXPECTED, 'utf8')) : {};
    if (update) { fs.mkdirSync(require('path').dirname(EXPECTED), { recursive: true }); fs.writeFileSync(EXPECTED, JSON.stringify({ ...expected, ...actual }, null, 1) + '\n'); console.log('expected file updated'); return; }
    const bad = names.filter((n) => JSON.stringify(actual[n]) !== JSON.stringify(expected[n]));
    if (bad.length) { fs.writeFileSync('/tmp/snapshot.actual.json', JSON.stringify(actual, null, 1)); console.error('snapshot: DIFFERENT for ' + bad.join(', ') + ' (actual in /tmp/snapshot.actual.json)'); process.exitCode = 1; }
    else console.log('snapshot: OK');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
