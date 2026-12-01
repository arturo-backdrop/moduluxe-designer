// Snap tests with the REAL snap points of the library GLBs (tests/snap/fixture.json, from gen_fixture.py).
// For each join: place the dragged piece near the target (offset by a few cm), snap it like Viewport.jsx does
// (closest pair of snap points, translation only) and check the shells touch flush, with the same depth.
import fs from 'node:fs'; import assert from 'node:assert';
import { snapWorld } from '../../src/three/snap.js';
const FX = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url)));
const piece = (id, x, z, rotY) => ({ id, position: { x, z }, rotation: { y: rotY } });
const snaps = (p) => FX[p.id].snaps.map((s) => ({ name: s.name, ...snapWorld(p, s) }));
function box(p) {  // world x/z box of the shell (exact for multiples of 90 degrees)
  const { min, max } = FX[p.id].shell, pts = [[min[0], min[2]], [min[0], max[2]], [max[0], min[2]], [max[0], max[2]]].map(([x, z]) => snapWorld(p, { x, z }));
  return { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), z0: Math.min(...pts.map((q) => q.z)), z1: Math.max(...pts.map((q) => q.z)) };
}
function snapTo(drag, stat) {  // same rule as the app: closest snap pair within 0.12 m
  let best = null;
  for (const a of snaps(drag)) for (const b of snaps(stat)) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (!best || d < best.d) best = { d, dx: b.x - a.x, dz: b.z - a.z, a: a.name, b: b.name }; }
  assert.ok(best.d < 0.12, `no snap within radius (${best.d.toFixed(3)} m)`);
  drag.position.x += best.dx; drag.position.z += best.dz; return best;
}
// Outer skins (the white fabric you see) must lie on the same plane where two pieces meet: no step between them.
function planes(p) {
  const out = {}, c = Math.cos(p.rotation.y), s = Math.sin(p.rotation.y);
  for (const [k, v] of Object.entries(FX[p.id].skins)) {
    const nl = k[0] === 'x' ? [k[1] === '+' ? 1 : -1, 0] : [0, k[1] === '+' ? 1 : -1];          // local normal (x, z)
    const nx = nl[0] * c + nl[1] * s, nz = -nl[0] * s + nl[1] * c;                               // world normal
    out[(Math.abs(nx) > 0.5 ? 'x' : 'z') + ((nx + nz) > 0 ? '+' : '-')] = (nx * p.position.x + nz * p.position.z) + v;
  }
  return out;
}
function assertNoStep(a, b, label) {
  const A = planes(a), B = planes(b);
  for (const k of Object.keys(A)) if (k in B && Math.abs(A[k] - B[k]) < 0.05) assert.ok(Math.abs(A[k] - B[k]) < MM, `${label}: step of ${((A[k] - B[k]) * 1000).toFixed(1)} mm on the ${k} skin`);
}
const MM = Number(process.env.MM || 0.0006);
function assertFlush(a, b, label) {
  const A = box(a), B = box(b), ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), oz = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0);
  const alongX = Math.abs(ox) < Math.abs(oz);                       // the join runs along the axis where the boxes only touch
  const touch = alongX ? ox : oz, side = alongX ? oz : ox;
  const sideA = alongX ? [A.z0, A.z1, B.z0, B.z1] : [A.x0, A.x1, B.x0, B.x1];
  if (process.env.VERBOSE) console.log("   ", label, "join gap(+)/overlap(-):", (touch * 1000).toFixed(2), "mm, side delta", (Math.max(Math.abs(sideA[0]-sideA[2]), Math.abs(sideA[1]-sideA[3])) * 1000).toFixed(2), "mm");
  assert.ok(Math.abs(touch) < MM, `${label}: gap/overlap ${(touch * 1000).toFixed(2)} mm`);
  assert.ok(Math.abs(sideA[0] - sideA[2]) < 0.003 && Math.abs(sideA[1] - sideA[3]) < 0.003, `${label}: not same depth (${sideA.map((v) => v.toFixed(4))})`);
  assert.ok(side > 0.4, `${label}: boxes do not face each other`);
  assertNoStep(a, b, label);
}
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok', name); };
// Put `dragId` (turned by rotY) with its snap `mate` roughly on `stat`'s snap `target`, a few cm off, then snap it for real.
function join(stat, target, dragId, rotY, mate, label) {
  const t = snaps(stat).find((q) => q.name === target), d = piece(dragId, 0, 0, rotY), m = snaps(d).find((q) => q.name === mate);
  d.position.x = t.x - m.x + 0.05; d.position.z = t.z - m.z - 0.04;      // 5 cm / 4 cm off the exact spot
  const r = snapTo(d, stat); assert.equal(r.a, mate); assertFlush(stat, d, label); return d;
}
const H = Math.PI / 2;
// Every combination: each counter (small/medium) on each arm of the corner (LM = side, RM = back), with either of its ends
// at the join (that is what puts its door facing inside or outside the corner), with the corner turned 0/90/180/270.
const OUT = { snap_LM: [-1, 0], snap_RM: [0, -1] };                    // direction of each corner arm when the corner is not turned
for (const m of ['counter_small', 'counter_medium']) for (const arm of ['snap_LM', 'snap_RM']) for (const mate of ['snap_LM', 'snap_RM']) for (const k of [0, 1, 2, 3]) {
  const rc = k * H, c = Math.cos(rc), sn = Math.sin(rc), [ox0, oz0] = OUT[arm], ox = ox0 * c + oz0 * sn, oz = -ox0 * sn + oz0 * c;   // arm direction in the world
  const rot = mate === 'snap_LM' ? Math.atan2(-oz, ox) : Math.atan2(oz, -ox);                                                  // counter extends away from the corner
  ok(`${m}: corner arm ${arm.slice(5)} (corner turned ${k * 90}), counter end ${mate.slice(5)} at the join`, () => join(piece('corner_connector', 1, 2, rc), arm, m, rot, mate, `corner/${m}`));
}
ok('medium + medium in line', () => join(piece('counter_medium', 0, 0, 0), 'snap_RM', 'counter_medium', 0, 'snap_LM', 'medium/medium'));
ok('small + medium in line, turned 90', () => join(piece('counter_small', 0, 0, H), 'snap_RM', 'counter_medium', H, 'snap_LM', 'small/medium'));
console.log(`snap tests: ${n} OK`);
