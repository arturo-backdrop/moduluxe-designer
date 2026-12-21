// Unit test of brand surface roles (pure logic, no browser). Run: node tests/gfx/roles.test.mjs
import assert from 'node:assert/strict';
import { baseRole, stackPosition, classify } from '../../src/brand/roles.js';
import { readFileSync } from 'node:fs';

// every model of a manifest (path in MANIFEST env, optional) must get a role other than 'other'
const expect = {
  full_panel: 'wall', half_panel: 'wall', quarter_panel: 'wall', full_panel_half_height: 'wall', corner_pole: 'pole', corner_pole_half_height: 'pole',
  full_panel_canopy: 'canopy', half_panel_canopy: 'canopy', door_full_panel: 'door', door_half_panel: 'door', header_square: 'header', header_full_panels: 'header',
  counter_small: 'counter', corner_connector: 'counter', counter_connector: 'counter', console_module_tv: 'console', multimedia_tv: 'tv', storage_half: 'storage',
  shelves_left: 'shelf', full_panel_3_shelves: 'shelf', full_panel_1_shelf: 'shelf', woodline_panel: 'woodline', woodline_archway: 'woodline', woodline_top: 'canopy',
  '3_5ft_lightbox': 'lightbox', '3_5ft_arch_lightbox': 'lightbox', single_led_panel: 'led',
};
for (const [id, role] of Object.entries(expect)) assert.equal(baseRole(id, 'front'), role, id);
assert.equal(baseRole('full_panel', 'left'), 'side');
assert.equal(baseRole('storage_half', 'left2'), 'side');
assert.equal(baseRole('corner_pole', 'left'), 'pole');
assert.equal(baseRole('full_panel_canopy', 'down'), 'canopy');
assert.equal(baseRole('unknown_thing', 'front'), 'other');

if (process.env.MANIFEST) {
  const m = JSON.parse(readFileSync(process.env.MANIFEST, 'utf8')), miss = m.models.filter((x) => baseRole(x.id, 'front') === 'other' && x.category !== 'Props').map((x) => x.id);
  assert.deepEqual(miss, [], `models without a role: ${miss}`);
}

// stacking
const V = (x, z) => ({ x, z });
const geo = (x0, x1, bot, top, z = 0) => ({ L: V(x0, z), R: V(x1, z), r: V(1, 0), n: V(0, 1), bot, top, w: x1 - x0 });
const A = { uid: 'a', geo: geo(0, 1, 0, 1.18) }, B = { uid: 'b', geo: geo(0, 1, 1.18, 2.36) }, C = { uid: 'c', geo: geo(0, 1, 2.36, 2.8) }, D = { uid: 'd', geo: geo(3, 4, 0, 2.36) };
const all = [A, B, C, D];
assert.equal(stackPosition(A, all), 'base'); assert.equal(stackPosition(B, all), 'middle'); assert.equal(stackPosition(C, all), 'top'); assert.equal(stackPosition(D, all), 'single');
const list = [{ key: 'a|front', uid: 'a', face: 'front' }, { key: 'b|front', uid: 'b', face: 'front' }];
const res = classify(list, { geo: new Map([['a|front', A.geo], ['b|front', B.geo]]), itemByUid: new Map([['a', { modelId: 'full_panel_half_height' }], ['b', { modelId: 'header_full_panel' }]]) });
assert.deepEqual(res.get('b|front'), { role: 'header', stack: 'top', modelId: 'header_full_panel' });
console.log('roles: ok');
