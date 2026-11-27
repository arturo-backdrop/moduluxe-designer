import * as THREE from 'three';

// Soft "contact" shadows under floor-standing items.
// One flat decal per item, kept OUTSIDE itemGroup so it never affects picking, bounding boxes or snapping.
// Cost: one transparent quad per item and one shared 128px texture (no extra render passes).

const FLOOR_Y = 0.004;          // just above the floor (grid is at 0.002)
const MARGIN  = 0.12;           // how far the shadow spreads past the footprint (m)
const OPACITY = 0.42;

let sharedTex = null;
function softRectTexture() {
  if (sharedTex) return sharedTex;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  // shadowBlur gives a soft edge in every browser (ctx.filter is not available in older Safari)
  x.shadowColor = 'rgba(0,0,0,1)';
  x.shadowBlur = 26;
  x.shadowOffsetX = S;                       // draw off-canvas, keep only the shadow
  x.fillStyle = '#000';
  const pad = 34, r = 14;
  const px = pad - S, py = pad, w = S - pad * 2, h = S - pad * 2;
  x.beginPath();
  x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath(); x.fill();
  sharedTex = new THREE.CanvasTexture(c);
  sharedTex.colorSpace = THREE.SRGBColorSpace;
  return sharedTex;
}

export function createContactShadows(scene, itemGroup, { enabled = true, floorW = 0, floorD = 0 } = {}) {
  const decals = [];                         // { container, mesh }
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({ map: softRectTexture(), transparent: true, opacity: OPACITY, depthWrite: false, toneMapped: false });
  // keep the shadows on the floor: clip them at the floor edges (floor is centered at the origin)
  if (floorW > 0 && floorD > 0) {
    const hw = floorW / 2, hd = floorD / 2;
    mat.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), hw), new THREE.Plane(new THREE.Vector3(1, 0, 0), hw),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), hd), new THREE.Plane(new THREE.Vector3(0, 0, 1), hd),
    ];
  }
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
  const tmp = new THREE.Box3(), inv = new THREE.Matrix4(), local = new THREE.Matrix4(), rot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

  function remove(i) { scene.remove(decals[i].mesh); decals.splice(i, 1); }

  /** Call once the real model is inside its container (before outlines are attached). */
  function add(container, root) {
    if (!enabled) return;
    root.updateWorldMatrix(true, true);
    container.updateWorldMatrix(true, false);
    inv.copy(container.matrixWorld).invert();
    const box = new THREE.Box3();
    root.traverse((m) => {
      if (!m.isMesh || !m.geometry || !m.visible) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      box.union(tmp);
    });
    if (box.isEmpty() || box.min.y > 0.15) return;            // hanging / floating items get no floor shadow
    const w = box.max.x - box.min.x, d = box.max.z - box.min.z;
    if (w < 0.05 || d < 0.05) return;
    const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};                                   // never intercept clicks
    mesh.renderOrder = 1;
    mesh.userData.isContactShadow = true;
    // the visible part of the texture is ~0.67 of the quad (rect inset 34px + soft edge), so scale up to compensate
    const sx = (w + MARGIN * 2) / 0.67, sz = (d + MARGIN * 2) / 0.67;
    local.makeTranslation(cx, FLOOR_Y, cz).multiply(rot).scale(new THREE.Vector3(sx, sz, 1));
    mesh.userData.local = local.clone();
    scene.add(mesh);
    decals.push({ container, mesh });
  }

  /** Follow the containers (position, rotation, spawn scale) and drop decals whose item is gone. */
  function update() {
    for (let i = decals.length - 1; i >= 0; i--) {
      const { container, mesh } = decals[i];
      if (container.parent !== itemGroup) { remove(i); continue; }
      mesh.visible = container.visible;
      container.updateWorldMatrix(true, false);
      mesh.matrix.multiplyMatrices(container.matrixWorld, mesh.userData.local);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  function dispose() { decals.splice(0).forEach(({ mesh }) => scene.remove(mesh)); geo.dispose(); mat.dispose(); }
  return { add, update, dispose, get count() { return decals.length; } };
}
