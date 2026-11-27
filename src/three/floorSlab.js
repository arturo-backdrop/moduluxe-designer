import * as THREE from 'three';

/**
 * Floor platform with a rounded (bevelled) top edge, like a real exhibit riser.
 * Groups: 0 = flat top (textured floor material), 1 = rounded edge + sides (trim material).
 * UVs on the top are 0..1 over the full footprint so the floor texture looks the
 * same as on the old BoxGeometry.
 */
export function createFloorSlab(w, d, h, bevel, segments = 4) {
  const hw = w / 2, hd = d / 2;
  const b = Math.min(bevel, w / 4, d / 4, h);
  const pos = [], nor = [], uv = [];
  const groups = [];
  let count = 0;

  const uvOf = (x, z) => [(x + hw) / w, (z + hd) / d];
  const push = (p, n, g) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); const u = uvOf(p[0], p[2]); uv.push(u[0], u[1]); count++; };
  // Quad a,b,c,d with per-vertex normals; winding is fixed to match the normals.
  const quad = (v, n) => {
    const e1 = new THREE.Vector3(v[1][0]-v[0][0], v[1][1]-v[0][1], v[1][2]-v[0][2]);
    const e2 = new THREE.Vector3(v[2][0]-v[0][0], v[2][1]-v[0][1], v[2][2]-v[0][2]);
    const face = e1.cross(e2);
    const avg = new THREE.Vector3(n[0][0]+n[2][0], n[0][1]+n[2][1], n[0][2]+n[2][2]);
    let idx = [0, 1, 2, 0, 2, 3];
    if (face.dot(avg) < 0) idx = [0, 2, 1, 0, 3, 2];
    idx.forEach(i => push(v[i], n[i], 0));
  };
  const startGroup = (mat) => { const s = count; return () => groups.push({ start: s, count: count - s, mat }); };

  // ── Group 0: flat top ─────────────────────────────────────
  let end = startGroup(0);
  const up = [0, 1, 0];
  quad([[-hw+b,0, hd-b],[hw-b,0, hd-b],[hw-b,0,-hd+b],[-hw+b,0,-hd+b]], [up, up, up, up]);
  end();

  // ── Group 1: rounded edge + vertical sides ────────────────
  end = startGroup(1);
  // Profile of the rounded edge (quarter circle), from the top edge outward.
  const prof = [];
  for (let t = 0; t <= segments; t++) {
    const a = (t / segments) * Math.PI / 2;
    prof.push({ off: b * Math.sin(a), y: -b + b * Math.cos(a), nx: Math.sin(a), ny: Math.cos(a) });
  }
  // Four sides: [outward dir in xz, edge start, edge end] (corner mitred via inset offsets)
  const sides = [
    { n: [ 1, 0], a: [ 1, -1], c: [ 1,  1] },
    { n: [-1, 0], a: [-1,  1], c: [-1, -1] },
    { n: [ 0, 1], a: [ 1,  1], c: [-1,  1] },
    { n: [ 0,-1], a: [-1, -1], c: [ 1, -1] },
  ];
  sides.forEach(({ n, a, c }) => {
    const pt = (corner, p) => {
      // corner (±1,±1) at inset position, pushed outward along this side's normal by p.off
      const x = corner[0] * (hw - b) + n[0] * p.off;
      const z = corner[1] * (hd - b) + n[1] * p.off;
      return [x, p.y, z];
    };
    for (let i = 0; i < prof.length - 1; i++) {
      const p0 = prof[i], p1 = prof[i + 1];
      const N = p => [n[0] * p.nx, p.ny, n[1] * p.nx];
      quad([pt(a, p0), pt(c, p0), pt(c, p1), pt(a, p1)], [N(p0), N(p0), N(p1), N(p1)]);
    }
    // vertical wall
    const x1 = a[0] * (hw - b) + n[0] * b, z1 = a[1] * (hd - b) + n[1] * b;
    const x2 = c[0] * (hw - b) + n[0] * b, z2 = c[1] * (hd - b) + n[1] * b;
    const N = [n[0], 0, n[1]];
    quad([[x1, -b, z1], [x2, -b, z2], [x2, -h, z2], [x1, -h, z1]], [N, N, N, N]);
  });
  // Corner caps (quarter-sphere-ish): fan between adjacent side profiles
  [[1,1],[1,-1],[-1,-1],[-1,1]].forEach(([sx, sz]) => {
    const cx = sx * (hw - b), cz = sz * (hd - b);
    const steps = segments;
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < prof.length - 1; j++) {
        const ang = k => { const t = (k / steps) * Math.PI / 2; return [sx * Math.cos(t), sz * Math.sin(t)]; };
        const A0 = ang(i), A1 = ang(i + 1);
        const P = (A, p) => [cx + A[0] * p.off, p.y, cz + A[1] * p.off];
        const N = (A, p) => [A[0] * p.nx, p.ny, A[1] * p.nx];
        const q0 = prof[j], q1 = prof[j + 1];
        quad([P(A0, q0), P(A1, q0), P(A1, q1), P(A0, q1)], [N(A0, q0), N(A1, q0), N(A1, q1), N(A0, q1)]);
      }
    }
    // vertical wall of the corner
    for (let i = 0; i < steps; i++) {
      const ang = k => { const t = (k / steps) * Math.PI / 2; return [sx * Math.cos(t), sz * Math.sin(t)]; };
      const A0 = ang(i), A1 = ang(i + 1);
      const P = (A, y) => [cx + A[0] * b, y, cz + A[1] * b];
      quad([P(A0, -b), P(A1, -b), P(A1, -h), P(A0, -h)], [[A0[0],0,A0[1]],[A1[0],0,A1[1]],[A1[0],0,A1[1]],[A0[0],0,A0[1]]]);
    }
  });
  end();

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  groups.forEach(gr => g.addGroup(gr.start, gr.count, gr.mat));
  return g;
}
