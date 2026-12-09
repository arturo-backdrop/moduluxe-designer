// PanoLED screens: any model whose GLB has a mesh named `LED_Screen` gets the LED dot-grid look on that mesh only (frame, legs and the
// rest are untouched). No manifest fields: the mesh name is the whole contract. The screen takes graphics like a panel's fabric does:
// the image shows through the dot grid. Models without such a mesh get nothing.
//
// No UI or React dependencies on purpose: this module only needs three and the LED material helper, so it can move to a shared core.
import * as THREE from 'three';
import { markLed } from './graphics/shader.js';

export const LED_SCREEN_MESH = 'LED_Screen';
const NAME = /^LED_Screen(?:[._ -]?\d+)?$/i;            // LED_Screen, LED_Screen.001, LED_Screen_2…
const LEGACY_MODEL = 'single_led_panel';                 // the generated demo panel keeps working until the pre-made models exist

/** Is this mesh (or a node above it, up to the model's root) called LED_Screen? */
export function isLedScreenMesh(mesh) {
  if (!mesh || !mesh.isMesh) return false;
  for (let o = mesh; o; o = o.parent) {
    if (NAME.test(o.name || '')) return true;
    if (o.userData?.modelId) break;                       // reached the model's container
  }
  return false;
}

/** The LED_Screen meshes of a model (cached on the container). */
export function ledScreenMeshes(container) {
  if (!container.userData.ledScreenMeshes) {
    const list = [];
    container.traverse((m) => { if (isLedScreenMesh(m) && !m.userData.isMeta) list.push(m); });
    container.userData.ledScreenMeshes = list;
  }
  return container.userData.ledScreenMeshes;
}

export const hasLedScreen = (container) => ledScreenMeshes(container).length > 0;
/** Anything that shows the LED look: a model with an LED_Screen mesh, or the legacy generated panel. */
export const isLedModel = (container) => container?.userData?.modelId === LEGACY_MODEL || (!!container && hasLedScreen(container));

/** The materials of a mesh as an array. */
export const materialsOf = (mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(Boolean);

/** Does this mesh's material belong to an LED screen? (the screen's own materials are flagged when first prepared) */
export const isLedMaterial = (mat) => !!mat?.userData?.ledScreen;

/**
 * Give the LED_Screen meshes materials of their own (a GLB often shares one between screen and frame) and flag them.
 * Idempotent: safe to call again after a clone or a recolor.
 */
export function prepareLedScreens(container) {
  container.userData.ledScreenMeshes = null;               // a clone copies userData: look again
  for (const m of ledScreenMeshes(container)) {
    const own = (mat) => { if (!mat || mat.userData?.ledScreen) return mat; const c = mat.clone(); c.userData = { ...c.userData, ledScreen: true }; return c; };
    m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
  }
}

/** Turn a screen's patched material into the LED look (grid of dots lit by the image). */
export function applyLedLook(mat) { markLed(mat); }

/** The screen's bounds in the container's own space: where the bloom goes and how big it is. */
export function ledScreenBox(container) {
  container.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(container.matrixWorld).invert(), box = new THREE.Box3();
  for (const m of ledScreenMeshes(container)) {
    if (!m.geometry) continue;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  }
  return box;
}

/**
 * The generated demo panel's frame is almost coplanar with its screen: push it back (on a clone: the aluminum material is shared).
 * Pre-made models are built right and do not need it.
 */
export function pushLegacyFrameBack(container) {
  if (container.userData.modelId !== LEGACY_MODEL || container.userData.ledFramePushed) return;
  container.userData.ledFramePushed = true;
  container.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.name === 'Aluminum test') { o.material = o.material.clone(); Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }); } });
}
