// Snap points come from the GLB (snap_* empties) in the piece's LOCAL x/z.
// To compare two pieces they must be in world space, so they are turned by the piece's rotation.y
// (three.js: x' = x cos + z sin, z' = -x sin + z cos). Without it a turned piece (a counter against the back of a corner)
// has its snap points in the wrong place.
export function snapWorld(obj, sp) {
  const a = obj.rotation ? obj.rotation.y : 0, c = Math.cos(a), s = Math.sin(a);
  return { x: obj.position.x + sp.x * c + sp.z * s, z: obj.position.z - sp.x * s + sp.z * c };
}
