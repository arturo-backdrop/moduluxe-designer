import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { viewfinderRect } from '../viewfinder.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { matU, LIT_EMISSIVE_INTENSITY } from '../three/graphics/shader.js';
import { isLedModel, isLedMaterial, isLedScreenMesh, ledScreenBox } from '../three/ledScreen.js';
import { ensurePanel, hasFaceAbove, opRowRefit, isGraphicPanel, buildGraph, applyGraph, tickGraphics, graphSignature, faceKey, splitKey, canAdd, opUpdate, onImagesChanged, ensureImages, usedImageIds, setMaxTexture, gfxMemoryMB, baseFace, ARCH } from '../three/graphics/index.js';
import { createFloorSlab } from '../three/floorSlab.js';
import { createContactShadows } from '../three/contactShadows.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { loadModel } from '../three/glbParser.js';
import { snapWorld } from '../three/snap.js';
import {
  buildWallMesh, buildColumnMesh, buildDoorMesh,
  buildWallGhost, buildColumnGhost, buildDoorGhost, buildEndpointHandle,
  snapWallPoint, snapAngle, findClosestWall,
  WALL_SNAP_RADIUS, DOOR_W, DOOR_H,
} from '../three/wallRenderer.js';

// ── Constants ─────────────────────────────────────────────────
const DRAG_THRESHOLD = 5;   // px before drag is armed
const GRID_SNAP      = 0.25; // meters
const ANIM_DURATION  = 280;  // ms for spawn spring
const LIVE_OOB_MAT   = new THREE.MeshStandardMaterial({ color:0xff3333, transparent:true, opacity:0.35, depthWrite:false });

// ── Spring ease (same as Booth Planner) ──────────────────────
function springEase(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 + Math.sin(t * Math.PI * 2) * (1 - t) * 0.12;
}

// ── Settings ──────────────────────────────────────────────────
const S = {
  bg:   { top: 0xf7f7f7, bottom: 0xcccccc },   // near white (top) → gray (bottom)
  // Subtle repeating Backdrop logo on the backdrop: pinned to the screen (does not move with the
  // camera) but mapped on a sphere seen from the inside, so it curves slightly at the edges. Static texture sampled in the background shader: no
  // per-frame cost. It is also in screenshots / AI render captures.
  // Tweak live from the console: __bgPattern({ opacity: .06, count: 43, angle: 0, tint: [.45,.45,.45] })
  bgPattern: { enabled: true, opacity: 0.10, count: 60, angle: 0, tint: [0.45, 0.45, 0.45] },  // count = tiles (2 logo rows each) around the full 360°, whole number
  fog:  { color: 0xe1e1e1, density: 0.018 },    // midpoint of the gradient so the floor edge blends in
  ambient: 0.1, key: 1.5, fill: 0.12, rim: 0.1, top: 0.1, side: 0.12, hemi: 0.12,
  floor: { roughness: 0.25, normalScale: 1.1, tiling: 2, tilingRough: 3.5, bevel: 0.01 },  // bevel in m; 0 = old sharp box
  shadow: { size: 2048, radius: 8, bias: -0.0005, normalBias: 0.02, margin: 2.5 },
};

// ── Outline (view-space normal offset) ───────────────────────
const OUTLINE_COLOR     = 0xb48b31;   // brand gold: a white rim disappears on the light background
const HOVER_DOT_COLOR   = 0xb48b31;
const OUTLINE_THICKNESS = 3.5;      // px on screen, the same at any zoom
const OUTLINE_RES = { value: new THREE.Vector2(window.innerWidth, window.innerHeight) };   // viewport size, shared by every outline
const OUTLINE_XRAY_OPA  = 0.35;
// Hover (what a click would select) and selection are both a veil over the whole model, no contour:
// white for hover, a light gold for selected (light enough that the model's colour still reads)
const HOVER_TINT_COLOR  = 0xffffff;
const HOVER_TINT_OPA    = 0.35;
const SELECT_TINT_COLOR = 0xb48b31;
const SELECT_TINT_OPA   = 0.22;
const SELECT_TINT_OPA_SMALL = 0.5;   // on a model this small on screen (or smaller)…
const SELECT_SMALL_PX = 40;         // …px across
const SELECT_BIG_PX   = 220;        // from this size up the veil is SELECT_TINT_OPA

function makeOutlineMat(depthTest, opacity) {
  return new THREE.ShaderMaterial({
    uniforms: {
      col:   { value: new THREE.Color().setHex(OUTLINE_COLOR, THREE.LinearSRGBColorSpace) },   // raw shader output: keep the hex as is (no sRGB->linear darkening)
      thick: { value: OUTLINE_THICKNESS },
      res:   OUTLINE_RES,
    },
    vertexShader: `
      uniform float thick;
      uniform vec2 res;
      void main() {
        vec3 n = normalize(normalMatrix * normal);
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec2 d = (projectionMatrix * vec4(n, 0.0)).xy;
        if (length(d) > 1e-5) clip.xy += normalize(d) * thick * 2.0 / res * clip.w;   // push the silhouette out by a few pixels
        gl_Position = clip;
      }
    `,
    fragmentShader: `
      uniform vec3 col;
      void main() { gl_FragColor = vec4(col, ${opacity.toFixed(2)}); }
    `,
    side: THREE.BackSide, depthTest, depthWrite: false,
    transparent: opacity < 1,
    stencilWrite: true,          // both layers skip the model's own pixels: the x-ray layer used to veil the whole model in white
    stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
  });
}

function makeStencilMat() {
  return new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc, stencilRef: 1,
    stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
  });
}

// Attach stencil + outline meshes to every mesh in obj
function attachOutlines(obj) {
  const meshes = [];
  obj.traverse(c => {
    if (c.isMesh && !c.userData.isMeta) meshes.push(c);
  });
  meshes.forEach(m => {
    const sm = new THREE.Mesh(m.geometry, makeStencilMat());
    sm.renderOrder = 1; sm.userData.isMeta = true; m.add(sm);

    const solid = new THREE.Mesh(m.geometry, makeOutlineMat(true, 1));
    solid.renderOrder = 2; solid.visible = false; solid.userData.isMeta = true; solid.userData.isOutline = true;
    m.add(solid);

    const xray = new THREE.Mesh(m.geometry, makeOutlineMat(false, OUTLINE_XRAY_OPA));
    xray.renderOrder = 3; xray.visible = false; xray.userData.isMeta = true; xray.userData.isXray = true;
    m.add(xray);

    const veil = (color, opacity, flag) => {
      const t = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthWrite: false,
        depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      }));
      t.renderOrder = 4; t.visible = false; t.userData.isMeta = true; t.userData[flag] = true;
      t.raycast = () => {};
      m.add(t);
    };
    veil(HOVER_TINT_COLOR, HOVER_TINT_OPA, 'isHoverTint');
    veil(SELECT_TINT_COLOR, SELECT_TINT_OPA, 'isSelectTint');
  });
}

// Selected: the gold veil (the contour meshes stay off). Name kept from when selection was an outline.
function setOutlineVisible(container, v) {
  container.traverse(c => {
    if (c.userData.isOutline || c.userData.isXray) c.visible = false;
    if (c.userData.isSelectTint) c.visible = v;
    if (v && c.userData.isHoverTint) c.visible = false;     // selected wins over hover
  });
}
function setHoverTint(container, v) {
  container.traverse(c => { if (c.userData.isHoverTint) c.visible = v; });
}

// ── Paint color system ────────────────────────────────────────
const PAINT_MAT    = 'paint_color';
const EMISSIVE_MAT = 'emissive_color';

// ── Emissive shaders ─────────────────────────────────────
const EMISSIVE_VERT = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const EMISSIVE_FRAG = `uniform vec3 uColor, uColor2; uniform float uFalloff; uniform float uOpacity; varying vec2 vUv;
  void main(){ vec2 d=(vUv-0.5)*2.0; float dist=length(d);
  float a=pow(clamp(1.0-dist,0.0,1.0),uFalloff); gl_FragColor=vec4(mix(uColor,uColor2,smoothstep(0.42,0.58,vUv.y)),a*uOpacity); }`;     // the floor plane lies with its +y towards the container's back: the front half takes the front colour

// The bloom of a lit fabric: a plane just behind its fabric, brightest at the fabric's edge and fading outward (`sd` is the distance to the fabric's outline, in metres).
// Normal blending, not additive: light added over a near-white background would not show.
const HALO_FRAG = `uniform vec3 uColor; uniform float uOpacity, uSpread; uniform vec2 uPlane; uniform vec2 uPoly[8]; uniform int uN; varying vec2 vUv;
  float segD(vec2 p, vec2 a, vec2 b){ vec2 ab=b-a; float t=clamp(dot(p-a,ab)/dot(ab,ab),0.0,1.0); return length(p-a-ab*t); }
  void main(){ vec2 p=(vUv-0.5)*uPlane; float sd=1e5; bool inside=true;
  for(int i=0;i<8;i++){ if(i>=uN) break; int k=(i+1<uN)?i+1:0; vec2 a=uPoly[i], b=uPoly[k];
    if((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)<0.0) inside=false; sd=min(sd,segD(p,a,b)); }
  if(inside) sd=0.0;
  float a=uOpacity*exp(-sd/uSpread); vec2 e=abs(vUv-0.5)*2.0; a*=1.0-smoothstep(0.7,1.0,max(e.x,e.y));
  gl_FragColor=vec4(pow(uColor,vec3(1.0/2.2)),a); }`;

// ── LED panels stack ─────────────────────────────────────
// Only the LED panels snap in height: they slide on the floor like everything else, and near another LED they join it, sideways (LM-RM) at that LED's
// height or stacked (BM-TM) on top of it (or under it). Every other model keeps snapping on the floor only.
const STACKABLE = /led_panel$/;
const isStackable = (o) => STACKABLE.test(o?.userData?.modelId || '');
const snapKind = (n) => (n || '').replace(/^snap_/, '').replace(/\.\d+$/, '').slice(0, 2).toUpperCase();   // LM RM TM BM
/** May this snap point of the dragged object join that snap point of the static one? (LED with LED: LM-RM or BM-TM. LED with another model: sideways, or its bottom on that model's top. Other models: as before.) */
function pairOK(dObj, dName, sObj, sName) {
  const ds = isStackable(dObj), ss = isStackable(sObj);
  if (!ds && !ss) return true;
  const a = snapKind(dName), b = snapKind(sName);
  if (ds && ss) return (a === 'LM' && b === 'RM') || (a === 'RM' && b === 'LM') || (a === 'TM' && b === 'BM') || (a === 'BM' && b === 'TM');
  if (ds && a === 'BM' && b === 'TM') return true;                                   // an LED can sit on top of any panel
  if (ds || ss) return (a === 'LM' && b === 'RM') || (a === 'RM' && b === 'LM');        // sideways, opposite sides only (never RM on RM: it would sink the LED into the panel)
  return true;
}
/**
 * Where the top of a model is, as a snap point an LED can sit on (the model's own snap_TM when it has one; otherwise the middle of the top of its solid meshes).
 * Cached once the model is loaded.
 */
function autoTopSnap(o) {
  if (o.userData.autoTop) return o.userData.autoTop;
  if (o.scale.x < 0.99) return null;                         // still in its spawn animation
  o.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert(), box = new THREE.Box3();
  let any = false;
  o.traverse((m) => {
    if (!m.isMesh || m.userData.isMeta || m.userData.isEmissivePlane || m.userData.isPlaceholder) return;
    for (let q = m; q && q !== o.parent; q = q.parent) if (q.visible === false) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
    any = true;
  });
  if (!any) return null;
  return (o.userData.autoTop = { name: 'snap_TM_auto', x: (box.min.x + box.max.x) / 2, y: box.max.y, z: (box.min.z + box.max.z) / 2 });
}
/**
 * World boxes of a model's solid meshes, one per mesh, cached while it does not move (the "collision boxes" an LED climbs onto). Per mesh and not one box for the
 * whole model: a panel's feet stick out in front of its sheet and must not lift an LED that is merely standing in front of the panel.
 */
function modelBoxes(o) {
  const key = `${o.position.x}|${o.position.y}|${o.position.z}|${o.rotation.y}|${o.scale.x}|${o.children.length}`;
  if (o.userData._boxKey !== key) {
    o.updateWorldMatrix(true, true);
    const list = [];
    o.traverse((m) => {
      if (!m.isMesh || m.userData.isMeta || m.userData.isEmissivePlane || m.userData.isPlaceholder) return;
      for (let q = m; q && q !== o.parent; q = q.parent) if (q.visible === false) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const b = new THREE.Box3().setFromObject(m);
      if (b.isEmpty() || b.max.y <= 0.03) return;   // feet and floor-level slivers are not something to climb onto
      list.push({ m, b, lb: m.geometry.boundingBox, inv: new THREE.Matrix4().copy(m.matrixWorld).invert(), top: b.max.y });
    });
    o.userData._box = list; o.userData._boxKey = key;
  }
  return o.userData._box;
}
/** Is the point (x, z) over this mesh, measured in the mesh's own (turned) frame so a model turned at an angle does not count its empty corners? `slack`: extra reach on thin meshes (sheets). */
const _pt = new THREE.Vector3();
const _ray = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0), _hits = [];
function overMesh(e, x, z, thinSlack = 0.04, slack = 0.02) {
  _pt.set(x, (e.b.min.y + e.b.max.y) / 2, z).applyMatrix4(e.inv);
  const lb = e.lb;
  let thin = false;
  const inside = ['x', 'y', 'z'].every((a) => { const t = lb.max[a] - lb.min[a] < 0.1 ? (thin = true, thinSlack) : slack; return _pt[a] >= lb.min[a] - t && _pt[a] <= lb.max[a] + t; });
  if (!inside || thin) return inside;
  // a thick mesh: its box can be bigger than the mesh (an L-shaped counter's empty corner), so make sure there is really something under the point (or within 2 cm of it)
  for (const [dx, dz] of [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02]]) {
    _ray.set(new THREE.Vector3(x + dx, e.top + 0.05, z + dz), _down); _hits.length = 0;
    e.m.raycast(_ray, _hits);
    if (_hits.some((h) => h.point.y > e.top - 0.05)) return true;
  }
  return false;
}
/** Does something solid of this model have its top at height y under the point (x, z)? */
function supportedAt(o, x, z, y) {
  return modelBoxes(o).some((e) => Math.abs(e.top - y) < 0.04 && overMesh(e, x, z));
}
/** The snap points a dragged object can join on `staticObj`: its own, plus (for a dragged LED) the top of a model that has no snap_TM. */
function snapPointsFor(staticObj, forLed) {
  const base = staticObj.userData.snapPoints || [];
  if (!forLed || isStackable(staticObj) || base.some((q) => snapKind(q.name) === 'TM')) return base;
  const t = autoTopSnap(staticObj);
  return t ? [...base, t] : base;
}
/** The floor glow of an LED only shows under the ones that stand on the floor. */
function syncLedFloorGlow(obj) {
  obj.traverse((o) => { if (o.userData?.glowSide === 'floor') { o.position.y = 0.01 - obj.position.y; o.visible = obj.position.y < 0.01; } });
}

/** Bounding box of an object's solid meshes: the bloom planes (halo, floor glow) are bigger than the model and must not count as its size. */
function solidBox(obj) {
  const b = new THREE.Box3();
  obj.updateWorldMatrix(true, true);
  obj.traverse((o) => { if (o.isMesh && !o.userData.isMeta && !o.userData.isEmissivePlane) b.expandByObject(o); });
  return b;
}

/** Convex hull (counter-clockwise) of 2D points, at most `max` of them; null when it needs more. */
function hull2D(pts, max = 8) {
  const key = new Map(); pts.forEach(p => key.set(Math.round(p.x * 1000) + ',' + Math.round(p.y * 1000), p));
  const P = [...key.values()].sort((a, b) => a.x - b.x || a.y - b.y); if (P.length < 3) return null;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), half = (list) => { const h = []; for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; };
  const H = half(P).concat(half([...P].reverse()));
  return H.length >= 3 && H.length <= max ? H : null;
}

// Emissive config
const EM_INTENSITY = LIT_EMISSIVE_INTENSITY;   // the lit shader (graphics/shader.js) divides it back out to show the fabric's own colour
const EM_BLOOM_OPACITY = 0.28;     // at the fabric's edge
const EM_BLOOM_SPREAD  = 0.08;     // how far it reaches, as a fraction of the fabric's height
const EM_FLOOR_OPACITY = 0.4;
const EM_FLOOR_FALLOFF = 1.5;
const EM_FLOOR_SCALE   = 2.5;
// LED cabinets: same bloom as the lightboxes, sized for a 48 cm cabinet and fed by the image's average colour (black = no image = no bloom)
const LED_BLOOM_OPACITY = 0.3, LED_BLOOM_SPREAD = 0.12, LED_FLOOR_OPACITY = 0.12;
const LED_HALO_FRAG = HALO_FRAG.replace('gl_FragColor=', 'a*=smoothstep(0.02,0.1,max(uColor.r,max(uColor.g,uColor.b))); gl_FragColor=');   // no image (black) = no bloom

function applyPaintColor(root, color) {
  const paintColor = new THREE.Color(color || '#3a6ea5');
  const allMatNames = new Set();
  root.traverse(c => {
    if (!c.isMesh || !c.material) return;
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    mats.forEach(m => { if (m.name) allMatNames.add(m.name); });
  });
  // The fabric is `paint_color`; a lightbox has none and its lit fabric is `emissive_color`. Only that material is painted:
  // the rest (TV, shelf, aluminum) keeps the color it has in the GLB. A model with neither is painted whole, as before.
  const paintName = allMatNames.has(PAINT_MAT) ? PAINT_MAT : allMatNames.has(EMISSIVE_MAT) ? EMISSIVE_MAT : null;
  root.traverse(c => {
    if (!c.isMesh || !c.material || isLedScreenMesh(c)) return;   // an LED screen is never painted
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    mats.forEach(mat => {
      if (paintName && mat.name !== paintName) return;
      const enhanced = new THREE.MeshStandardMaterial({
        name: mat.name, color: paintColor,
        roughness: 0.55, metalness: 0.05, envMapIntensity: 1.2,
        map: mat.map||null, normalMap: mat.normalMap||null,
        roughnessMap: mat.roughnessMap||null, metalnessMap: mat.metalnessMap||null,
        aoMap: mat.aoMap||null,
      });
      if (Array.isArray(c.material)) c.material[c.material.indexOf(mat)] = enhanced;
      else c.material = enhanced;
    });
  });
}

export default function Viewport({ config, floorSize, sceneItems, onSceneItemsChange, onCommit, onRadialMenu, radialMenuWrapperRef, engRef: externalEngRef, mode = 'place', activeTool = 'select', onToolChange, onSelect, captureMode = false, gfxEdit = null, onGfxPick, onGfxBadge }) {
  const canvasRef = useRef(null);
  const liveRef   = useRef(null);
  const engRef    = useRef(null);
  const itemsRef    = useRef(sceneItems);
  const onChangeRef = useRef(onSceneItemsChange);
  const onCommitRef  = useRef(onCommit);
  const onRadialMenuRef = useRef(onRadialMenu);
  const onSelectRef     = useRef(onSelect);
  const catalogRef  = useRef(config._catalogFlat || []);
  const modeRef     = useRef(mode);
  const captureModeRef = useRef(captureMode);
  const activeToolRef = useRef(activeTool);
  const onToolChangeRef = useRef(onToolChange);
  const gfxEditRef = useRef(gfxEdit);
  const gfxCbRef = useRef({ onGfxPick, onGfxBadge });
  const gfxLayerRef = useRef(null);
  useEffect(() => { gfxCbRef.current = { onGfxPick, onGfxBadge }; }, [onGfxPick, onGfxBadge]);
  useEffect(() => { gfxEditRef.current = gfxEdit; engRef.current?.gfx?.refresh(); if (gfxEdit) engRef.current?.clearSelection?.(); if (engRef.current?.controls) engRef.current.controls.enabled = true; }, [gfxEdit]);
  useEffect(() => { captureModeRef.current = captureMode; }, [captureMode]);
  useEffect(() => { onRadialMenuRef.current = onRadialMenu; }, [onRadialMenu]);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
  useEffect(() => {
    modeRef.current = mode;
    const c = canvasRef.current;
    if (c) c.style.cursor = mode === 'draw' ? 'crosshair' : 'default';
    // Always re-enable orbit when mode changes
    if (engRef.current?.controls) engRef.current.controls.enabled = true;
    // Hide wall handles when switching to place mode
    if (engRef.current?.handleGroup) engRef.current.handleGroup.visible = (mode === 'draw');
  }, [mode]);
  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { onToolChangeRef.current = onToolChange; }, [onToolChange]);

  useEffect(() => { itemsRef.current    = sceneItems; }, [sceneItems]);
  useEffect(() => { onChangeRef.current = onSceneItemsChange; }, [onSceneItemsChange]);
  useEffect(() => { onCommitRef.current  = onCommit; },              [onCommit]);
  useEffect(() => { catalogRef.current  = config._catalogFlat || []; }, [config._catalogFlat]);

  // ── Init Three.js once ────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, preserveDrawingBuffer: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    OUTLINE_RES.value.set(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
    renderer.toneMapping       = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace  = THREE.SRGBColorSpace;

    // Background (no bloom, rendered before scene)
    const bgScene = new THREE.Scene();
    const bgCam   = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const bgMat = new THREE.ShaderMaterial({
      uniforms: {
        t:      { value:new THREE.Color(S.bg.top) },
        b:      { value:new THREE.Color(S.bg.bottom) },
        aspect: { value:window.innerWidth / window.innerHeight },
        pat:    { value:null },
        patOp:  { value:0 },
        patScale:{ value:S.bgPattern.count },
        tanHalf:{ value:Math.tan(Math.PI / 8) },
        patRot: { value:0 },
        patTint:{ value:new THREE.Vector3(...S.bgPattern.tint) },
      },
      vertexShader:  'varying vec2 v;void main(){v=uv;gl_Position=vec4(position,1.0);}',
      // Photo-studio backdrop: eased top→bottom falloff, soft backlight glow
      // behind the booth (slightly above center) and a subtle corner vignette.
      fragmentShader:`
        uniform vec3 t, b; uniform float aspect; varying vec2 v;
        uniform sampler2D pat; uniform float patOp, patScale, patRot, tanHalf; uniform vec3 patTint;
        void main(){
          vec3 col = mix(b, t, smoothstep(0.0, 0.85, v.y));
          vec2 p = (v - vec2(0.5, 0.58)) * vec2(aspect, 1.0);
          col += vec3(0.045) * (1.0 - smoothstep(0.0, 0.75, length(p)));
          vec2 q = (v - 0.5) * vec2(aspect, 1.0);
          col *= 1.0 - 0.07 * smoothstep(0.45, 1.15, length(q));
          if (patOp > 0.0) {
            // view ray -> longitude / latitude on the sphere (angular tiles, so logos keep their shape)
            vec3 d = normalize(vec3(q.x * 2.0 * tanHalf, q.y * 2.0 * tanHalf, -1.0));
            float lon = atan(d.x, -d.z) / 6.2831853, lat = asin(clamp(d.y, -1.0, 1.0)) / 6.2831853;
            float c = cos(patRot), s = sin(patRot);
            vec2 g = vec2(lon, lat) * patScale;
            vec2 u = vec2(c * g.x - s * g.y, s * g.x + c * g.y);
            float a = texture2D(pat, u).a;
            col = mix(col, patTint, a * patOp);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthWrite:false, depthTest:false,
    });
    const bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2), bgMat);
    bgMesh.frustumCulled = false;
    bgScene.add(bgMesh);

    // Backdrop logo pattern: one 512x512 tile (2 rows, 2nd row half-offset), built once
    const applyBgPattern = (o = {}) => {
      Object.assign(S.bgPattern, o);
      const P = S.bgPattern, u = bgMat.uniforms;
      u.patOp.value = P.enabled ? P.opacity : 0;
      u.patScale.value = P.count;
      u.patRot.value = P.angle * Math.PI / 180;
      u.patTint.value.set(...P.tint);
      wake();
    };
    {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 512;
        const cx = cv.getContext('2d');
        const lw = 300, lh = lw * img.height / img.width;
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, 256 - lw / 2, 128 - lh / 2, lw, lh);          // row 1, centered
        cx.drawImage(img, -lw / 2, 384 - lh / 2, lw, lh);               // row 2, offset half a tile (wraps)
        cx.drawImage(img, 512 - lw / 2, 384 - lh / 2, lw, lh);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        tex.colorSpace = THREE.NoColorSpace;
        bgMat.uniforms.pat.value = tex;
        const qp = new URLSearchParams(location.search).get('bgp');      // ?bgp=opacity,scale,angle,r,g,b (for previews)
        if (qp) { const [op, sc, an, r, g, b] = qp.split(',').map(Number); applyBgPattern({ opacity: op, count: sc, angle: an, ...(Number.isFinite(r) ? { tint: [r, g, b] } : {}) }); }
        else applyBgPattern();
      };
      img.src = `${import.meta.env.BASE_URL}backdrop-logo.png`;
      window.__bgPattern = applyBgPattern;
    }

    // Main scene
    const scene = new THREE.Scene();
    scene.fog   = new THREE.FogExp2(S.fog.color, S.fog.density);

    // Camera + controls
    const camera = new THREE.PerspectiveCamera(45, window.innerWidth/window.innerHeight, 0.1, 200);
    camera.position.set(8, 6, 10);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI/2 - 0.03;
    controls.minDistance = 1; controls.maxDistance = 60;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, S.ambient));
    const key = new THREE.DirectionalLight(0xffffff, S.key);
    key.position.set(5,12,8); key.castShadow = true;
    key.shadow.mapSize.set(S.shadow.size, S.shadow.size);
    // Shadow frustum fitted to the floor (not a fixed 40x40 m) so the 2048 px map
    // is spent on the booth: much sharper shadows on shelves, panels and fixtures.
    const shR = Math.hypot(floorSize?.w || 6, floorSize?.d || 6) / 2 + S.shadow.margin;
    key.shadow.camera.left = key.shadow.camera.bottom = -shR;
    key.shadow.camera.right = key.shadow.camera.top   =  shR;
    key.shadow.camera.near  = 1;
    key.shadow.camera.far   = key.position.length() + shR + 4;
    key.shadow.bias = S.shadow.bias; key.shadow.normalBias = S.shadow.normalBias; key.shadow.radius = S.shadow.radius;
    scene.add(key);
    [[0xeef4ff,S.fill,[-10,6,2]],[0xffffff,S.rim,[0,8,-12]],[0xfff8f0,S.top,[0,15,0]],[0xfff5e0,S.side,[12,5,0]]].forEach(([c,i,p])=>{
      const l=new THREE.DirectionalLight(c,i); l.position.set(...p); scene.add(l);
    });
    scene.add(new THREE.HemisphereLight(0xfff8f0, 0xd0d0d0, S.hemi));

    // ── Performance: render on demand, shadow refresh on change, adaptive quality ──
    // • The loop only draws at full speed while something is happening (camera, pointer, keys,
    //   animations, prop changes). When idle it draws ~3 times a second as a safety net.
    // • The shadow map is redrawn only when the scene changes (not every frame).
    // • Pixel ratio / shadow resolution step down if the measured fps is low, and back up when it is high.
    //   PDF/screenshot captures always render at the highest quality.
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    let activeUntil = performance.now() + 2500, shadowDirty = true, lastShadow = 0;
    const wake = (ms = 1200) => { const t = performance.now() + ms; if (t > activeUntil) activeUntil = t; };
    let qualityHold = 0;   // the fps meter ignores the seconds after the scene changes (models loading, shadow redraw): they are not a sign of a slow computer
    const dirtyShadows = () => { shadowDirty = true; qualityHold = performance.now() + 3000; wake(); };
    const perfQs = new URLSearchParams(window.location.search);
    const MAX_DPR = Math.min(window.devicePixelRatio || 1, 2);
    const DPR_STEPS = [...new Set([MAX_DPR, 1.5, 1.25, 1, 0.85].filter(v => v <= MAX_DPR + 1e-6))].sort((a, b) => b - a);
    const IS_TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const STEP_AT = (min) => Math.max(0, DPR_STEPS.filter((v) => v >= min - 1e-6).length - 1);   // last tier whose pixel ratio is still >= min
    const FLOOR = IS_TOUCH ? DPR_STEPS.length - 1 : STEP_AT(1.5);       // on a desktop the app does not go below pixel ratio 1.5 for a mild slowdown…
    const FLOOR_SLOW = IS_TOUCH ? DPR_STEPS.length - 1 : STEP_AT(1);    // …and not below 1 unless the computer is really slow (< 25 fps)
    const quality = (() => {
      let idx = IS_TOUCH ? Math.min(1, DPR_STEPS.length - 1) : 0, forced = 0;
      try { localStorage.removeItem('moduluxe_quality'); } catch (e) { /* storage unavailable */ }   // an older build saved the tier: every session now starts at the best one
      const qq = parseInt(perfQs.get('q'), 10); if (qq >= 0 && qq < DPR_STEPS.length) idx = qq;   // ?q=N pins a tier (testing)
      const api = {
        get idx() { return idx; },
        get dpr() { return forced ? DPR_STEPS[0] : DPR_STEPS[idx]; },
        steps: DPR_STEPS.length,
        apply() {
          if (renderer.getPixelRatio() !== api.dpr) renderer.setPixelRatio(api.dpr);
          const sz = (forced || idx < 2) ? S.shadow.size : 1024;
          if (key.shadow.mapSize.x !== sz) { key.shadow.mapSize.set(sz, sz); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } }
          dirtyShadows();
        },
        set(i) { idx = Math.max(0, Math.min(DPR_STEPS.length - 1, i)); api.apply(); },
        forceHigh() { forced++; if (forced === 1) api.apply(); renderer.shadowMap.needsUpdate = true; },
        restore() { forced = Math.max(0, forced - 1); if (!forced) api.apply(); },
      };
      return api;
    })();
    quality.apply();
    controls.addEventListener('change', () => wake());
    controls.addEventListener('start', () => wake());
    const wakeEv = () => wake();
    const wakeDrag = (e) => { if (e.buttons) wake(); };
    const WAKE_EVENTS = ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove'];
    canvas.addEventListener('pointermove', wakeEv, { passive: true });
    window.addEventListener('pointermove', wakeDrag, { passive: true });
    WAKE_EVENTS.forEach(ev => window.addEventListener(ev, wakeEv, { passive: true }));

    // Environment map (EXR) — affects reflections and ambient lighting
    new EXRLoader().load(`${import.meta.env.BASE_URL}textures/environment.exr`, texture => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = texture; // no scene.background — keep gradient
    });

    // Floor
    const tl      = new THREE.TextureLoader();
    const floorW  = floorSize?.w || 6;
    const floorD  = floorSize?.d || 6;
    const floorMat = new THREE.MeshStandardMaterial({ color: 0xd0d0d0, roughness: 0.8 });
    const BASE = import.meta.env.BASE_URL;
    tl.load(`${BASE}textures/floor_basecolor.png`, t=>{
      t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(S.floor.tiling,S.floor.tiling);
      t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=renderer.capabilities.getMaxAnisotropy();
      floorMat.map=t; floorMat.needsUpdate=true;
    });
    tl.load(`${BASE}textures/floor_normal.png`, t=>{
      t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(S.floor.tiling,S.floor.tiling);
      floorMat.normalMap=t; floorMat.normalScale=new THREE.Vector2(S.floor.normalScale,S.floor.normalScale);
      floorMat.needsUpdate=true;
    });
    tl.load(`${BASE}textures/floor_roughness.png`, t=>{
      t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(S.floor.tilingRough,S.floor.tilingRough);
      t.rotation=0.3; t.center.set(0.5,0.5);
      floorMat.roughnessMap=t; floorMat.roughness=0.5; floorMat.needsUpdate=true;
    });
    const FLOOR_H = 0.075;   // platform thickness (was 0.1)
    // Rounded-edge platform (S.floor.bevel = 0 falls back to the old sharp box + outline)
    const BEVEL = S.floor.bevel;
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x444443, roughness: 0.45, metalness: 0.1 });
    const floor = BEVEL > 0
      ? new THREE.Mesh(createFloorSlab(floorW, floorD, FLOOR_H, BEVEL), [floorMat, edgeMat])
      : new THREE.Mesh(new THREE.BoxGeometry(floorW, FLOOR_H, floorD), floorMat);
    if (BEVEL > 0) floor.position.y = 0; else floor.position.y = -FLOOR_H / 2;
    floor.receiveShadow = true; floor.castShadow = false; scene.add(floor);

    if (BEVEL <= 0) {
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(floorW,FLOOR_H,floorD)),
        new THREE.LineBasicMaterial({ color:0xaaaaaa, opacity:0.5, transparent:true })
      );
      border.position.y = -FLOOR_H / 2;
      scene.add(border);
    }

    // Grid
    const grid = new THREE.GridHelper(Math.max(floorW,floorD)*3, 40, 0xbbbbbb, 0xbbbbbb);
    grid.material.opacity=0.1; grid.material.transparent=true; grid.position.y=0.002;
    scene.add(grid);

    // Hover dot
    const dotMat = new THREE.MeshBasicMaterial({ color: HOVER_DOT_COLOR, depthTest: false });
    const dot    = new THREE.Mesh(new THREE.SphereGeometry(0.08,16,16), dotMat);
    dot.renderOrder=10; dot.visible=false; scene.add(dot);
    let dotBaseY = 0;

    function updateDot(container) {
      container.updateWorldMatrix(true,true);
      const box = solidBox(container);
      const c   = new THREE.Vector3(); box.getCenter(c);
      dotBaseY  = box.max.y + 0.22;
      dot.position.set(c.x, dotBaseY, c.z);
      dot.visible = true;
    }

    // Item group
    const itemGroup = new THREE.Group();
    renderer.localClippingEnabled = true;     // lets the contact shadows be cut at the floor edge
    const contactShadows = createContactShadows(scene, itemGroup, { floorW: floorSize?.w || 6, floorD: floorSize?.d || 6 });
    scene.add(itemGroup);

    // Wall group (separate from itemGroup so raycasting is clean)
    const wallGroup = new THREE.Group();
    scene.add(wallGroup);
    const wallMeshMap = new Map(); // uid -> THREE.Group

    // Spawn animations
    const spawnAnims = []; // { container, startTime }

    // ── Wall Tool State ───────────────────────────────────────
    const wallState = {
      active: false,       // currently drawing a chain
      start: null,         // THREE.Vector3
      end: null,           // THREE.Vector3
      ghost: null,         // ghost mesh in scene
      startMarker: null,   // cyan dot
      chainGroup: [],      // uids of walls in current chain
    };

    // Start marker (cyan sphere)
    const startMarkerGeo = new THREE.SphereGeometry(0.06, 12, 12);
    const startMarkerMat = new THREE.MeshStandardMaterial({ color: 0x00e5ff, roughness: 0.3 });
    const startMarker    = new THREE.Mesh(startMarkerGeo, startMarkerMat);
    startMarker.visible  = false;
    startMarker.renderOrder = 10;
    startMarker.raycast  = () => {};
    scene.add(startMarker);

    // Door ghost
    let doorGhost = null;
    let doorGhostWall = null; // { wall, t }

    // Endpoint handles group
    const handleGroup = new THREE.Group();
    scene.add(handleGroup);
    let hoveredHandle = null;
    let draggingHandle = null;
    let dragHandleWallUid = null;
    let dragHandleWhich = null; // 'start' | 'end'

    // Column ghost
    let colGhost = null;

    // ── Interaction state ─────────────────────────────────────
    const raycaster  = new THREE.Raycaster();
    const pointer    = new THREE.Vector2();
    const planeY0    = new THREE.Plane(new THREE.Vector3(0,1,0), 0);
    let hoveredUid   = null;
    let selectedUid  = null;   // the "anchor" uid (source of array)
    let selectedUids = [];     // all uids in the selection (group)
    let draggingUid  = null;
    let dragArmed    = false;
    let dragStartX   = 0, dragStartY = 0;
    let dragOffsets  = {};     // uid -> {dx, dz}
    let shiftClick   = null;   // Shift+click in progress: { toggleOff } — adds/removes the clicked group from the selection

    // Get all uids in the same group as uid (or just [uid] if no group)
    function getGroupUids(uid) {
      // Check Three.js userData first — catches clones even when not in sceneItems
      const obj = itemGroup.children.find(x => x.userData.uid === uid);
      const groupId = obj?.userData.groupId;
      if (groupId) {
        return itemGroup.children
          .filter(x => x.userData.groupId === groupId)
          .map(x => x.userData.uid);
      }
      // Fallback: sceneItems
      const item = itemsRef.current.find(i => i.uid === uid);
      if (!item?.groupId) return [uid];
      return itemsRef.current
        .filter(i => i.groupId === item.groupId)
        .map(i => i.uid);
    }

    // Get the source uid of a group (the one that is not a clone)
    function getSourceUid(uid) {
      // First check Three.js userData — reliable even if sceneItems is stale
      const obj = itemGroup.children.find(x => x.userData.uid === uid);
      if (obj?.userData.arrayParent) return obj.userData.arrayParent;
      // Fallback: check sceneItems
      const item = itemsRef.current.find(i => i.uid === uid);
      if (!item?.groupId) return uid;
      const source = itemsRef.current.find(i => i.groupId === item.groupId && !i.isArrayClone);
      return source?.uid || uid;
    }

    function setGroupHover(uids, visible) {
      uids.forEach(uid => {
        const c = itemGroup.children.find(x => x.userData.uid === uid);
        if (c) setHoverTint(c, visible);
      });
    }
    function setGroupOutline(uids, visible) {
      uids.forEach(uid => {
        const c = itemGroup.children.find(x => x.userData.uid === uid);
        if (c) setOutlineVisible(c, visible);
      });
    }

    // ── Wall / Column / Door sync ─────────────────────────────
    function syncWallItem(item) {
      if (wallMeshMap.has(item.uid)) {
        wallGroup.remove(wallMeshMap.get(item.uid));
        wallMeshMap.delete(item.uid);
      }
      let mesh = null;
      if (item.type === 'wall')   mesh = buildWallMesh(item, itemsRef.current);
      if (item.type === 'column') {
        mesh = buildColumnMesh(item);
        if (mesh) mesh.position.set(item.x || 0, 0, item.z || 0);
      }
      if (item.type === 'door') {
        mesh = buildDoorMesh(item, itemsRef.current);
        // Also rebuild parent wall to update cutout
        const parentWall = itemsRef.current.find(i => i.uid === item.wallUid);
        if (parentWall) {
          const oldMesh = wallMeshMap.get(parentWall.uid);
          if (oldMesh) { wallGroup.remove(oldMesh); wallMeshMap.delete(parentWall.uid); }
          const wMesh = buildWallMesh(parentWall, itemsRef.current);
          if (wMesh) {
            wMesh.userData.uid = parentWall.uid; wMesh.userData.type = 'wall';
            wallGroup.add(wMesh); wallMeshMap.set(parentWall.uid, wMesh);
          }
        }
      }
      if (!mesh) return;
      mesh.userData.uid  = item.uid;
      mesh.userData.type = item.type;
      wallGroup.add(mesh);
      wallMeshMap.set(item.uid, mesh);
    }

    let draggingWallUid = null;
    let wallDragStart   = null; // { x, z } ground point at drag start
    let wallDragOrigItem = null; // original item state

    let hoveredWallUid   = null;
    let selectedWallUid  = null;

    function setWallHighlight(uid, type) {
      if (!uid) return;
      const mesh = wallMeshMap.get(uid);
      // Remove old outlines (stored as children with isWallOutline flag)
      if (mesh) {
        const toRemove = [];
        mesh.traverse(c => { if (c.userData.isWallOutline) toRemove.push(c); });
        toRemove.forEach(c => c.parent?.remove(c));
      }
      if (type === 'none' || !mesh) return;
      const color = type === 'select' ? 0xb48b31 : 0x88aaff;
      // Attach outline lines as children of each mesh so they move with it
      mesh.traverse(c => {
        if (!c.isMesh || c.userData.isMeta || c.userData.isWallOutline) return;
        const edges = new THREE.EdgesGeometry(c.geometry, 15);
        const line  = new THREE.LineSegments(edges,
          new THREE.LineBasicMaterial({ color, linewidth: 2, depthTest: false }));
        line.renderOrder = 999;
        line.userData.isWallOutline = true;
        c.add(line); // child of mesh — moves/rotates with parent automatically
      });
    }

    function removeWallItem(uid) {
      if (wallMeshMap.has(uid)) {
        wallGroup.remove(wallMeshMap.get(uid));
        wallMeshMap.delete(uid);
      }
    }

    function rebuildHandles() {
      handleGroup.clear();
      itemsRef.current.forEach(item => {
        if (item.type !== 'wall') return;
        const s = new THREE.Vector3(item.x1, 0, item.z1);
        const e = new THREE.Vector3(item.x2, 0, item.z2);
        const hs = buildEndpointHandle(s);
        hs.userData = { wallUid: item.uid, which: 'start' };
        const he = buildEndpointHandle(e);
        he.userData = { wallUid: item.uid, which: 'end' };
        handleGroup.add(hs, he);
      });
    }

    function getWallItems() {
      return itemsRef.current.filter(i => i.type === 'wall' || i.type === 'column' || i.type === 'door');
    }

    function openWallRadialMenu(item, screenPt) {
      const vw = window.innerWidth, vh = window.innerHeight;
      const minX = SAFE_AREA.left   + MENU_RADIUS;
      const maxX = vw - SAFE_AREA.right  - MENU_RADIUS;
      const minY = SAFE_AREA.top    + MENU_RADIUS;
      const maxY = vh - SAFE_AREA.bottom - MENU_RADIUS;
      // Clamp to usable viewport — if already inside, use original position
      const sp = {
        x: Math.max(minX, Math.min(maxX, screenPt.x)),
        y: Math.max(minY, Math.min(maxY, screenPt.y)),
      };
      onRadialMenuRef.current?.({
        x: screenPt.x, y: screenPt.y,
        uid: item.uid,
        itemType: item.type,
        modelId: null,
        initialColor: item.color || '#cccccc',
        initialRotY: 0,
        initialActiveBtn: 'props',
        wallProps: {
          itemType:   item.type,
          height:     item.height     ?? 2.4,
          thickness:  item.thickness  ?? 0.1,
          glassRatio: item.glassRatio ?? 0,
          openAngle:  item.openAngle  ?? 45,
          shape:      item.shape      ?? 'square',
          width:      item.width      ?? 0.3,
          depth:      item.depth      ?? 0.3,
        },
      });
    }

    function snap(v) { return Math.round(v/GRID_SNAP)*GRID_SNAP; }

    function clampFloor(x, z, hw, hd) {
      return {
        x: Math.max(-floorW/2+hw, Math.min(floorW/2-hw, x)),
        z: Math.max(-floorD/2+hd, Math.min(floorD/2-hd, z)),
      };
    }

    function groundPt(cx, cy) {
      const r = canvas.getBoundingClientRect();
      pointer.x =  ((cx-r.left)/r.width) *2-1;
      pointer.y = -((cy-r.top) /r.height)*2+1;
      raycaster.setFromCamera(pointer, camera);
      const pt = new THREE.Vector3();
      raycaster.ray.intersectPlane(planeY0, pt);
      return pt;
    }

    function getContainer(mesh) {
      let o = mesh;
      while (o.parent && o.parent !== itemGroup) o = o.parent;
      return o.parent === itemGroup ? o : null;
    }

    function getHitContainer(cx, cy) {
      const r = canvas.getBoundingClientRect();
      pointer.x =  ((cx-r.left)/r.width) *2-1;
      pointer.y = -((cy-r.top) /r.height)*2+1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(itemGroup.children, true)
        .filter(h => !h.object.userData.isMeta);
      lastHitPoint = hits.length ? hits[0].point.clone() : null;
      return hits.length ? getContainer(hits[0].object) : null;
    }
    let lastHitPoint = null;   // world point of the last getHitContainer hit (the radial menu can open there)

    // Pending drop positions — uid -> {x, z}
    const pendingPositions = new Map();

    // Close radial menu with animation if possible
    function closeRadialMenu() {
      const wrapper = radialMenuWrapperRef?.current;
      if (wrapper?._triggerClose) wrapper._triggerClose();
      else onRadialMenuRef.current?.(null);
      restoreOOBMaterials();
    }

    function restoreOOBMaterials() {
      itemGroup.children.forEach(c => {
        if (!c.userData.isArrayClone || !c.userData.outOfBounds) return;
        const source = itemGroup.children.find(x => x.userData.uid === c.userData.arrayParent);
        const srcMeshes = [];
        if (source) source.traverse(ch => { if (ch.isMesh && !ch.userData.isMeta) srcMeshes.push(ch); });
        let si = 0;
        c.traverse(ch => {
          if (ch.isMesh && !ch.userData.isMeta) { ch.material = srcMeshes[si]?.material ?? ch.material; si++; }
        });
        c.userData.outOfBounds = false;
        c.userData.origMats = [];
      });
    }
    // Project 3D position to screen coords
    // Radial menu point above a model, in screen space: the ring sits just clear of the model's top on screen,
    // so the gap follows the model's size (and zoom) and the menu's own radius (published by RadialMenu as data-ring-r).
    const MENU_GAP = 14;   // px between the model's top and the ring's lowest labels
    function project3D(obj) {
      obj.updateWorldMatrix(true, true);
      const box = solidBox(obj);
      const rect = canvas.getBoundingClientRect();
      const c = box.getCenter(new THREE.Vector3());
      let minY = Infinity, behind = false;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const v = new THREE.Vector3(x, y, z);
        if (v.clone().applyMatrix4(camera.matrixWorldInverse).z >= -0.05) behind = true;
        v.project(camera);
        minY = Math.min(minY, (-v.y + 1) / 2 * rect.height + rect.top);
      }
      const top = new THREE.Vector3(c.x, box.max.y, c.z);
      const topV = top.clone().applyMatrix4(camera.matrixWorldInverse);
      if (topV.z >= -0.05) behind = true;
      top.project(camera);
      const ringR = Number(radialMenuWrapperRef?.current?.dataset?.ringR) || 115;
      return {
        x: (top.x + 1) / 2 * rect.width + rect.left,
        y: minY - ringR - MENU_GAP,
        behind, depth: -topV.z,
      };
    }

    // Pan camera so radial menu stays fully visible inside the usable viewport
    // (accounting for sidebar, quote panel, header, bottom bar)
    const PAN_DUR = 520; // ms — slower = smoother feel
    const SAFE_AREA = {
      left:   350, // sidebar panel (260) + toolbar (~48) + gaps
      right:  260, // quote panel min-width + margin
      top:    110, // header pill + margin
      bottom: 110, // bottom bar + margin
    };
    const MENU_RADIUS = 140; // px — radial menu radius + small padding
    let panAnim = null;
    // Where the radial menu sits on screen for the selected model: above it (the default), or, when that point was
    // off screen as the menu opened, on the point that was clicked, kept inside the usable viewport.
    let menuAnchor = null;   // { uid, local: Vector3 in the container's space } while the menu is anchored to the click
    function clampToSafe(p) {
      const vw = window.innerWidth, vh = window.innerHeight;
      const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
      // The ring's real size (published by RadialMenu, it grows with the buttons and the open card), so every button
      // and label stays inside the free canvas, clear of the header pill, bottom bar and side panels
      const ds = radialMenuWrapperRef?.current?.dataset;
      const r = Math.max(MENU_RADIUS, Number(ds?.ringR) || 0, Number(ds?.ringMax) || 0);
      return {
        x: clamp(p.x, SAFE_AREA.left + r, vw - SAFE_AREA.right - r),
        y: clamp(p.y, SAFE_AREA.top + r, vh - SAFE_AREA.bottom - r),
      };
    }
    function menuScreenPoint(obj) {
      if (menuAnchor && menuAnchor.uid === obj.userData.uid) {
        obj.updateWorldMatrix(true, false);
        const w = menuAnchor.local.clone().applyMatrix4(obj.matrixWorld);
        const v = w.clone().applyMatrix4(camera.matrixWorldInverse);
        if (v.z >= -0.05) return null;                                   // went behind the camera: leave the menu where it is
        w.project(camera);
        const rect = canvas.getBoundingClientRect();
        return clampToSafe({ x: (w.x + 1) / 2 * rect.width + rect.left, y: (-w.y + 1) / 2 * rect.height + rect.top });
      }
      return project3D(obj);
    }
    /** The point above the model on screen, or null when it is behind the camera or outside the canvas. */
    function abovePointOnScreen(obj) {
      const sp = project3D(obj), rect = canvas.getBoundingClientRect();
      if (sp.behind) return null;
      if (sp.x < rect.left || sp.x > rect.right || sp.y < rect.top || sp.y > rect.bottom) return null;
      return { sp, depth: sp.depth };
    }

    function panCameraToShowMenu(sp, depthAt) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minX = SAFE_AREA.left   + MENU_RADIUS;
      const maxX = vw - SAFE_AREA.right  - MENU_RADIUS;
      const minY = SAFE_AREA.top    + MENU_RADIUS;
      const maxY = vh - SAFE_AREA.bottom - MENU_RADIUS;

      let dx = 0, dy = 0;
      if (sp.x < minX) dx = sp.x - minX;
      if (sp.x > maxX) dx = sp.x - maxX;
      if (sp.y < minY) dy = sp.y - minY;
      if (sp.y > maxY) dy = sp.y - maxY;
      if (dx === 0 && dy === 0) return;

      // Pixel delta -> world, at the depth of the menu point (not of the orbit target): right for any camera angle
      camera.updateMatrixWorld();
      const depth = depthAt || camera.position.distanceTo(controls.target);
      const fovRad = camera.fov * Math.PI / 180;
      const rectH = canvas.getBoundingClientRect().height || vh;
      const unitsPerPx = 2 * Math.tan(fovRad / 2) * Math.max(depth, 0.1) / rectH;

      // The camera's own right/up axes: crossing with camera.up breaks when looking straight down
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      const up    = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();

      const worldDelta = new THREE.Vector3()
        .addScaledVector(right, dx * unitsPerPx)
        .addScaledVector(up,   -dy * unitsPerPx);
      const maxMove = Math.max(1, camera.position.distanceTo(controls.target) * 0.6);   // never a big jump
      if (worldDelta.length() > maxMove) worldDelta.setLength(maxMove);

      const startTarget = controls.target.clone();
      const startCamPos = camera.position.clone();
      const endTarget   = startTarget.clone().add(worldDelta);
      const endCamPos   = startCamPos.clone().add(worldDelta);
      const startTime   = performance.now();

      if (panAnim) cancelAnimationFrame(panAnim);
      function doPan() {
        const t = Math.min((performance.now() - startTime) / PAN_DUR, 1);
        // Cubic ease in-out: smooth start and end
        const e = t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2, 3) / 2;
        camera.position.lerpVectors(startCamPos, endCamPos, e);
        controls.target.lerpVectors(startTarget, endTarget, e);
        controls.update();
        if (t < 1) panAnim = requestAnimationFrame(doPan);
      }
      doPan();
    }

    const onPointerDown = e => {
      if (captureModeRef.current) return;
      if (gfxEditRef.current) { gfxPointerDown(e); return; }
      window.dispatchEvent(new CustomEvent('viewport:click'));
      // ── Right click: end wall chain ───────────────────────
      if (e.button === 2) {
        if (modeRef.current === 'draw') {
          clearDrawGhosts();
          onToolChangeRef.current?.('select');
        }
        return;
      }
      if (e.button !== 0) return;

      // ── Draw Layout mode ──────────────────────────────────
      if (modeRef.current === 'draw') {
        const raw = groundPt(e.clientX, e.clientY);

        // ── Handle drag (endpoint handles) ───────────────
        raycaster.setFromCamera(pointer, camera);
        const handleHits = raycaster.intersectObjects(handleGroup.children, false);
        if (handleHits.length > 0) {
          const h = handleHits[0].object;
          draggingHandle = h;
          dragHandleWallUid = h.userData.wallUid;
          dragHandleWhich  = h.userData.which;
          controls.enabled = false; // disable orbit only during handle drag
          return;
        }

        // ── Wall tool ─────────────────────────────────────
        if (activeToolRef.current === 'wall') {
          const walls = itemsRef.current.filter(i => i.type === 'wall');
          const { pt } = snapWallPoint(raw, walls, floorW, floorD);
          if (!wallState.active) {
            // First click — set start
            wallState.active = true;
            wallState.start  = pt;
            wallState.end    = pt.clone();
            startMarker.position.set(pt.x, 0.06, pt.z);
            startMarker.visible = true;
          } else {
            // Second+ click — confirm wall segment
            const endPt = e.shiftKey ? pt : snapAngle(wallState.start, pt);
            // Clamp endpoint to floor
            const eCl = clampFloor(endPt.x, endPt.z, 0, 0);
            endPt.x = eCl.x; endPt.z = eCl.z;
            const dx = endPt.x - wallState.start.x, dz = endPt.z - wallState.start.z;
            if (Math.sqrt(dx*dx + dz*dz) > 0.1) {
              const uid = `wall_${Date.now()}`;
              const newWall = {
                uid, type: 'wall',
                x1: wallState.start.x, z1: wallState.start.z,
                x2: endPt.x,          z2: endPt.z,
                height: 2.4, thickness: 0.1, glassRatio: 0, color: '#cccccc',
              };
              wallState.chainGroup.push(uid);
              const next = [...itemsRef.current, newWall];
              itemsRef.current = next;
              onChangeRef.current?.(next);
              syncWallItem(newWall);
              rebuildHandles();
              // Chain: new start = this end
              wallState.start = endPt.clone();
              startMarker.position.set(endPt.x, 0.06, endPt.z);
            }
          }
          return;
        }

        // ── Column tool ───────────────────────────────────
        if (activeToolRef.current === 'column') {
          const uid = `col_${Date.now()}`;
          const colHalf = 0.15; // default half-size
          const clamped = clampFloor(snap(raw.x), snap(raw.z), colHalf, colHalf);
          const newCol = {
            uid, type: 'column',
            x: clamped.x, z: clamped.z,
            width: 0.3, depth: 0.3, height: 2.4, color: '#cccccc', shape: 'square',
          };
          const next = [...itemsRef.current, newCol];
          itemsRef.current = next;
          onChangeRef.current?.(next);
          syncWallItem(newCol);
          clearDrawGhosts();
          onToolChangeRef.current?.('select');
          return;
        }

        // ── Door tool ─────────────────────────────────────
        if (activeToolRef.current === 'door') {
          const walls = itemsRef.current.filter(i => i.type === 'wall');
          const hit = findClosestWall(raw, walls);
          if (hit) {
            const uid = `door_${Date.now()}`;
            const newDoor = {
              uid, type: 'door',
              wallUid: hit.wall.uid, t: hit.t,
              width: DOOR_W, height: DOOR_H,
              openAngle: 45, color: '#cccccc',
            };
            const next = [...itemsRef.current, newDoor];
            itemsRef.current = next;
            onChangeRef.current?.(next);
            syncWallItem(newDoor);
            clearDrawGhosts();
            onToolChangeRef.current?.('select');
          }
          return;
        }

        // ── Select in draw mode (only when select tool active) ──
        if (activeToolRef.current !== 'select') return;
        // Update pointer from actual click position
        const r2 = canvas.getBoundingClientRect();
        pointer.x =  ((e.clientX - r2.left) / r2.width)  * 2 - 1;
        pointer.y = -((e.clientY - r2.top)  / r2.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const wallHit = raycaster.intersectObjects(wallGroup.children, true)
          .filter(h => !h.object.userData.isMeta && !h.object.userData.isWallOutline);
        if (wallHit.length > 0) {
          let cur = wallHit[0].object;
          while (cur && !cur.userData?.uid) cur = cur.parent;
          const uid = cur?.userData?.uid;
          if (uid) {
            const item = itemsRef.current.find(i => i.uid === uid);
            if (item) {
              if (selectedWallUid && selectedWallUid !== uid) setWallHighlight(selectedWallUid, 'none');
              selectedWallUid = uid;
              setWallHighlight(uid, 'select');
              // Start potential drag
              draggingWallUid  = uid;
              wallDragStart    = { x: raw.x, z: raw.z };
              wallDragOrigItem = { ...item };
              controls.enabled = false; // disable orbit during wall drag
              // Close any open radial menu on new selection
              onRadialMenuRef.current?.(null);
            }
          }
          return;
        }
        // Click on empty — deselect
        if (selectedWallUid) { setWallHighlight(selectedWallUid, 'none'); selectedWallUid = null; }
        closeRadialMenu();
        return;
      }

      const c = getHitContainer(e.clientX, e.clientY);
      if (!c) {
        // Deselect (Shift+click on empty floor keeps the selection)
        if (e.shiftKey) return;
        setGroupOutline(selectedUids, false);
        selectedUid = null; selectedUids = [];
        if(engRef.current) engRef.current.selectedUidRef.current = null;
        closeRadialMenu();
        return;
      }
      draggingUid = c.userData.uid;
      dragArmed   = false;
      dragStartX  = e.clientX; dragStartY = e.clientY;
      controls.enabled = false;
      onRadialMenuRef.current?.(null);
      const draggingGroupUids = getGroupUids(draggingUid);
      shiftClick = null;
      if (e.shiftKey) {
        // Multi-select: add the clicked group to the selection (a plain click without drag on an already-selected one removes it)
        const already = draggingGroupUids.every(u => selectedUids.includes(u));
        shiftClick = { toggleOff: already };
        if (!already) {
          const srcUid = getSourceUid(draggingUid);
          selectedUids = [...new Set([...selectedUids, ...draggingGroupUids])];
          if (!selectedUid) selectedUid = srcUid;
          if (engRef.current) engRef.current.selectedUidRef.current = selectedUid;
          setGroupOutline(selectedUids, true);
        }
      } else if (!draggingGroupUids.some(uid => selectedUids.includes(uid))) {
        // Plain press on something outside the selection: replace the selection
        setGroupOutline(selectedUids, false);
        selectedUid = null; selectedUids = [];
        if (engRef.current) engRef.current.selectedUidRef.current = null;
      }
      restoreOOBMaterials(); // clear array OOB red and reset outOfBounds flags
      // Pre-compute drag offsets for the whole group (and any multi-selection it belongs to) — always recalculate fresh
      const pt   = groundPt(e.clientX, e.clientY);
      const uids = [...new Set([...draggingGroupUids, ...(selectedUids.some(u => draggingGroupUids.includes(u)) ? selectedUids : [])])];
      dragOffsets = {};
      uids.forEach(uid => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        if (obj) dragOffsets[uid] = { dx: obj.position.x - pt.x, dz: obj.position.z - pt.z, y0: obj.position.y };
      });
    };

    // Snap preview line — shown during drag when near an object edge
    let snapPreviewLine = null;
    function showSnapLine(x1, z1, x2, z2) {
      if (snapPreviewLine) scene.remove(snapPreviewLine);
      // Use a flat mesh — linewidth > 1 is not supported in WebGL2
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.sqrt(dx*dx + dz*dz) || 0.001;
      const thickness = 0.03; // meters
      const geo = new THREE.PlaneGeometry(len, thickness);
      const mat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, depthTest: false, transparent: true, opacity: 0.9 });
      snapPreviewLine = new THREE.Mesh(geo, mat);
      snapPreviewLine.rotation.x = -Math.PI / 2;
      snapPreviewLine.rotation.z = -Math.atan2(dz, dx);
      snapPreviewLine.position.set((x1+x2)/2, 0.015, (z1+z2)/2);
      snapPreviewLine.raycast = () => {};
      snapPreviewLine.renderOrder = 10;
      scene.add(snapPreviewLine);
    }
    function hideSnapLine() {
      if (snapPreviewLine) { scene.remove(snapPreviewLine); snapPreviewLine = null; }
    }

    const onPointerMove = e => {
      if (gfxEditRef.current) { gfxPointerMove(e); return; }
      // Don't process hover/drag when a modal overlay is open
      if (document.querySelector('[class*="modalOverlay"]')) return;
      if (captureModeRef.current) return;
      // ── Draw Layout mode move ─────────────────────────────
      if (modeRef.current === 'draw') {
        const raw = groundPt(e.clientX, e.clientY);
        const walls = itemsRef.current.filter(i => i.type === 'wall');

        // Handle drag
        if (draggingHandle && dragHandleWallUid) {
          const { pt } = snapWallPoint(raw, walls, floorW, floorD);
          const next = itemsRef.current.map(i => {
            if (i.uid !== dragHandleWallUid) return i;
            if (dragHandleWhich === 'start') return { ...i, x1: pt.x, z1: pt.z };
            return { ...i, x2: pt.x, z2: pt.z };
          });
          itemsRef.current = next;
          onChangeRef.current?.(next);
          rebuildHandles();
          return;
        }

        // Wall/column/door drag in select mode - with grid snap
        if (draggingWallUid && wallDragStart && wallDragOrigItem && activeToolRef.current === 'select') {
          const orig = wallDragOrigItem;
          let updated;
          if (orig.type === 'wall') {
            const dx = snap(raw.x) - snap(wallDragStart.x);
            const dz = snap(raw.z) - snap(wallDragStart.z);
            const c1 = clampFloor(orig.x1+dx, orig.z1+dz, 0, 0);
            const c2 = clampFloor(orig.x2+dx, orig.z2+dz, 0, 0);
            updated = { ...orig, x1: c1.x, z1: c1.z, x2: c2.x, z2: c2.z };
          } else if (orig.type === 'column') {
            const colW = (orig.width || 0.3) / 2;
            const cc = clampFloor(snap(raw.x), snap(raw.z), colW, colW);
            updated = { ...orig, x: cc.x, z: cc.z };
          } else if (orig.type === 'door') {
            const wall = itemsRef.current.find(i => i.uid === orig.wallUid);
            if (wall) {
              const wx = wall.x2 - wall.x1, wz = wall.z2 - wall.z1;
              const wlen2 = wx*wx + wz*wz;
              const t = Math.max(0.05, Math.min(0.95,
                ((raw.x - wall.x1)*wx + (raw.z - wall.z1)*wz) / wlen2
              ));
              updated = { ...orig, t };
            } else return;
          } else return;
          const next = itemsRef.current.map(i => i.uid === draggingWallUid ? updated : i);
          itemsRef.current = next;
          onChangeRef.current?.(next);
          syncWallItem(updated);
          if (orig.type !== 'door') rebuildHandles();
          return;
        }

        if (activeToolRef.current === 'wall') {
          if (wallState.active && wallState.start) {
            const snapped = e.shiftKey
              ? snapWallPoint(raw, walls, floorW, floorD).pt
              : snapAngle(wallState.start, snapWallPoint(raw, walls, floorW, floorD).pt);
            // Clamp endpoint to floor
            const cl = clampFloor(snapped.x, snapped.z, 0, 0);
            const pt = new THREE.Vector3(cl.x, 0, cl.z);
            // Update ghost
            if (wallState.ghost) scene.remove(wallState.ghost);
            const def = itemsRef.current.find(i => i.uid === wallState.chainGroup[0]);
            const h = def?.height ?? 2.4, t = def?.thickness ?? 0.1;
            wallState.ghost = buildWallGhost(wallState.start, pt, h, t);
            if (wallState.ghost) { wallState.ghost.raycast = () => {}; scene.add(wallState.ghost); }
          }
        }

        if (activeToolRef.current === 'column') {
          if (colGhost) scene.remove(colGhost);
          colGhost = buildColumnGhost();
          const cg = clampFloor(snap(raw.x), snap(raw.z), 0.15, 0.15);
          colGhost.position.set(cg.x, 0, cg.z);
          colGhost.raycast = () => {};
          scene.add(colGhost);
        }

        if (activeToolRef.current === 'door') {
          if (doorGhost) { scene.remove(doorGhost); doorGhost = null; }
          const hit = findClosestWall(raw, walls);
          if (hit) {
            const { wall, t } = hit;
            const dx = wall.x2 - wall.x1, dz = wall.z2 - wall.z1;
            const wallAngle = -Math.atan2(dz, dx);
            doorGhost = buildDoorGhost(wallAngle);
            doorGhost.raycast = () => {};
            const wx = wall.x1 + dx * t, wz = wall.z1 + dz * t;
            doorGhost.position.set(wx, 0, wz);
            scene.add(doorGhost);
          }
        }
        return;
      }

      if (!draggingUid) {
        if (e.buttons !== 0) return;
        // over the radial menu (or any other UI on top of the canvas) the objects behind it get no hover
        const c   = e.target === canvas ? getHitContainer(e.clientX, e.clientY) : null;
        const uid = c?.userData.uid || null;
        if (uid !== hoveredUid) {
          // Dispatch hover event for tooltip
          if (uid) {
            window.dispatchEvent(new CustomEvent('viewport:hover', { detail: { x: e.clientX, y: e.clientY } }));
          } else {
            window.dispatchEvent(new CustomEvent('viewport:hoverout'));
          }
          // Clear old hover outline (only if not selected)
          if (hoveredUid) {
            setGroupHover(getGroupUids(hoveredUid), false);
            dot.visible = false;
          }
          hoveredUid = uid;
          if (uid) {
            setGroupHover(getGroupUids(uid).filter(u => !selectedUids.includes(u)), true);
            updateDot(c);
            canvas.style.cursor = 'grab';
          } else {
            dot.visible = false;
            canvas.style.cursor = 'default';
          }
        }
        return;
      }
      if (!dragArmed) {
        if (Math.hypot(e.clientX-dragStartX, e.clientY-dragStartY) < DRAG_THRESHOLD) return;
        dragArmed = true;
        canvas.style.cursor = 'grabbing';
      }
      const pt = groundPt(e.clientX, e.clientY);
      const anchorOff = dragOffsets[draggingUid];
      const anchorObj = itemGroup.children.find(x => x.userData.uid === draggingUid);
      if (!anchorOff || !anchorObj) return;

      // Helper: get exact bounds offset using Box3 — accounts for non-centered origins
      // Returns { minX, maxX, minZ, maxZ } relative to obj.position
      // Only includes visible meshes so toggle_group changes reflect immediately
      function getObjBoundsLocal(obj) {
        const b = new THREE.Box3();
        obj.traverse(child => {
          if (child.isMesh && child.visible && !child.userData.isEmissivePlane) {
            // Check all ancestors are visible too
            let visible = true, cur = child;
            while (cur && cur !== obj) { if (!cur.visible) { visible = false; break; } cur = cur.parent; }
            if (visible) b.expandByObject(child);
          }
        });
        if (b.isEmpty()) b.setFromObject(obj); // fallback
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        const hw = (b.max.x - b.min.x) / 2, hd = (b.max.z - b.min.z) / 2;
        const ox = cx - obj.position.x, oz = cz - obj.position.z;
        return { minX: ox - hw, maxX: ox + hw, minZ: oz - hd, maxZ: oz + hd };
      }

      // Clamp using only in-bounds members
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      Object.entries(dragOffsets).forEach(([uid, off]) => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        if (!obj || obj.userData.outOfBounds) return;
        const relX = off.dx - anchorOff.dx, relZ = off.dz - anchorOff.dz;
        const b = getObjBoundsLocal(obj);
        minX = Math.min(minX, relX + b.minX); maxX = Math.max(maxX, relX + b.maxX);
        minZ = Math.min(minZ, relZ + b.minZ); maxZ = Math.max(maxZ, relZ + b.maxZ);
      });
      if (minX === Infinity) {
        const b = getObjBoundsLocal(anchorObj);
        minX = b.minX; maxX = b.maxX; minZ = b.minZ; maxZ = b.maxZ;
      }
      // For preset groups, clamp only by anchor object
      const anchorItem = itemsRef.current.find(i => i.uid === draggingUid);
      if (anchorItem?.isPresetGroup) {
        const b = getObjBoundsLocal(anchorObj);
        minX = b.minX; maxX = b.maxX; minZ = b.minZ; maxZ = b.maxZ;
      }
      const draggingUids = new Set(Object.keys(dragOffsets));

      // ── Snap system ───────────────────────────────────────────
      const SOCKET_SNAP_R = 0.12; // meters — socket snap radius
      const AXIS_SNAP_R   = 0.06; // meters — axis alignment threshold
      const AXIS_SEARCH_R = 2.0;  // meters — how far to look for axis alignment

      const rawPtX = pt.x + anchorOff.dx;
      const rawPtZ = pt.z + anchorOff.dz;

      // Temporarily place objects at raw position
      Object.entries(dragOffsets).forEach(([uid, off]) => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        if (!obj) return;
        obj.position.x = pt.x + off.dx;
        obj.position.z = pt.z + off.dz;
      });

      // Collect snap points of dragged objects in world space
      const dragSnapPts = [];
      Object.keys(dragOffsets).forEach(uid => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        if (!obj || !obj.userData.snapPoints?.length) return;
        obj.userData.snapPoints.forEach(sp => {
          dragSnapPts.push({ ...snapWorld(obj, sp), name: sp.name, y: sp.y || 0, obj });
        });
      });

      // LED pieces being dragged (one, a Repeat grid or a selection): each keeps its height relative to the lowest one
      const ledMembers = Object.entries(dragOffsets).map(([uid, off]) => [itemGroup.children.find(x => x.userData.uid === uid), off]).filter(([o]) => o && isStackable(o));
      const ledBase = ledMembers.length ? Math.min(...ledMembers.map(([, off]) => off.y0 || 0)) : 0;
      const relY = (o) => (dragOffsets[o.userData.uid]?.y0 || 0) - ledBase;
      let snapDX = 0, snapDZ = 0, bestSnapDist = SOCKET_SNAP_R, bestPair = null;
      let axisLockX = null, axisLockZ = null;

      if (dragSnapPts.length > 0) {
        // 1. Socket snap — find closest snap_ pair
        const ledDragged = ledMembers.length > 0;
        itemGroup.children.forEach(staticObj => {
          if (draggingUids.has(staticObj.userData.uid)) return;
          if (!staticObj.userData.snapPoints?.length) return;
          snapPointsFor(staticObj, ledDragged).forEach(sp => {
            const { x: wx, z: wz } = snapWorld(staticObj, sp);
            dragSnapPts.forEach(dp => {
              if (!pairOK(dp.obj, dp.name, staticObj, sp.name)) return;
              if (isStackable(dp.obj) && !isStackable(staticObj) && relY(dp.obj) > 0.001) return;   // only the lowest LEDs of a group rest on another model (an upper row would sink the group into it)
              let dist = Math.sqrt((dp.x - wx) ** 2 + (dp.z - wz) ** 2), pairY = 0;
              if (isStackable(dp.obj)) {
                // a dragged LED: the group lands at the height that puts this snap point on the static one's (pairY is the height of the group's lowest LED);
                // skip it if any piece of the group would land on a taken spot or under the floor
                pairY = staticObj.position.y + (sp.y || 0) - (dp.y || 0) - relY(dp.obj);
                const mx = wx - dp.x, mz = wz - dp.z;
                const taken = ledMembers.some(([m]) => itemGroup.children.some(o => !draggingUids.has(o.userData.uid) && isStackable(o) && Math.hypot(o.position.x - (m.position.x + mx), o.position.z - (m.position.z + mz)) < 0.05 && Math.abs(o.position.y - (pairY + relY(m))) < 0.05));
                if (pairY < -0.001 || taken) return;
                if (!isStackable(staticObj) && snapKind(dp.name) === 'BM' && !supportedAt(staticObj, wx, wz, staticObj.position.y + (sp.y || 0))) return;   // the snap point's height must be a real top of the model, never the air
                if (snapKind(dp.name) === 'TM') dist += 0.0005;   // a tie goes to stacking on top rather than under
              }
              if (dist < bestSnapDist) {
                bestSnapDist = dist;
                snapDX = wx - dp.x;
                snapDZ = wz - dp.z;
                bestPair = { sObj: staticObj, sp, dp, pairY: Math.max(0, pairY) };
              }
            });
          });
        });

        // 2. Axis snap — if no socket snap, check for axis alignment
        if (bestSnapDist >= SOCKET_SNAP_R) {
          itemGroup.children.forEach(staticObj => {
            if (draggingUids.has(staticObj.userData.uid)) return;
            if (!staticObj.userData.snapPoints?.length) return;
            staticObj.userData.snapPoints.forEach(sp => {
              const { x: wx, z: wz } = snapWorld(staticObj, sp);
              dragSnapPts.forEach(dp => {
                const distToStatic = Math.sqrt((dp.x - wx) ** 2 + (dp.z - wz) ** 2);
                if (distToStatic > AXIS_SEARCH_R) return;
                if (Math.abs(dp.x - wx) < AXIS_SNAP_R && axisLockX === null) axisLockX = wx - dp.x;
                if (Math.abs(dp.z - wz) < AXIS_SNAP_R && axisLockZ === null) axisLockZ = wz - dp.z;
              });
            });
          });
        }
      }

      // Apply snap and show guide line
      let finalDX = 0, finalDZ = 0;
      if (bestSnapDist < SOCKET_SNAP_R) {
        // Socket snap — exact, no grid
        finalDX = snapDX;
        finalDZ = snapDZ;
        // Show snap line between the two snap points
        const dp = dragSnapPts[0];
        if (dp) {
          showSnapLine(
            dp.x + finalDX - 0.5, dp.z + finalDZ,
            dp.x + finalDX + 0.5, dp.z + finalDZ
          );
        }
      } else if (axisLockX !== null || axisLockZ !== null) {
        // Axis snap — show alignment guide line
        finalDX = axisLockX || 0;
        finalDZ = axisLockZ || 0;
        const cx = rawPtX + finalDX;
        const cz = rawPtZ + finalDZ;
        if (axisLockX !== null) {
          // Vertical line (X axis locked)
          showSnapLine(cx, cz - 3, cx, cz + 3);
        } else {
          // Horizontal line (Z axis locked)
          showSnapLine(cx - 3, cz, cx + 3, cz);
        }
      } else {
        // Free movement — no snap, no line
        finalDX = 0;
        finalDZ = 0;
        hideSnapLine();
      }

      let clampedX = Math.max(-floorW/2 - minX, Math.min(floorW/2 - maxX, rawPtX + finalDX));
      let clampedZ = Math.max(-floorD/2 - minZ, Math.min(floorD/2 - maxZ, rawPtZ + finalDZ));

      const ddx = clampedX - (pt.x + anchorOff.dx);
      const ddz = clampedZ - (pt.z + anchorOff.dz);
      // Move ALL members including OOB clones
      Object.entries(dragOffsets).forEach(([uid, off]) => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        if (!obj) return;
        obj.position.x = pt.x + off.dx + ddx;
        obj.position.z = pt.z + off.dz + ddz;
      });
      // LED heights: on the floor, or (joined to another LED / on top of a panel) at the height found above; the group keeps its shape
      if (ledMembers.length) {
        let baseY = bestPair && bestSnapDist < SOCKET_SNAP_R ? Math.max(0, bestPair.pairY || 0) : 0;
        if (!(bestPair && bestSnapDist < SOCKET_SNAP_R)) {
          // no snap: an LED that overlaps another model on the floor (or leans against a thin sheet of it) climbs onto that model's box (its top), wherever it overlaps;
          // the LED's middle must be over the box (any overlap at all used to lift it while it was really beside the model); against a thin sheet (a panel) 12 cm of play
          for (const [m] of ledMembers) {
            const mb = solidBox(m), cx = (mb.min.x + mb.max.x) / 2, cz = (mb.min.z + mb.max.z) / 2;
            for (const o of itemGroup.children) {
              if (draggingUids.has(o.userData.uid) || isStackable(o) || o.userData.isMeta) continue;
              for (const e of modelBoxes(o)) if (overMesh(e, cx, cz)) baseY = Math.max(baseY, e.top - relY(m));
            }
          }
        }
        ledMembers.forEach(([o]) => { o.position.y = baseY + relY(o); syncLedFloorGlow(o); });
      }

      // Snap lines handled by new snap system above

      updateDot(anchorObj);
    };

    const onPointerUp = e => {
      if (gfxEditRef.current || gfxDrag || gfxClick) { gfxPointerUp(e); return; }
      controls.enabled = true;
      if (draggingHandle) {
        draggingHandle = null; dragHandleWallUid = null; dragHandleWhich = null;
        return;
      }
      if (draggingWallUid) {
        draggingWallUid = null; wallDragStart = null; wallDragOrigItem = null;
      }
      if (modeRef.current === 'draw') return;
      if (!draggingUid) return;

      if (!dragArmed) {
        // Click = select group
        const clickedGroupUids = getGroupUids(draggingUid);
        const sourceUid = getSourceUid(draggingUid);

        if (shiftClick) {
          // Shift+click: toggle this group in/out of the multi-selection
          if (shiftClick.toggleOff) {
            setGroupOutline(clickedGroupUids, false);
            selectedUids = selectedUids.filter(u => !clickedGroupUids.includes(u));
            if (!selectedUids.includes(selectedUid)) selectedUid = selectedUids.length ? getSourceUid(selectedUids[0]) : null;
          }
          if (engRef.current) engRef.current.selectedUidRef.current = selectedUid;
          onRadialMenuRef.current?.(null);
          if (selectedUid) onSelectRef.current?.(selectedUid);
        } else if (selectedUids.length > clickedGroupUids.length && clickedGroupUids.every(u => selectedUids.includes(u))) {
          // Plain click on a member of a multi-selection: collapse to just that one
          setGroupOutline(selectedUids, false);
          selectedUid  = sourceUid;
          selectedUids = clickedGroupUids;
          if(engRef.current) engRef.current.selectedUidRef.current = sourceUid;
          setGroupOutline(selectedUids, true);
          onRadialMenuRef.current?.(null);
          onSelectRef.current?.(sourceUid);
        } else if (selectedUid === sourceUid) {
          // Deselect
          setGroupOutline(selectedUids, false);
          selectedUid = null; selectedUids = [];
          if(engRef.current) engRef.current.selectedUidRef.current = null;
          onRadialMenuRef.current?.(null);
        } else {
          // Select whole group, outline all — radial opens on right click
          setGroupOutline(selectedUids, false);
          selectedUid  = sourceUid;
          selectedUids = clickedGroupUids;
          if(engRef.current) engRef.current.selectedUidRef.current = sourceUid;
          setGroupOutline(selectedUids, true);
          onRadialMenuRef.current?.(null);
          onSelectRef.current?.(sourceUid);
        }
      } else {
        hideSnapLine();
        // Drag ended — snap to nearest object edge if within radius, then commit
        const SNAP_ON_DROP_R = 0.12; // meters — same as live snap radius
        const draggingUidsSet = new Set(Object.keys(dragOffsets));

        // Collect snap points of dragged objects
        const dragSnapPtsOnDrop = [];
        Object.keys(dragOffsets).forEach(uid => {
          const obj = itemGroup.children.find(x => x.userData.uid === uid);
          if (!obj) return;
          (obj.userData.snapPoints || []).forEach(sp => {
            dragSnapPtsOnDrop.push({ obj, name: sp.name, ...snapWorld(obj, sp) });
          });
        });

        // Find best snap against stationary objects using snapPoints
        let bestDX = 0, bestDZ = 0, bestDist = SNAP_ON_DROP_R;

        if (dragSnapPtsOnDrop.length > 0) {
          itemGroup.children.forEach(staticObj => {
            if (draggingUidsSet.has(staticObj.userData.uid)) return;
            if (!staticObj.userData.snapPoints?.length) return;
            staticObj.userData.snapPoints.forEach(sp => {
              const { x: wx, z: wz } = snapWorld(staticObj, sp);
              dragSnapPtsOnDrop.forEach(dp => {
                if (!pairOK(dp.obj, dp.name, staticObj, sp.name)) return;
                const dist = Math.sqrt((dp.x - wx) ** 2 + (dp.z - wz) ** 2);
                if (dist < bestDist) {
                  bestDist = dist;
                  bestDX = wx - dp.x;
                  bestDZ = wz - dp.z;
                }
              });
            });
          });
        }



        // A lone LED was already snapped (sideways or stacked) while dragging: do not pull it again
        if (Object.keys(dragOffsets).some(uid => isStackable(itemGroup.children.find(x => x.userData.uid === uid)))) { bestDX = 0; bestDZ = 0; }
        // Apply snap offset to all dragged objects
        if (bestDX !== 0 || bestDZ !== 0) {
          Object.keys(dragOffsets).forEach(uid => {
            const obj = itemGroup.children.find(x => x.userData.uid === uid);
            if (obj) { obj.position.x += bestDX; obj.position.z += bestDZ; }
          });
        }

        const sourceUid = getSourceUid(draggingUid);
        const multiDrag = selectedUids.length > getGroupUids(draggingUid).length && selectedUids.includes(draggingUid);
        if (!multiDrag) {
          selectedUid  = sourceUid;
          selectedUids = getGroupUids(draggingUid);
        }
        if(engRef.current) engRef.current.selectedUidRef.current = selectedUid;
        setGroupOutline(selectedUids, true);

        const next = itemsRef.current.map(i => {
          const obj = itemGroup.children.find(x => x.userData.uid === i.uid);
          if (obj && dragOffsets[i.uid]) return isStackable(obj) ? { ...i, x: obj.position.x, z: obj.position.z, y: obj.position.y } : { ...i, x: obj.position.x, z: obj.position.z };
          return i;
        });
        onChangeRef.current?.(next);
        onCommitRef.current?.(next);


        // Snap pulse animation if socket snap was used
        if (bestDist < SNAP_ON_DROP_R && dragSnapPtsOnDrop.length > 0) {
          const draggedUids = Object.keys(dragOffsets);
          // Find which static object snapped
          const snapTarget = (() => {
            let closest = null, closestDist = SNAP_ON_DROP_R;
            itemGroup.children.forEach(staticObj => {
              if (draggingUidsSet.has(staticObj.userData.uid)) return;
              if (!staticObj.userData.snapPoints?.length) return;
              staticObj.userData.snapPoints.forEach(sp => {
                const { x: wx, z: wz } = snapWorld(staticObj, sp);
                dragSnapPtsOnDrop.forEach(dp => {
                  if (!pairOK(dp.obj, dp.name, staticObj, sp.name)) return;
                  const dist = Math.sqrt((dp.x - wx) ** 2 + (dp.z - wz) ** 2);
                  if (dist < closestDist) { closestDist = dist; closest = staticObj.userData.uid; }
                });
              });
            });
            return closest;
          })();
          snapPulse([...draggedUids, snapTarget].filter(Boolean));
        }

        // After drag — just keep selection, radial opens on right click
        canvas.style.cursor = hoveredUid ? 'grab' : 'default';
      if (hoveredUid) {
        window.dispatchEvent(new CustomEvent('viewport:hovermove', { detail: { x: e.clientX, y: e.clientY } }));
      }
      }
      draggingUid = null; dragArmed = false; dragOffsets = {}; shiftClick = null;
    };

    function clearDrawGhosts() {
      if (wallState.ghost) { scene.remove(wallState.ghost); wallState.ghost = null; }
      if (colGhost)  { scene.remove(colGhost);  colGhost  = null; }
      if (doorGhost) { scene.remove(doorGhost); doorGhost = null; }
      startMarker.visible = false;
      wallState.active = false;
      wallState.start  = null;
      wallState.chainGroup = [];
      if (selectedWallUid) { setWallHighlight(selectedWallUid, 'none'); selectedWallUid = null; }
      if (hoveredWallUid)  { setWallHighlight(hoveredWallUid, 'none');  hoveredWallUid  = null; }
      closeRadialMenu();
    }

    const onKeyDown = e => {
      if (e.key === 'Escape') {
        clearDrawGhosts();
        closeRadialMenu();
        onToolChangeRef.current?.('select');
        return;
      }
      if (e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA') return;
      // Keys pressed inside the radial menu belong to the menu
      if (e.target.closest?.('[data-radial-menu]')) return;

      // N / ] and P / [ — select the next / previous product (left to right)
      if ((e.key==='n' || e.key==='N' || e.key===']' || e.key==='p' || e.key==='P' || e.key==='[')
          && !e.ctrlKey && !e.metaKey && !e.altKey
          && modeRef.current !== 'draw' && !captureModeRef.current) {
        const fwd = e.key==='n' || e.key==='N' || e.key===']';
        const list = selectableUids();
        e.preventDefault();
        if (!list.length) { announceSel('No products in the design yet.'); return; }
        let idx = list.indexOf(selectedUid);
        idx = idx < 0 ? (fwd ? 0 : list.length - 1) : (idx + (fwd ? 1 : -1) + list.length) % list.length;
        selectByKeyboard(list[idx], idx, list.length);
        return;
      }

      // M / Menu key / Shift+F10 — open the radial menu for the selected product
      if ((e.key==='m' || e.key==='M' || e.key==='ContextMenu' || (e.key==='F10' && e.shiftKey))
          && !e.ctrlKey && !e.metaKey && !e.altKey
          && selectedUid && modeRef.current !== 'draw' && !captureModeRef.current) {
        e.preventDefault();
        window.__radialKeyboard = true;
        openModelMenu(selectedUid);
        return;
      }

      // Arrow keys — move selected object 1cm at a time, camera-relative
      if (e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='ArrowUp'||e.key==='ArrowDown') {
        if (!selectedUid || !selectedUids.length) return;
        e.preventDefault();
        const STEP = e.shiftKey ? 0.10 : 0.01; // 1cm, or 10cm with Shift
        const cam = camera;
        const target = controls.target;
        const camForward = new THREE.Vector3().subVectors(target, cam.position).setY(0).normalize();
        const camRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0), camForward).normalize();
        const isHorizontal = e.key==='ArrowLeft'||e.key==='ArrowRight';
        const sign = (e.key==='ArrowLeft'||e.key==='ArrowUp') ? 1 : -1;
        const camAxis = isHorizontal ? camRight : camForward;

        const next = itemsRef.current.map(i => {
          if (!selectedUids.includes(i.uid)) return i;
          const rotY = i.rotY || 0;
          const localX = new THREE.Vector3(Math.cos(rotY), 0, -Math.sin(rotY));
          const localZ = new THREE.Vector3(Math.sin(rotY), 0,  Math.cos(rotY));
          const dotX = Math.abs(localX.dot(camAxis));
          const dotZ = Math.abs(localZ.dot(camAxis));
          let moveAxis, axisSign;
          if (dotX >= dotZ) { moveAxis = localX; axisSign = localX.dot(camAxis) >= 0 ? sign : -sign; }
          else               { moveAxis = localZ; axisSign = localZ.dot(camAxis) >= 0 ? sign : -sign; }
          const dx = moveAxis.x * axisSign * STEP;
          const dz = moveAxis.z * axisSign * STEP;
          // Also move the Three.js container so it's visually instant
          const obj = itemGroup.children.find(x => x.userData.uid === i.uid);
          if (obj) { obj.position.x += dx; obj.position.z += dz; }
          return { ...i, x: i.x + dx, z: i.z + dz };
        });
        onChangeRef.current?.(next);
        return;
      }

      if (e.key!=='Delete' && e.key!=='Backspace') return;
      if (!selectedUid) return;
      // Remove all selected group members with animation
      const uidsToRemove = new Set(selectedUids);
      selectedUids.forEach(uid => deleteContainer(uid));
      setTimeout(() => {
        const next = itemsRef.current.filter(i=>!uidsToRemove.has(i.uid));
        onChangeRef.current?.(next);
      }, 400);
      selectedUid=null; selectedUids=[]; dot.visible=false;
      onRadialMenuRef.current?.(null);
    };

    // ── Drag ghost ────────────────────────────────────────────
    let dragGhost = null;
    let dragGhostModelId = null;

    function createDragGhost(modelId) {
      if (dragGhost) { itemGroup.remove(dragGhost); dragGhost = null; }
      dragGhostModelId = modelId;
      const def = (config._catalogFlat || []).find(d => d.id === modelId);
      if (!def?.file) return;
      loadModel(def.file).then(original => {
        if (dragGhostModelId !== modelId) return; // drag changed or ended
        const ghost = original.clone(true);
        ghost.userData.isMeta = true;
        ghost.traverse(c => {
          if (c.isMesh && !c.userData.isMeta) {
            c.material = new THREE.MeshStandardMaterial({
              color: 0x4488ff, transparent: true, opacity: 0.45, depthWrite: false,
            });
          }
        });
        dragGhost = ghost;
        itemGroup.add(dragGhost);
      });
    }

    function moveDragGhost(clientX, clientY) {
      if (!dragGhost) return;
      const pt = groundPt(clientX, clientY);
      dragGhost.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(dragGhost);
      const hw = (box.max.x - box.min.x) / 2 || 0.5;
      const hd = (box.max.z - box.min.z) / 2 || 0.5;
      const cl = clampFloor(snap(pt.x), snap(pt.z), hw, hd);
      dragGhost.position.x = cl.x;
      dragGhost.position.z = cl.z;
    }

    function removeDragGhost() {
      if (dragGhost) { itemGroup.remove(dragGhost); dragGhost = null; dragGhostModelId = null; }
    }

    const onDragEnter = e => {
      const modelId = e.dataTransfer?.types?.includes('text/plain')
        ? null : null; // can't read data in dragenter, will get it in dragover
      e.preventDefault();
    };

    const onDragOver = e => {
      e.preventDefault();
      const modelId = window.__dragModelId;
      if (modelId && modelId !== dragGhostModelId) createDragGhost(modelId);
      moveDragGhost(e.clientX, e.clientY);
    };

    const onDragLeave = e => {
      // Only remove if leaving the canvas entirely
      if (!canvas.contains(e.relatedTarget)) removeDragGhost();
    };

    const onDrop = e => {
      e.preventDefault();
      const modelId = e.dataTransfer?.getData('modelId');
      if (!modelId) return;
      // Use ghost position if available (already clamped to floor)
      const x = dragGhost ? dragGhost.position.x : snap(groundPt(e.clientX, e.clientY).x);
      const z = dragGhost ? dragGhost.position.z : snap(groundPt(e.clientX, e.clientY).z);
      removeDragGhost();
      const uid = `${modelId}_${Date.now()}`;
      pendingPositions.set(uid, { x, z });
      const next = [...itemsRef.current, { uid, modelId, count: 1, x, z, rotY: 0 }];
      onChangeRef.current?.(next);
      onCommitRef.current?.(next);
    };

    // right-button drag pans the camera: the contextmenu that follows the release must not open a menu
    let rightDown = null;
    const onRightDown = e => { if (e.button === 2) rightDown = { x: e.clientX, y: e.clientY }; };
    const onContextMenu = e => {
      e.preventDefault();
      const dragged = rightDown && Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) > 5;
      rightDown = null;
      if (dragged) return;
      if (gfxEditRef.current) { onRadialMenuRef.current?.(null); return; }   // graphic mode: no radial menu
      if (captureModeRef.current) return;
      // In draw mode, still allow right-click on existing walls/columns/doors

      // Check walls/columns/doors first (only in draw mode)
      const raw = groundPt(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const wallHit = modeRef.current === 'draw'
        ? raycaster.intersectObjects(wallGroup.children, true)
            .filter(h => !h.object.userData.isMeta && !h.object.userData.isWallOutline)
        : [];
      if (wallHit.length > 0) {
        let cur = wallHit[0].object;
        while (cur && !cur.userData?.uid) cur = cur.parent;
        const uid = cur?.userData?.uid;
        if (uid) {
          const item = itemsRef.current.find(i => i.uid === uid);
          if (item) {
            if (selectedWallUid && selectedWallUid !== uid) setWallHighlight(selectedWallUid, 'none');
            selectedWallUid = uid;
            setWallHighlight(uid, 'select');
            const sp = { x: e.clientX, y: e.clientY };
              onRadialMenuRef.current?.(null);
              openWallRadialMenu(item, sp);
          }
        }
        return;
      }

      // Check models (not in draw mode)
      if (modeRef.current === 'draw') return;
      const hit = getHitContainer(e.clientX, e.clientY);
      if (!hit?.userData.uid) return;
      openModelMenu(hit.userData.uid, lastHitPoint);
    };

    // ── Keyboard selection helpers ─────────────────────────────
    const announceSel = msg => {
      const el = liveRef.current; if (!el) return;
      el.textContent = '';
      setTimeout(() => { el.textContent = msg; }, 30);
    };
    // One stop per product (or per group), ordered left to right
    function selectableUids() {
      const seen = new Set(); const arr = [];
      itemsRef.current.forEach(i => {
        if (i.type === 'wall' || i.type === 'column' || i.type === 'door' || i.isArrayClone) return;
        const u = getSourceUid(i.uid);
        if (seen.has(u)) return;
        seen.add(u);
        arr.push(itemsRef.current.find(x => x.uid === u) || i);
      });
      arr.sort((a, b) => (a.x - b.x) || (a.z - b.z));
      return arr.map(i => i.uid);
    }
    function selectByKeyboard(uid, idx, total) {
      const sourceUid = getSourceUid(uid);
      setGroupOutline(selectedUids, false);
      selectedUid  = sourceUid;
      selectedUids = getGroupUids(uid);
      if (engRef.current) engRef.current.selectedUidRef.current = sourceUid;
      setGroupOutline(selectedUids, true);
      onRadialMenuRef.current?.(null);
      onSelectRef.current?.(sourceUid);
      const it  = itemsRef.current.find(i => i.uid === sourceUid);
      const def = catalogRef.current.find(m => m.id === it?.modelId);
      announceSel(`${def?.name || it?.modelId || 'Product'} selected, ${idx + 1} of ${total}. Press M for options, arrow keys to move.`);
    }

    // Opens the radial menu for a model (shared by right-click and the keyboard)
    const openModelMenu = (uid, clickPoint = null) => {
      const sourceUid = getSourceUid(uid);
      const savedItem = itemsRef.current.find(i => i.uid === sourceUid);
      setGroupOutline(selectedUids, false);
      selectedUid  = sourceUid;
      selectedUids = getGroupUids(uid);
      if (engRef.current) engRef.current.selectedUidRef.current = sourceUid;
      setGroupOutline(selectedUids, true);
      const sourceObj = itemGroup.children.find(x => x.userData.uid === sourceUid);
      if (!sourceObj) return;
      // Above the model when that point is on screen (the camera pans to fit the menu); otherwise on the clicked point
      // (or the model's centre from the keyboard), without moving the camera
      const above = abovePointOnScreen(sourceObj);
      let sp;
      if (above) {
        menuAnchor = null;
        sp = above.sp;
        panCameraToShowMenu(sp, above.depth);
      } else {
        sourceObj.updateWorldMatrix(true, true);
        const wp = clickPoint ? clickPoint.clone() : new THREE.Box3().setFromObject(sourceObj).getCenter(new THREE.Vector3());
        menuAnchor = { uid: sourceUid, local: sourceObj.worldToLocal(wp) };
        sp = menuScreenPoint(sourceObj) || clampToSafe({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      }
      const socketPositions = {};
      // Build toggleMeshes from live traverse — parse group/variant from name directly
      // First pass: collect raw data
      const rawToggles = [];
      sourceObj.traverse(child => {
        if (!child.userData.isToggleMesh) return;
        const name = child.name;
        const base = name.replace(/\.\d+$/, ''); // strip .001 suffix
        const parts = base.slice(7).split('_');    // strip 'toggle_', split by _
        rawToggles.push({ name, base, parts, visible: child.visible });
      });
      // Second pass: a group is only real if multiple meshes share the same parts[0]
      const groupCounts = {};
      rawToggles.forEach(t => {
        if (t.parts.length >= 2) {
          groupCounts[t.parts[0]] = (groupCounts[t.parts[0]] || 0) + 1;
        }
      });
      const toggleMeshes = rawToggles.map(t => {
        const isRealGroup = t.parts.length >= 2 && groupCounts[t.parts[0]] > 1;
        if (isRealGroup) {
          return { name: t.name, visible: t.visible, group: t.parts[0], variant: t.parts.slice(1).join('_'), isDefault: t.visible };
        } else {
          return { name: t.name, visible: t.visible, group: null, variant: null, isDefault: false };
        }
      });
      sourceObj.traverse(c => { if (c.userData?.socketPositions) Object.assign(socketPositions, c.userData.socketPositions); });
      const isPresetGrp = savedItem?.isPresetGroup && savedItem?.groupId;
      onRadialMenuRef.current?.(null); // close previous before opening new
      onRadialMenuRef.current?.({
        x: sp.x, y: sp.y, uid: sourceUid,
        modelId: sourceObj.userData.modelId,
        initialRotY: sourceObj.rotation.y,
        initialColor: savedItem?.color || null,
        initialArrayState: savedItem?.groupId && !isPresetGrp
          ? { count: itemsRef.current.filter(i=>i.groupId===savedItem.groupId && !(i.arrayRow > 0)).length, rows: savedItem?.rows || 1, spacing: savedItem?.arrayGap || 0 }
          : null,
        toggleMeshes, socketPositions,
        itemType: isPresetGrp ? 'preset_group' : null,
      });
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup',   onPointerUp);
    window.addEventListener('keydown',     onKeyDown);
    canvas.addEventListener('pointerdown', onRightDown, true);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('dragenter',   onDragEnter);
    canvas.addEventListener('dragover',    onDragOver);
    canvas.addEventListener('dragleave',   onDragLeave);
    canvas.addEventListener('drop',        onDrop);


    // ── Panel graphics: sync, edit badges, drag, camera ───────────
    let gfxGraph = null, gfxSig = '', gfxDirty = true, gfxDrag = null, gfxClick = null, gfxBadgeEls = [], gfxFocusAnim = null;
    const gfxSubs = new Set();
    const gfxNdc = new THREE.Vector2(), gfxPlane = new THREE.Plane(), gfxTmp = new THREE.Vector3();
    const offImages = onImagesChanged(() => { gfxDirty = true; });
    setMaxTexture(renderer.capabilities.maxTextureSize);

    // Graphic mode: models standing between the camera and the graphic's faces turn see-through so they never hide where the graphic goes.
    // View-only: swaps materials for faded clones on the meshes and puts the originals back on exit, on rebuild and during captures.
    const gfxFade = new Map();   // mesh -> original material(s)
    let gfxFadeKey = '', gfxFadeCam = '', gfxWarmKey = '';
    const gfxFadeMats = new Map();
    function gfxFadedMat(m) {
      let f = gfxFadeMats.get(m);
      if (!f) { f = m.clone(); f.transparent = true; f.opacity = 0.14; f.depthWrite = false; gfxFadeMats.set(m, f); }
      return f;
    }
    const gfxHidden = new Set();   // the model's own meshes that stand in front of the edited face: hidden outright (a see-through lit wall costs too many fps)
    // Disposing a clone releases its compiled shader, so the next fade would compile it again (a visible hitch): the clones live as long as the graphic editor is open.
    function gfxUnfade(keepClones) {
      if (!gfxFade.size && !gfxHidden.size && !gfxFadeKey && (keepClones || !gfxFadeMats.size)) return;
      for (const m of gfxHidden) { m.visible = true; delete m.userData.gfxHidden; }
      gfxHidden.clear();
      for (const [mesh, orig] of gfxFade) { mesh.material = orig; delete mesh.userData.gfxFaded; }
      gfxFade.clear(); gfxFadeKey = ''; gfxFadeCam = '';
      if (!keepClones) { gfxFadeMats.forEach(m => m.dispose()); gfxFadeMats.clear(); gfxWarmKey = ''; }
    }
    // Compile the see-through version of every material once, when the editor opens, so fading later costs no shader compile
    function gfxPrewarm() {
      const seen = new Set(), temp = [];
      itemGroup.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.visible || o.userData.isMeta || o.userData.isWallOutline || o.userData.gfxFace || !o.material || Array.isArray(o.material) || seen.has(o.material.uuid) || seen.size >= 40) return;
        seen.add(o.material.uuid);
        const t = new THREE.Mesh(o.geometry, gfxFadedMat(o.material)); t.frustumCulled = false; t.matrixAutoUpdate = false; t.matrix.copy(o.matrixWorld); t.matrixWorld.copy(o.matrixWorld); temp.push(t);
      });
      temp.forEach(t => scene.add(t));
      try { renderer.compile(scene, camera); } catch (e) { /* only a warm-up */ }
      temp.forEach(t => scene.remove(t));
    }
    function gfxUpdateFade(force) {
      const edit = gfxEditRef.current;
      if (!edit || !gfxGraph || captureBusy) { gfxUnfade(); return; }
      if (gfxWarmKey !== 'on') { gfxWarmKey = 'on'; gfxPrewarm(); }
      const cs = camera.position.x.toFixed(2) + ',' + camera.position.y.toFixed(2) + ',' + camera.position.z.toFixed(2) + '|' + edit.key;
      if (!force && cs === gfxFadeCam) return;
      gfxFadeCam = cs;
      const set = gfxGraph.setOfKey.get(edit.key), keys = set ? set.keys : [edit.key];
      const own = new Set(keys.map(k => splitKey(k).uid));
      const blockers = new Set(), ownBlock = new Set(), ray = new THREE.Raycaster(), dir = new THREE.Vector3(), pt = new THREE.Vector3();
      itemGroup.updateMatrixWorld(true);
      // An Arch Lightbox hides its own graphic behind its own front: the lit planes being edited are never blockers, any other mesh of the same model in the way is hidden
      const faceMeshes = new Set();
      for (const k of keys) {
        const { uid, face } = splitKey(k), root = itemGroup.children.find(c => c.userData.uid === uid);
        for (const m of root?.userData.gfxFaces?.[face]?.meshes || []) faceMeshes.add(m);
      }
      for (const k of keys) {
        const g = gfxGraph.geo.get(k); if (!g) continue;
        const c = gfxFaceCenter(g), hMid = g.down ? 0 : (g.bot + g.top) / 2;
        const pts = [c];
        if (!g.down) for (const fy of [0.15, 0.5, 0.85]) for (const fx of [0.1, 0.5, 0.9]) {
          pt.copy(g.L).lerp(g.R, fx).addScaledVector(g.n, 0.03); pt.y = g.bot + (g.top - g.bot) * fy; pts.push(pt.clone());
        }
        for (const p of pts) {
          dir.copy(p).sub(camera.position); const dist = dir.length(); dir.normalize();
          ray.set(camera.position, dir); ray.far = dist - 0.02;
          for (const h of ray.intersectObjects(itemGroup.children, true)) {
            if (h.object.userData.isMeta || h.object.userData.isWallOutline || (!h.object.visible && !h.object.userData.gfxHidden)) continue;
            let o = h.object; while (o && o.parent !== itemGroup) o = o.parent;
            if (o && !own.has(o.userData.uid) && o.userData.uid != null) blockers.add(o.userData.uid);
            else if (o && own.has(o.userData.uid) && ARCH.test(o.userData.modelId || '') && !faceMeshes.has(h.object) && !h.object.userData.gfxRest) ownBlock.add(h.object);
          }
        }
      }
      const fk = [...blockers].sort().join(',') + '|' + [...ownBlock].map(m => m.id).sort((a, b) => a - b).join(',');
      if (fk === gfxFadeKey && !force) return;
      gfxUnfade(true); gfxFadeKey = fk || '-'; gfxFadeCam = cs;
      const fadeMesh = (o) => {
        if (!o.isMesh || o.userData.isMeta || o.userData.isWallOutline || !o.material || gfxFade.has(o) || !o.visible) return;   // hidden ones (the uncarved original of a lightbox) are not worth a clone
        if (o.userData.gfxFace) { o.visible = false; o.userData.gfxHidden = true; gfxHidden.add(o); return; }   // lit planes: a see-through clone of the glow shader compiles a new program (a visible hitch) and overdraws: hide them
        gfxFade.set(o, o.material); o.userData.gfxFaded = true;
        o.material = Array.isArray(o.material) ? o.material.map(gfxFadedMat) : gfxFadedMat(o.material);
      };
      for (const root of itemGroup.children) if (blockers.has(root.userData.uid)) root.traverse(fadeMesh);
      ownBlock.forEach(fadeMesh);
      wake(100);
    }
    let captureBusy = false;

    function gfxFrame(now) {
      const sig = graphSignature(itemGroup, itemsRef.current);
      let rebuilt = false;
      if (gfxDirty || sig !== gfxSig) {
        gfxUnfade();   // graphics swap fabric materials: start from the originals, fade again afterwards
        rebuilt = true;
        gfxDirty = false; gfxSig = sig;
        gfxGraph = buildGraph(itemGroup, itemsRef.current);
        applyGraph(itemGroup, itemsRef.current, gfxGraph);
        if (gfxEditRef.current) gfxRebuildBadges();
        gfxSubs.forEach(fn => fn(gfxGraph));
      }
      gfxUpdateFade(rebuilt);
      if (tickGraphics(itemGroup, now)) wake(100);   // keep drawing while a sweep plays
      const editGeo = gfxEditRef.current && gfxGraph ? gfxGraph.geo.get(gfxEditRef.current.key) : null;
      controls.maxPolarAngle = editGeo && editGeo.down ? 2.4 : Math.PI / 2 - 0.03;   // under a canopy the camera has to look up at it
      if (gfxEditRef.current) gfxPlaceBadges();
    }
    function gfxFaceFacingCamera(uid) {
      // the face of this module that looks most directly at the camera (front/back for panels, any of 4 for closets)
      let best = 'front', bd = -Infinity;
      for (const [k, g] of (gfxGraph ? gfxGraph.geo : [])) {
        const sk = splitKey(k); if (sk.uid !== uid) continue; const f = sk.face;
        const c = g.L.clone().add(g.R).multiplyScalar(0.5);
        const d = g.n.dot(camera.position.clone().sub(c).normalize());
        if (d > bd) { bd = d; best = f; }
      }
      return best;
    }
    function gfxFaceCenter(g) { return g.L.clone().add(g.R).multiplyScalar(0.5).addScaledVector(g.n, 0.03); }

    // numbered badges over the panels of the graphic being edited, "+" over neighbours that can join
    function gfxRefresh() { gfxDirty = true; if (!gfxEditRef.current) gfxClearBadges(); }
    function gfxClearBadges() { gfxBadgeEls.forEach(b => b.el.remove()); gfxBadgeEls = []; }
    function gfxRebuildBadges() {
      gfxClearBadges();
      const layer = gfxLayerRef.current, edit = gfxEditRef.current;
      if (!layer || !edit || !gfxGraph) return;
      const set = gfxGraph.setOfKey.get(edit.key), activeFace = splitKey(edit.key).face;
      if (!set) return;
      const mk = (key, label, tag, kind) => {
        const el = document.createElement('button');
        el.type = 'button';
        const removable = kind === 'in' && set.keys.length > 1;   // the last panel of a graphic cannot be taken out
        el.setAttribute('aria-label', kind === 'in' ? (removable ? `Panel ${label} of this graphic. Click to remove it from the graphic.` : `Panel ${label} of this graphic.`) : 'Add this panel to the graphic');
        if (removable) el.title = 'Remove from this graphic';
        el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:auto;display:flex;flex-direction:column;align-items:center;gap:3px;border:0;background:none;padding:0;cursor:pointer;will-change:transform;font-family:Figtree,system-ui,sans-serif;';
        const dot = document.createElement('span');
        const warn = kind === 'in' && !gfxGraph.geo.get(key).hasFabric;
        dot.textContent = label;
        dot.style.cssText = 'display:grid;place-items:center;width:30px;height:30px;border-radius:50%;font-size:14px;font-weight:700;box-sizing:border-box;' +
          (kind === 'in' ? `background:${warn ? '#9a5b00' : '#b48b31'};color:#fff;border:2px solid #fff;box-shadow:0 2px 8px rgba(60,45,10,.32);`
                         : 'background:#fff;color:#7a5a14;border:2px dashed #b48b31;');
        if (removable) { el.addEventListener('pointerenter', () => { dot.textContent = '×'; dot.style.fontSize = '20px'; }); el.addEventListener('pointerleave', () => { dot.textContent = label; dot.style.fontSize = '14px'; }); }
        el.appendChild(dot);
        if (tag) { const t = document.createElement('span'); t.textContent = warn ? 'no fabric' : tag; t.style.cssText = `font-size:10.5px;font-weight:700;background:${warn ? '#9a5b00' : '#1f1e1b'};color:#fff;border-radius:999px;padding:1px 8px;white-space:nowrap;`; el.appendChild(t); }
        el.addEventListener('click', () => gfxCbRef.current.onGfxBadge?.(key));
        layer.appendChild(el);
        gfxBadgeEls.push({ el, key });
      };
      set.keys.forEach((k, i) => mk(k, String(i + 1), baseFace(splitKey(k).face) !== baseFace(activeFace) ? 'back' : '', 'in'));
      for (const [k] of gfxGraph.geo) if (!set.keys.includes(k) && canAdd(gfxGraph, set, k)) mk(k, '+', '', 'cand');
    }
    function gfxPlaceBadges() {
      if (!gfxGraph) return;
      const w = canvas.clientWidth, h = canvas.clientHeight, v = new THREE.Vector3();
      for (const b of gfxBadgeEls) {
        const g = gfxGraph.geo.get(b.key);
        if (!g) { b.el.style.display = 'none'; continue; }
        const c = gfxFaceCenter(g);
        if (!g.down) {                                                  // a canopy's badge stays on its own underside
          c.y = g.top + 0.12;
          if (hasFaceAbove(gfxGraph, b.key)) c.y = (g.bot + g.top) / 2;   // something sits on top of this face (a header on a panel): its badge goes mid-height
        }
        const facing = g.n.dot(camera.position.clone().sub(c)) > 0;
        v.copy(c).project(camera);
        const hide = !facing || v.z > 1;
        b.el.style.display = hide ? 'none' : 'flex';
        if (!hide) b.el.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
      }
    }

    // ease the camera to look at the graphic's panels, from the side being edited
    function gfxFocus(key) {
      const graph = gfxGraph || (gfxGraph = buildGraph(itemGroup, itemsRef.current));
      const set = graph.setOfKey.get(key), g0 = graph.geo.get(key);
      if (!g0) return;
      if (g0.down) {                                                    // a canopy: look up at its underside from where the camera already is
        const ks = set ? set.keys : [key], bx = new THREE.Box3();
        ks.forEach(k => { const g = graph.geo.get(k); bx.expandByPoint(g.L); bx.expandByPoint(g.R); });
        const tgt = bx.getCenter(new THREE.Vector3());
        const sw = set ? set.stripW : g0.w, sh = set ? set.h : 1;
        const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), th = tv * Math.max(camera.aspect, 0.5);
        const dist = Math.min(Math.max(Math.max(sh / (2 * tv), sw / (2 * th)) * 1.2 + 0.6, 3), 20);
        const side = camera.position.clone().sub(tgt); side.y = 0;
        if (side.length() < 0.3) side.copy(g0.u).multiplyScalar(-1);   // away from the wall it hangs from
        const lit = itemsRef.current.find(i => i.uid === splitKey(key).uid);
        if (lit && ARCH.test(lit.modelId || '')) side.copy(g0.r).multiplyScalar(Math.sign(side.dot(g0.r)) || 1);   // an arch: look at its beam from the open side, not through a leg
        side.normalize();
        const endPos = tgt.clone().addScaledVector(side, dist); endPos.y = 1.0;
        const sp = camera.position.clone(), st = controls.target.clone(), t0 = performance.now();
        gfxFocusAnim = t0;
        (function tick() {
          if (gfxFocusAnim !== t0) return;
          const t = Math.min((performance.now() - t0) / 650, 1), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          camera.position.lerpVectors(sp, endPos, e); controls.target.lerpVectors(st, tgt, e); controls.update();
          if (t < 1) requestAnimationFrame(tick);
        })();
        return;
      }
      const keys = set ? set.keys : [key], box = new THREE.Box3();
      keys.forEach(k => { const g = graph.geo.get(k); box.expandByPoint(g.L); box.expandByPoint(g.R); });
      const hTop = Math.max(...keys.map(k => graph.geo.get(k).top), g0.top);
      const hBot = 0;   // always frame from the floor: a header's neighbour (the panel under it, with its + badge) stays in view
      const target = box.getCenter(new THREE.Vector3()); target.y = (hBot + hTop) / 2;
      // fit the whole graphic (width x height) in view with margin, using the real camera fov/aspect
      const size = box.getSize(new THREE.Vector3()), W = Math.max(Math.hypot(size.x, size.z), 0.6), H = Math.max(hTop - hBot, 0.6);
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tanH = tanV * Math.max(camera.aspect, 0.5);
      const dist = Math.min(Math.max(Math.max(H / (2 * tanV), W / (2 * tanH)) * 1.7 + 0.8, 4), 30);
      let dir = g0.n.clone();
      if (keys.length > 1 && graph.geo.get(keys[0]).r.dot(graph.geo.get(keys[keys.length - 1]).r) < 0.99) {
        const sum = keys.reduce((a, k) => a.add(graph.geo.get(k).n), new THREE.Vector3());   // around a corner: look from the inside
        if (sum.length() > 0.3) dir = sum.normalize();       // a closed ring (all four sides) sums to ~0: keep the side being edited
      }
      let reach = dist * 0.96;
      {                                                            // a face inside an arch: stop the camera before the other side, or it looks at the back of it
        const uid0 = splitKey(key).uid, ray = new THREE.Raycaster(target.clone().addScaledVector(dir, 0.05), dir);
        ray.far = reach;
        for (const h of ray.intersectObjects(itemGroup.children, true)) {
          if (h.object.userData.isMeta || !h.object.visible) continue;
          let c = h.object; while (c && c.parent !== itemGroup) c = c.parent;
          if (c && c.userData.uid === uid0) { reach = Math.max(h.distance - 0.3, 1.2); break; }
        }
      }
      const endPos = target.clone().addScaledVector(dir, reach); endPos.y = target.y + reach / 0.96 * 0.12;
      const sp = camera.position.clone(), st = controls.target.clone(), t0 = performance.now();
      gfxFocusAnim = t0;
      (function tick() {
        if (gfxFocusAnim !== t0) return;
        const t = Math.min((performance.now() - t0) / 650, 1), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        camera.position.lerpVectors(sp, endPos, e); controls.target.lerpVectors(st, target, e); controls.update();
        if (t < 1) requestAnimationFrame(tick);
      })();
    }

    // pick the fabric of a panel under the pointer -> { key, point }
    function gfxPick(e) {
      const r = canvas.getBoundingClientRect();
      gfxNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(gfxNdc, camera);
      if (!gfxGraph) return null;
      for (const h of raycaster.intersectObjects(itemGroup.children, true)) {
        if (h.object.userData.isMeta || h.object.userData.isWallOutline || h.object.userData.gfxFaded || !h.object.visible) continue;   // selection helpers / hidden / faded-out meshes are not surfaces
        let c = h.object; while (c && c.parent !== itemGroup) c = c.parent;
        if (!c || !c.userData.gfxEligible) return null;
        const mat = Array.isArray(h.object.material) ? h.object.material[h.face.materialIndex] : h.object.material;
        if (!mat || (mat.name !== 'paint_color' && mat.name !== 'emissive_color' && !isLedMaterial(mat))) return null;      // the fabric: painted, or lit (a lightbox)
        const wn = h.face.normal.clone().transformDirection(h.object.matrixWorld);
        for (const f of Object.keys(c.userData.gfxFaces)) {
          if (!c.userData.gfxFaces[f].meshes.includes(h.object)) continue;
          const key = faceKey(c.userData.uid, f), g = gfxGraph.geo.get(key);
          if (g && g.n.dot(wn) > 0.5) return { key, point: h.point };
        }
        return null;
      }
      return null;
    }
    const gfxStripPt = (set, key, p) => { const g = gfxGraph.geo.get(key); return { s: set.s0.get(key) + p.clone().sub(g.L).dot(g.r), y: p.dot(g.u) }; };
    function gfxPointerDown(e) {
      if (e.button !== 0) return;
      const edit = gfxEditRef.current, hit = gfxPick(e);
      if (!hit || !gfxGraph) return;
      const set = gfxGraph.setOfKey.get(edit.key), inSet = set && set.keys.includes(hit.key);
      if (inSet && set.g.img && gfxGraph.geo.get(hit.key).hasFabric) {
        const p0 = gfxStripPt(set, hit.key, hit.point);
        gfxDrag = { setId: set.id, part: set.part, key: hit.key, p0, cx0: set.g.cx, oy0: set.g.oy, last: null };
        controls.enabled = false;
      } else if (!inSet) gfxClick = { x: e.clientX, y: e.clientY, key: hit.key };
    }
    function gfxPointerMove(e) {
      if (!gfxDrag) {
        const hit = gfxPick(e), set = gfxGraph && gfxGraph.setOfKey.get(gfxEditRef.current.key);
        canvas.style.cursor = hit && set && set.keys.includes(hit.key) && set.g.img ? 'move' : hit ? 'pointer' : 'default';
        return;
      }
      const set = gfxGraph.sets.find(s => s.id === gfxDrag.setId && s.part === gfxDrag.part); if (!set) return;
      const hit = gfxPick(e);
      let pt;
      if (hit && set.keys.includes(hit.key)) pt = gfxStripPt(set, hit.key, hit.point);
      else {                                                    // off the panels: keep going along the plane of the face we started on
        const g = gfxGraph.geo.get(gfxDrag.key);
        gfxPlane.setFromNormalAndCoplanarPoint(g.n, g.L);
        if (raycaster.ray.intersectPlane(gfxPlane, gfxTmp)) pt = gfxStripPt(set, gfxDrag.key, gfxTmp);
      }
      if (!pt) return;
      let cx = gfxDrag.cx0 + (pt.s - gfxDrag.p0.s), oy = gfxDrag.oy0 + (pt.y - gfxDrag.p0.y);
      if (Math.abs(cx - set.stripW / 2) < 0.018) cx = set.stripW / 2;       // snap to the middle
      if (Math.abs(oy) < 0.018) oy = 0;
      gfxDrag.last = opUpdate(itemsRef.current, set, { cx, oy });
      onChangeRef.current?.(gfxDrag.last);
    }
    function gfxPointerUp(e) {
      if (gfxDrag) { if (gfxDrag.last) onCommitRef.current?.(gfxDrag.last); gfxDrag = null; controls.enabled = true; }
      if (gfxClick) { if (Math.hypot(e.clientX - gfxClick.x, e.clientY - gfxClick.y) < 5) gfxCbRef.current.onGfxPick?.(gfxClick.key); gfxClick = null; }
    }
    gfxFaceFacingCamera.__keep = offImages;

    // ── Spawn container ───────────────────────────────────────
    const containerReady = new WeakMap();   // container -> promise that settles once its GLB is in (a Repeat row must clone the model, not the placeholder)
    function spawnContainer(modelId, uid, x, z, y = 0) {
      const def = catalogRef.current.find(m=>m.id===modelId);
      const w   = def?.w||1, h = def?.h||1, d = def?.d||0.2;

      const container = new THREE.Group();
      container.userData.uid     = uid;
      container.userData.modelId = modelId;
      container.position.set(x, y, z);

      // Placeholder box (shown while GLB loads)
      const ph = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(def?.color || '#3a6ea5'), roughness: 0.45, metalness: 0.15 })
      );
      ph.position.y = h/2;
      ph.castShadow = ph.receiveShadow = true;
      ph.userData.isPlaceholder = true;
      container.add(ph);
      attachOutlines(ph);

      itemGroup.add(container);

      // Spawn animation
      container.scale.set(0.01, 0.01, 0.01);
      spawnAnims.push({ container, startTime: performance.now() });

      // Load real GLB if available
      function createObj(root) {
        root.userData.uid     = uid;
        root.userData.modelId = modelId;
        root.traverse(c => { if (c.isMesh) { c.castShadow=c.receiveShadow=true; } });
        if (def?.paintable !== false) applyPaintColor(root, def?.color);
        // Store snap points on container for snap system
        if (root.userData.snapPoints?.length) {
          container.userData.snapPoints = root.userData.snapPoints;
        }
        if (root.userData.emissiveGlowPoints?.length) {
          container.userData.emissiveGlowPoints = root.userData.emissiveGlowPoints;
        }
        if (root.userData.toggleMeshes?.length) {
          container.userData.toggleMeshes = root.userData.toggleMeshes;
        }
        container.remove(ph);
        container.add(root);
        contactShadows.add(container, root);
        dirtyShadows();
        attachOutlines(root);
        const isSelected = selectedUids.includes(uid) || getGroupUids(selectedUid || '').includes(uid);
        const isHovered  = hoveredUid === uid || getGroupUids(hoveredUid || '').includes(uid);
        setOutlineVisible(container, isSelected);
        setHoverTint(container, !isSelected && isHovered);
        const saved = itemsRef.current.find(i=>i.uid===uid);
        if (saved?.rotY) container.rotation.y = saved.rotY;
        if (saved?.color) applyColor(uid, saved.color);
        // Apply emissive after next frame so world matrices are ready
        else requestAnimationFrame(() => applyEmissiveToContainer(container, saved?.color || '#ffffff'));
        // Restore toggle mesh states
        if (saved?.toggleStates) {
          Object.entries(saved.toggleStates).forEach(([meshName, visible]) => {
            root.traverse(obj => { if (obj.name === meshName) obj.visible = visible; });
          });
        }
        // Panel graphics: patch the fabric material (after any recolor, which clones materials)
        ensurePanel(container);
        gfxDirty = true;
        // toggleStates restored here (mesh names, no position issues)
        // socketStates restored via App.jsx after GLB loads (needs correct world positions)
      }

      if (def?.file) {
        containerReady.set(container, loadModel(def.file).then(original => {
          if (!itemGroup.children.includes(container)) return;
          createObj(original.clone(true));
        }).catch(err => console.warn('GLB load failed:', err)));
      }

      return container;
    }

    // Expose for sync effect
    // Delete with exit animation
    function deleteContainer(uid) {
      const c = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!c) return;
      const POP_DUR    = 150;
      const SHRINK_DUR = 220;
      const startPop   = performance.now();
      function animPop() {
        const t = Math.min((performance.now()-startPop)/POP_DUR, 1);
        const s = 1 + Math.sin(t * Math.PI) * 0.28;
        c.scale.set(s, s, s);
        if (t < 1) { requestAnimationFrame(animPop); return; }
        // Phase 2 — shrink
        const startShrink = performance.now();
        function animShrink() {
          const t2 = Math.min((performance.now()-startShrink)/SHRINK_DUR, 1);
          const s2 = Math.max(0, 1 - springEase(t2));
          c.scale.set(s2, s2, s2);
          if (t2 < 1) requestAnimationFrame(animShrink);
          else itemGroup.remove(c);
        }
        requestAnimationFrame(animShrink);
      }
      requestAnimationFrame(animPop);
    }

    // Lerp rotation animations
    const rotAnims = new Map(); // uid -> { from, to, startTime }
    const ROT_DUR  = 300; // ms

    function rotateObject(uid, rotY) {
      const source = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!source) return;
      const item = itemsRef.current.find(i=>i.uid===uid);
      const groupUids = item?.groupId
        ? itemsRef.current.filter(i=>i.groupId===item.groupId).map(i=>i.uid)
        : [uid];
      const prevRotY = source.rotation.y;
      const delta    = rotY - prevRotY;
      // Animate source rotation
      rotAnims.set(uid, { from: prevRotY, to: rotY, startTime: performance.now() });
      // Rotate clones around source origin
      const ox = source.position.x, oz = source.position.z;
      const cos = Math.cos(delta), sin = Math.sin(delta);
      groupUids.forEach(cuid => {
        if (cuid === uid) return;
        const clone = itemGroup.children.find(x=>x.userData.uid===cuid);
        if (!clone) return;
        const dx = clone.position.x - ox, dz = clone.position.z - oz;
        // 2D rotation: x' = dx*cos - dz*sin, z' = dx*sin + dz*cos  (standard CCW)
        // Three.js rotY is CCW so we negate sin for CW visual match
        const nx = dx*cos + dz*sin + ox;
        const nz = -dx*sin + dz*cos + oz;
        rotAnims.set(cuid, {
          from: clone.rotation.y, to: clone.rotation.y + delta,
          startTime: performance.now(),
          posAnim: { fromX: clone.position.x, fromZ: clone.position.z, toX: nx, toZ: nz }
        });
      });
      // Update React state
      const next = itemsRef.current.map(i => {
        if (!groupUids.includes(i.uid) || i.uid === uid) return i;
        const dx = i.x - ox, dz = i.z - oz;
        return { ...i, x: dx*cos + dz*sin + ox, z: -dx*sin + dz*cos + oz, rotY: i.rotY + delta };
      });
      onChangeRef.current?.(next);
    }

    function applyColor(uid, color) {
      // Apply to all group members
      const item = itemsRef.current.find(i=>i.uid===uid);
      const groupUids = item?.groupId
        ? itemsRef.current.filter(i=>i.groupId===item.groupId).map(i=>i.uid)
        : [uid];
      groupUids.forEach(gid => _applyColorToContainer(gid, color));
      // Update React state for all
      const next = itemsRef.current.map(i => groupUids.includes(i.uid) ? { ...i, color } : i);
      onChangeRef.current?.(next);
    }
    function _applyColorToContainer(uid, color) {
      const c = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!c) return;
      const paintColor = new THREE.Color(color);
      let hasPaintMat = false;
      // Check if any mesh has paint_color
      c.traverse(child => {
        if (!child.isMesh || child.userData.isMeta) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(m => { if (m.name === 'paint_color') hasPaintMat = true; });
      });
      // Apply emissive after next frame so world matrices are ready
      requestAnimationFrame(() => applyEmissiveToContainer(c, '#' + paintColor.getHexString()));

      // If no paint_color material found, don't recolor anything
      if (!hasPaintMat) return;
      c.traverse(child => {
        if (!child.isMesh || child.userData.isMeta) return;
        if (Array.isArray(child.material)) {
          child.material = child.material.map(m => {
            if (m.name !== 'paint_color') return m;
            const cloned = m.clone();
            cloned.color.set(paintColor);
            return cloned;
          });
        } else {
          if (child.material.name !== 'paint_color') return;
          child.material = child.material.clone();
          child.material.color.set(paintColor);
        }
      });
      ensurePanel(c); gfxDirty = true;
    }

    // ── Emissive glow ────────────────────────────────────────
    function applyEmissiveToContainer(container, hexColor) {
      // Remove previous emissive planes
      const toRemove = [];
      container.traverse(obj => { if (obj.userData.isEmissivePlane) toRemove.push(obj); });
      toRemove.forEach(obj => { if (obj.parent) obj.parent.remove(obj); });

      if (!hexColor) return;

      const emColor = new THREE.Color(hexColor);

      // Find emissive meshes
      container.traverse(child => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(m => {
          if (m.name !== EMISSIVE_MAT) return;

          // Apply emissive to the material
          m.emissive = emColor.clone();
          m.emissiveIntensity = EM_INTENSITY;
          m.needsUpdate = true;
          if (child.userData.gfxFace) return;       // a face carved out of a lightbox for its graphic: the original mesh already makes the halo

          // Force matrix update before reading bounds
          child.updateWorldMatrix(true, false);
          
          // Use world-space bounding box for accurate sizing
          const worldBox = new THREE.Box3().setFromObject(child);
          const w = worldBox.max.x - worldBox.min.x;
          const h = worldBox.max.y - worldBox.min.y;

          // Get local position of the mesh center relative to container
          const worldCenter = new THREE.Vector3();
          worldBox.getCenter(worldCenter);
          const localPos = worldCenter.clone();
          container.worldToLocal(localPos);

          // ── Halo plane(s) — use emissive_glow empties if present ──
          const glowPoints = container.userData.emissiveGlowPoints?.length
            ? container.userData.emissiveGlowPoints
            : [{ x: localPos.x, y: localPos.y, z: localPos.z }];

          // The fabric's outline in container space (a turned container must not swap its width and depth), as a convex polygon: an angled lightbox is a trapezoid
          const toCont = new THREE.Matrix4().copy(container.matrixWorld).invert().multiply(child.matrixWorld);
          child.geometry.computeBoundingBox();
          const cb = child.geometry.boundingBox.clone().applyMatrix4(toCont), cw = cb.max.x - cb.min.x, ch = cb.max.y - cb.min.y;
          const pos = child.geometry.attributes.position, v3 = new THREE.Vector3(), pts = [];
          for (let k = 0; k < pos.count; k++) { v3.fromBufferAttribute(pos, k).applyMatrix4(toCont); pts.push(new THREE.Vector2(v3.x, v3.y)); }
          const bcx = (cb.min.x + cb.max.x) / 2, bcy = (cb.min.y + cb.max.y) / 2;
          const poly = (hull2D(pts) || [new THREE.Vector2(cb.min.x, cb.min.y), new THREE.Vector2(cb.max.x, cb.min.y), new THREE.Vector2(cb.max.x, cb.max.y), new THREE.Vector2(cb.min.x, cb.max.y)])
            .map(p => p.clone().sub(new THREE.Vector2(bcx, bcy)));
          const polyU = Array.from({ length: 8 }, (_, k) => poly[Math.min(k, poly.length - 1)].clone());
          const spread = ch * EM_BLOOM_SPREAD, margin = spread * 4.5;
          glowPoints.forEach(gp => ['front', 'back'].forEach(sideName => {     // a plane per side: each is seen only from its side and glows with that side's image
            const haloMat = new THREE.ShaderMaterial({
              vertexShader: EMISSIVE_VERT,
              fragmentShader: HALO_FRAG,
              side: sideName === 'back' ? THREE.BackSide : THREE.FrontSide,
              uniforms: {
                uColor:   { value: (container.userData.glowTint?.[sideName] || emColor).clone() },
                uOpacity: { value: EM_BLOOM_OPACITY },
                uSpread:  { value: spread },
                uPoly:    { value: polyU },
                uN:       { value: poly.length },
                uPlane:   { value: new THREE.Vector2(cw + 2 * margin, ch + 2 * margin) },
              },
              transparent: true,
              depthWrite: false,
            });
            const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
            halo.position.set(bcx, bcy, gp.z + 0.01);
            halo.scale.set(cw + 2 * margin, ch + 2 * margin, 1);
            halo.userData.isEmissivePlane = true;
            halo.userData.glowSide = sideName;
            halo.userData.baseGlow = emColor.clone();
            halo.userData.isMeta = true;
            halo.renderOrder = 1;
            container.add(halo);
          }));

          // ── Floor glow plane(s) — at Y=0.01 below each glow point ──
          glowPoints.forEach(gp => {
            const floorMat = new THREE.ShaderMaterial({
              vertexShader: EMISSIVE_VERT,
              fragmentShader: EMISSIVE_FRAG,
              uniforms: {
                uColor:   { value: (container.userData.glowTint?.front || emColor).clone() },
                uColor2:  { value: (container.userData.glowTint?.back || emColor).clone() },
                uFalloff: { value: EM_FLOOR_FALLOFF },
                uOpacity: { value: EM_FLOOR_OPACITY },
              },
              transparent: true,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorMat);
            floorGlow.rotation.x = -Math.PI / 2;
            floorGlow.position.set(gp.x, 0.01, gp.z);
            floorGlow.scale.set(w * EM_FLOOR_SCALE, w * EM_FLOOR_SCALE, 1);
            floorGlow.userData.isEmissivePlane = true;
            floorGlow.userData.baseGlow = emColor.clone();
            floorGlow.userData.glowSide = 'floor';
            floorGlow.userData.isMeta = true;
            floorGlow.renderOrder = 2;
            container.add(floorGlow);
          });
        });
      });

      // LED cabinets: the same bloom as a lightbox (halo behind the screen + a soft glow on the floor), in the average colour of the image.
      // Halos sit behind the cabinet's frame, so inside a wall each cabinet's neighbours hide them and only the outline of the wall glows.
      if (isLedModel(container)) {
        const legacy = container.userData.modelId === 'single_led_panel', sb = legacy ? null : ledScreenBox(container);
        const W = legacy ? 0.48 : sb.max.x - sb.min.x, H = legacy ? 0.48 : sb.max.y - sb.min.y, cx = legacy ? 0 : (sb.min.x + sb.max.x) / 2, by = legacy ? 0 : sb.min.y, spread = LED_BLOOM_SPREAD, margin = spread * 4.5, dark = new THREE.Color(0, 0, 0);
        const tint = container.userData.glowTint?.front || dark;
        const haloMat = new THREE.ShaderMaterial({
          vertexShader: EMISSIVE_VERT, fragmentShader: LED_HALO_FRAG, side: THREE.FrontSide, transparent: true, depthWrite: false,
          uniforms: {
            uColor: { value: tint.clone() }, uOpacity: { value: LED_BLOOM_OPACITY }, uSpread: { value: spread },
            uPoly: { value: [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2], [-W / 2, H / 2], [-W / 2, H / 2], [-W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => new THREE.Vector2(x, y)) }, uN: { value: 4 }, uPlane: { value: new THREE.Vector2(W + 2 * margin, H + 2 * margin) },
          },
        });
        const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
        halo.position.set(cx, by + H / 2, (legacy ? 0 : sb.max.z) + 0.005); halo.scale.set(W + 2 * margin, H + 2 * margin, 1);
        Object.assign(halo.userData, { isEmissivePlane: true, glowSide: 'front', baseGlow: dark.clone(), isMeta: true });
        halo.renderOrder = 1; container.add(halo);
        const floorMat = new THREE.ShaderMaterial({
          vertexShader: EMISSIVE_VERT, fragmentShader: EMISSIVE_FRAG,
          uniforms: { uColor: { value: tint.clone() }, uColor2: { value: tint.clone() }, uFalloff: { value: EM_FLOOR_FALLOFF }, uOpacity: { value: LED_FLOOR_OPACITY } },
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorMat);
        floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.set(cx, 0.01 - container.position.y, legacy ? 0.3 : sb.max.z + 0.3); floorGlow.scale.set(W * 3, W * 3, 1);
        Object.assign(floorGlow.userData, { isEmissivePlane: true, glowSide: 'floor', baseGlow: dark.clone(), isMeta: true });
        floorGlow.renderOrder = 2; container.add(floorGlow);
      }
    }

    function toggleMeshVisibility(uid, meshName, visible) {
      const container = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!container) return;
      container.traverse(obj => {
        if (obj.name === meshName) obj.visible = visible;
      });
      dirtyShadows();
      const next = itemsRef.current.map(i => {
        if (i.uid !== uid) return i;
        const toggleStates = { ...(i.toggleStates||{}), [meshName]: visible };
        return { ...i, toggleStates };
      });
      onChangeRef.current?.(next);
    }

    // ── Snap pulse animation ─────────────────────────────────
    function snapPulse(uids) {
      const DURATION = 200; // ms
      const SCALE    = 1.06;
      const start    = performance.now();
      const objects  = uids
        .map(uid => itemGroup.children.find(x => x.userData.uid === uid))
        .filter(Boolean);
      if (objects.length === 0) return;

      function tick(now) {
        const t = Math.min((now - start) / DURATION, 1);
        // Bouncy: overshoot then settle — damped spring feel
        const s = 1 + Math.sin(t * Math.PI * 1.6) * (SCALE - 1) * Math.pow(1 - t, 0.8);
        objects.forEach(obj => obj.scale.set(s, s, s));
        if (t < 1) requestAnimationFrame(tick);
        else objects.forEach(obj => obj.scale.set(1, 1, 1));
      }
      requestAnimationFrame(tick);
    }

    // ── Socket accessory management ───────────────────────────
    // socketContainers: uid -> { socketName -> THREE.Group (the loaded accessory) }
    const socketContainers = new Map();

    function getSocketContainer(uid) {
      if (!socketContainers.has(uid)) socketContainers.set(uid, {});
      return socketContainers.get(uid);
    }

    // Cancellation tokens for async socket loads: "uid:socketName" -> token object
    const socketLoadTokens = new Map();

    function applySocketVisual(uid, container, sc, socketName, state, socketDef) {
      // Cancel any pending async loads for this uid+socket
      const tokenKey = uid + ':' + socketName;
      const token = { cancelled: false };
      socketLoadTokens.set(tokenKey, token);

      const applyWorldPosToLocal = (acc, pos) => {
        // Position is relative to model origin — use directly
        acc.position.set(pos.position.x, pos.position.y, pos.position.z);
        // Quaternion from parser is already local to the model origin — apply directly
        if (pos.quaternion) {
          acc.quaternion.set(pos.quaternion.x, pos.quaternion.y, pos.quaternion.z, pos.quaternion.w);
        }
      };

      const behavior = socketDef?.behavior || 'fixed';
      if (behavior === 'fixed') {
        if (!state?.on) return;
        const positions = socketDef?.socketPositions || [];
        if (positions.length === 0) return;
        const pos = positions[0];
        if (!socketDef?.accessoryFile) return;

        loadModel(socketDef.accessoryFile).then(orig => {
          if (token.cancelled) return;
          const acc = orig.clone(true);
          acc.userData.isSocketAccessory = true;
          acc.userData.socketName = socketName;
          applyWorldPosToLocal(acc, pos);
          container.add(acc);
          sc[socketName] = acc;
        });
      } else if (behavior === 'positions') {
        const posIdx = state?.positionIndex ?? -1;
        if (posIdx < 0) return;
        const positions = socketDef?.socketPositions || [];
        const pos = positions[posIdx];
        if (!pos || !socketDef?.accessoryFile) return;
        loadModel(socketDef.accessoryFile).then(orig => {
          if (token.cancelled) return;
          const acc = orig.clone(true);
          acc.userData.isSocketAccessory = true;
          acc.userData.socketName = socketName;
          applyWorldPosToLocal(acc, pos);
          container.add(acc);
          sc[socketName] = acc;
        });
      } else if (behavior === 'distribute') {
        const count   = state?.count ?? 0;
        const spacing = state?.spacing ?? 0;
        const baseY   = state?.baseY ?? state?.baseHeight ?? 0;
        if (count === 0) return;
        const positions = socketDef?.socketPositions || [];
        if (!socketDef?.accessoryFile || positions.length === 0) return;
        const grp = new THREE.Group();
        grp.userData.isSocketAccessory = true;
        grp.userData.socketName = socketName;
        container.add(grp);
        sc[socketName] = grp;
        const step = (positions.length - 1) / Math.max(count - 1, 1);
        for (let i = 0; i < count; i++) {
          const idx = Math.min(Math.round(i * step), positions.length - 1);
          const capturedPos = positions[idx];
          const offsetY = baseY + i * spacing;
          loadModel(socketDef.accessoryFile).then(orig => {
            if (token.cancelled) return;
            const acc = orig.clone(true);
            acc.position.set(capturedPos.position.x, capturedPos.position.y + offsetY, capturedPos.position.z);
            if (capturedPos.quaternion) acc.quaternion.set(capturedPos.quaternion.x, capturedPos.quaternion.y, capturedPos.quaternion.z, capturedPos.quaternion.w);
  
            grp.add(acc);
          });
        }
      }
    }

    function cancelSocketToken(uid, socketName) {
      const tokenKey = uid + ':' + socketName;
      const old = socketLoadTokens.get(tokenKey);
      if (old) old.cancelled = true;
    }

    function applySocket(uid, socketName, state, socketDef) {
      const container = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!container) return;
      const sc = getSocketContainer(uid);
      // Cancel pending async loads and remove existing accessory
      cancelSocketToken(uid, socketName);
      if (sc[socketName]) { container.remove(sc[socketName]); delete sc[socketName]; }
      // Apply visual to this uid
      applySocketVisual(uid, container, sc, socketName, state, socketDef);

      // Propagate to whole group
      const item = itemsRef.current.find(i => i.uid === uid);
      const groupId = item?.groupId;
      const targetUids = groupId
        ? itemsRef.current.filter(i => i.groupId === groupId).map(i => i.uid)
        : [uid];
      targetUids.forEach(tuid => {
        if (tuid === uid) return;
        const tContainer = itemGroup.children.find(x => x.userData.uid === tuid);
        if (!tContainer) return;
        const tSc = getSocketContainer(tuid);
        cancelSocketToken(tuid, socketName);
        if (tSc[socketName]) { tContainer.remove(tSc[socketName]); delete tSc[socketName]; }
        applySocketVisual(tuid, tContainer, tSc, socketName, state, socketDef);
      });
      const next = itemsRef.current.map(i => {
        if (!targetUids.includes(i.uid)) return i;
        const socketStates = { ...(i.socketStates||{}), [socketName]: state };
        return { ...i, socketStates };
      });
      onChangeRef.current?.(next);
      onCommitRef.current?.(next);
    }
    function duplicateObject(uid) {

      const item = itemsRef.current.find(i=>i.uid===uid);
      const groupUids = item?.groupId
        ? itemsRef.current.filter(i=>i.groupId===item.groupId).map(i=>i.uid)
        : [uid];
      const offset     = 1.5;
      const newGroupId = item?.groupId ? `arr_dup_${Date.now()}` : null;
      const newItems   = [];
      groupUids.forEach((gid, idx) => {
        const obj  = itemGroup.children.find(x=>x.userData.uid===gid);
        const orig = itemsRef.current.find(i=>i.uid===gid);
        if (!obj || !orig) return;
        const newUid  = `${obj.userData.modelId}_dup_${Date.now()}_${idx}`;
        const newX    = obj.position.x + offset;
        const newZ    = obj.position.z + offset;
        const newRotY = obj.rotation.y;
        const capturedColor = orig.color || null;
        const capturedUid   = newUid; // capture in closure
        const newCont = spawnContainer(obj.userData.modelId, capturedUid, newX, newZ);
        if (newCont) newCont.rotation.y = newRotY;
        // Use increasing delays so each item's timeout is unique
        setTimeout(() => {
          const c = itemGroup.children.find(x=>x.userData.uid===capturedUid);
          if (c) c.rotation.y = newRotY;
          if (capturedColor) _applyColorToContainer(capturedUid, capturedColor);
        }, 80 + idx * 60);
        newItems.push({
          uid: newUid, modelId: obj.userData.modelId, count: 1,
          x: newX, z: newZ, rotY: newRotY,
          color: orig.color || null,
          groupId: newGroupId,
          isArrayClone: newGroupId ? orig.isArrayClone : false,
          arrayParent: newGroupId && orig.isArrayClone ? newGroupId : undefined,
        });
      });
      onChangeRef.current?.([...itemsRef.current, ...newItems]);
    }

    // Array — distribute copies in +X with gap between bounding boxes
    const arrayGroups = new Map(); // sourceUid -> [cloneUids]

    function applyArray(uid, count, gap, rows = 1) {
      const source = itemGroup.children.find(x=>x.userData.uid===uid);
      if (!source) return;

      // Remove previous Three.js clones
      const prevClones = arrayGroups.get(uid) || [];
      prevClones.forEach(cuid => {
        const c = itemGroup.children.find(x=>x.userData.uid===cuid);
        if (c) itemGroup.remove(c);
      });
      arrayGroups.set(uid, []);

      const groupId = `arr_${uid}`;
      source.userData.groupId = groupId;

      if (isStackable(source)) gap = 0;                              // LED cabinets always sit flush: no spacing
      rows = isStackable(source) ? Math.max(1, rows || 1) : 1;     // only the LED panels repeat upwards too
      if (count <= 1 && rows <= 1) {
        source.userData.groupId = null;
        // Remove clones from sceneItems immediately (before sync runs)
        const updated = itemsRef.current
          .filter(i => !(i.isArrayClone && i.arrayParent === uid))
          .map(i => i.uid === uid ? { ...i, count: 1, rows: undefined, arrayGap: undefined, groupId: null } : i);
        itemsRef.current = updated; // update ref immediately to prevent sync from re-adding
        onChangeRef.current?.(updated);
        return;
      }

      // Measure object size along its local +X axis (direction of array)
      source.updateWorldMatrix(true, true);
      const rotY = source.rotation.y;
      const dir  = new THREE.Vector3(Math.cos(rotY), 0, -Math.sin(rotY)); // local +X in world
      // Project bounding box onto the array direction to get true width
      const box  = solidBox(source);
      const corners = [
        new THREE.Vector3(box.min.x, 0, box.min.z),
        new THREE.Vector3(box.max.x, 0, box.min.z),
        new THREE.Vector3(box.min.x, 0, box.max.z),
        new THREE.Vector3(box.max.x, 0, box.max.z),
      ];
      let minP = Infinity, maxP = -Infinity;
      corners.forEach(c => {
        const p = c.dot(dir);
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      });
      // measured at full size: after a reload the source can still be growing in its spawn animation (it was measured tiny, and the row came out squeezed or gapped)
      const sc = source.scale.x > 0.0001 ? source.scale.x : 1;
      const objW = (maxP - minP) / sc, objH = (box.max.y - box.min.y) / sc;
      const step = objW + gap, stepY = objH + gap;

      // Create Three.js clones — mark out-of-bounds ones with red ghost material
      const OOB_MAT = new THREE.MeshStandardMaterial({
        color: 0xff3333, transparent: true, opacity: 0.35,
        depthWrite: false,
      });
      const newClones = [], cloneMeta = new Map();      // meta: where each copy sits in the grid (column i, row r)
      for (let r = 0; r < rows; r++) for (let i = 0; i < count; i++) {
        if (i === 0 && r === 0) continue;
        const cuid = r === 0 ? `${uid}_arr_${i}` : `${uid}_arr_${i}_r${r}`;
        cloneMeta.set(cuid, { i, r });
        const clone = source.clone(true);
        clone.userData.uid          = cuid;
        clone.userData.modelId      = source.userData.modelId;
        clone.userData.isArrayClone = true;
        clone.userData.arrayParent  = uid;
        clone.userData.groupId      = groupId;
        const cx = source.position.x + dir.x * step * i;
        const cz = source.position.z + dir.z * step * i;
        clone.position.set(cx, source.position.y + stepY * r, cz);
        clone.rotation.copy(source.rotation);
        if (r > 0) syncLedFloorGlow(clone);

        // clone() shares materials with the source: give the fabric (and glow planes) its own, so each module
        // of the row can show its own piece of a graphic; ensurePanel patches them and finds the clone's faces
        clone.traverse(m => {
          if (!m.isMesh || !m.material) return;
          if (m.userData.isEmissivePlane) { m.material = m.material.clone(); return; }
          const own = (mat) => (mat && (mat.name === 'paint_color' || mat.name === 'emissive_color' || isLedMaterial(mat)) ? mat.clone() : mat);
          m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
        });
        // clone() copied the source's outline as it was (hovered/selected): a selected row selects its new modules too, otherwise no outline
        if (selectedUids.includes(uid)) { if (!selectedUids.includes(cuid)) selectedUids.push(cuid); setOutlineVisible(clone, true); }
        else { setOutlineVisible(clone, false); setHoverTint(clone, false); }
        clone.userData.gfxFaces = null; clone.userData.gfxEligible = false;   // userData was JSON-copied: rebuild
        clone.updateMatrixWorld(true);
        ensurePanel(clone);

        // Save original materials for OOB toggle during drag
        const origMats = [];
        clone.traverse(c => {
          if (c.isMesh && !c.userData.isMeta) origMats.push({ mesh: c, mat: c.material });
        });
        clone.userData.origMats = origMats;

        // Check OOB and apply red immediately so user sees it while editing array
        clone.updateWorldMatrix(true, true);
        const cb = solidBox(clone);
        const oob = cb.min.x < -floorW/2 || cb.max.x > floorW/2 ||
                    cb.min.z < -floorD/2 || cb.max.z > floorD/2;
        clone.userData.outOfBounds = oob;
        if (oob) origMats.forEach(({ mesh }) => { mesh.material = LIVE_OOB_MAT; });

        itemGroup.add(clone);
        newClones.push(cuid);
        clone.scale.set(0.01, 0.01, 0.01);
        spawnAnims.push({ container: clone, startTime: performance.now() });
      }
      arrayGroups.set(uid, newClones);

      // Update sceneItems (graphics of modules that were already in the row are kept)
      const prevGfx    = new Map(itemsRef.current.filter(i => i.isArrayClone && i.arrayParent === uid).map(i => [i.uid, i.gfx]));
      const filtered   = itemsRef.current.filter(i => !(i.isArrayClone && i.arrayParent === uid));
      const withSource = filtered.map(i => i.uid === uid ? { ...i, count: 1, arrayGap: gap, groupId, ...(rows > 1 ? { rows } : { rows: undefined }) } : i);
      const cloneItems = newClones.map((cuid) => { const { i, r } = cloneMeta.get(cuid); return ({
        uid: cuid, modelId: source.userData.modelId, count: 1,
        x: source.position.x + dir.x * step * i,
        z: source.position.z + dir.z * step * i,
        ...(r > 0 ? { y: source.position.y + stepY * r, arrayRow: r } : (source.position.y ? { y: source.position.y } : {})),
        rotY: source.rotation.y,
        isArrayClone: true, arrayParent: uid, groupId,
        ...(prevGfx.get(cuid) ? { gfx: prevGfx.get(cuid) } : {}),
      }); });
      let next = [...withSource, ...cloneItems];
      // the row changed (or a graphic has not reached every module yet): spread the source's graphics and refit them
      const srcGfx = withSource.find(i => i.uid === uid)?.gfx;
      const sameRow = prevGfx.size === newClones.length && newClones.every(c => prevGfx.has(c));
      const covered = srcGfx && Object.entries(srcGfx).every(([f, g]) => !g?.set || cloneItems.every(c => c.gfx?.[f]?.set === g.set));
      if (srcGfx && !(sameRow && covered)) next = opRowRefit(buildGraph(itemGroup, next), next, uid);
      gfxDirty = true;
      itemsRef.current = next; // update ref immediately
      onChangeRef.current?.(next);
    }

    function applySocketToUids(uids, socketName, state, socketDef) {
      const firstUid = uids[0];
      const obj = itemGroup.children.find(x => x.userData.uid === firstUid);
      const groupId = obj?.userData.groupId;

      const allContainers = groupId
        ? itemGroup.children.filter(x => x.userData.groupId === groupId)
        : [obj].filter(Boolean);

      allContainers.forEach(container => {
        const uid = container.userData.uid;
        const sc = getSocketContainer(uid);
        cancelSocketToken(uid, socketName);

        // Remove ALL socket accessories with this socketName from container — belt and suspenders
        const toRemove = container.children.filter(c =>
          c.userData.isSocketAccessory && c.userData.socketName === socketName
        );
        toRemove.forEach(c => container.remove(c));
        delete sc[socketName];

        applySocketVisual(uid, container, sc, socketName, state, socketDef);
      });
    }

    engRef.current = {
      wake, dirty: dirtyShadows, quality,
      gfx: {
        graph: () => gfxGraph || (gfxGraph = buildGraph(itemGroup, itemsRef.current)),
        isPanel: (uid) => isGraphicPanel(itemGroup.children.find(x => x.userData.uid === uid)),
        faceFacingCamera: gfxFaceFacingCamera,
        focus: gfxFocus,
        refresh: gfxRefresh,
        subscribe: (fn) => { gfxSubs.add(fn); return () => gfxSubs.delete(fn); },
      },
      internals: () => ({ THREE, scene, renderer, camera, controls, key }),   // for tests and diagnostics (reached only through ?test)
      // Renders one frame and returns the 4:3 viewfinder region as a PNG data URL.
      // scale > 1 renders at a higher pixel ratio for a sharper image (capped by
      // maxWidth and the GPU's limits), then restores the live viewport.
      captureFrame: ({ scale = 1, maxWidth = 3200 } = {}) => {
        const cv = canvasRef.current;
        if (!cv) return null;
        quality.forceHigh();
        captureBusy = true; gfxUnfade();
        const size   = renderer.getSize(new THREE.Vector2());
        const basePr = renderer.getPixelRatio();
        const r      = viewfinderRect(size.x, size.y);
        const maxTex = renderer.capabilities.maxTextureSize || 4096;
        const pr = Math.max(basePr, Math.min(basePr * scale, maxWidth / r.w, maxTex / size.x, maxTex / size.y));
        const prevHandles = handleGroup.visible;
        handleGroup.visible = false;
        try {
          if (pr !== basePr) renderer.setPixelRatio(pr);
          renderer.render(bgScene, bgCam);
          renderer.autoClear = false;
          renderer.render(scene, camera);
          renderer.autoClear = true;
          const out = document.createElement('canvas');
          out.width = Math.round(r.w * pr); out.height = Math.round(r.h * pr);
          out.getContext('2d').drawImage(cv, Math.round(r.x * pr), Math.round(r.y * pr), out.width, out.height, 0, 0, out.width, out.height);
          return out.toDataURL('image/png');
        } finally {
          renderer.autoClear = true;
          if (renderer.getPixelRatio() !== basePr) renderer.setPixelRatio(basePr);
          handleGroup.visible = prevHandles;
          captureBusy = false; gfxFadeCam = '';
          quality.restore();
          wake();
        }
      },
      captureScreenshot: () => {
        quality.forceHigh();
        try {
          renderer.render(bgScene, bgCam);
          renderer.autoClear = false;
          renderer.render(scene, camera);
          renderer.autoClear = true;
          return canvasRef.current?.toDataURL('image/png') || null;
        } finally { quality.restore(); }
      },
      // Renders the booth from each of the 4 floor corners (for the quote PDF).
      // Each view is auto-framed: the camera is pulled back along its corner
      // direction until the bounding box of everything the user built fits
      // inside the frame (with a small margin). Shots are always 4:3, whatever
      // the window size, and the user's camera/viewport are restored exactly.
      // Returns [{ id, label, dataUrl, width, height }].
      captureCorners: ({ w = floorW, d = floorD } = {}) => {
        const cv = canvasRef.current;
        if (!cv) return [];

        // Bounding box of visible product + wall meshes (no glow planes/outlines)
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3();
        [itemGroup, wallGroup].forEach(g => g.traverseVisible(o => {
          if (!o.isMesh || !o.geometry || o.userData.isMeta || o.userData.isWallOutline) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          box.union(new THREE.Box3().copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
        }));
        if (box.isEmpty()) box.set(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, 2.5, d / 2));
        const center = box.getCenter(new THREE.Vector3());
        const R = box.getSize(new THREE.Vector3()).length() / 2; // bounding-sphere radius
        const pts = [];
        [box.min.x, box.max.x].forEach(x => [box.min.y, box.max.y].forEach(y => [box.min.z, box.max.z].forEach(z => pts.push(new THREE.Vector3(x, y, z)))));

        const ELEV = THREE.MathUtils.degToRad(32);
        const MARGIN = 0.92; // keep everything within 92% of the frame (~8% breathing room)
        const v = new THREE.Vector3();
        const place = (t, dir) => {
          camera.position.set(
            center.x + dir.x * Math.cos(ELEV) * t,
            center.y + Math.sin(ELEV) * t,
            center.z + dir.z * Math.cos(ELEV) * t,
          );
          camera.lookAt(center);
          camera.updateMatrixWorld(true);
        };
        const fits = (t, dir) => {
          place(t, dir);
          return pts.every(p => { v.copy(p).project(camera); return Math.abs(v.x) <= MARGIN && Math.abs(v.y) <= MARGIN && v.z < 1; });
        };
        const solve = dir => { // smallest camera distance at which the whole box fits
          let lo = R * 1.05, hi = Math.max(lo * 1.01, Math.min(R * 40, 190));
          if (fits(lo, dir)) return lo;
          for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (fits(mid, dir)) hi = mid; else lo = mid; }
          return hi;
        };

        // Fixed 4:3 region, centered on the canvas (always rendered at the highest quality)
        quality.forceHigh();
        const size = renderer.getSize(new THREE.Vector2());
        const pr   = renderer.getPixelRatio();
        const rw = Math.min(size.x, size.y * 4 / 3), rh = rw * 3 / 4;
        const rx = (size.x - rw) / 2, ry = (size.y - rh) / 2;
        const sx0 = Math.floor(rx * pr), sy0 = Math.floor(ry * pr);
        const sw  = Math.floor(rw * pr), sh  = Math.floor(rh * pr);
        const outW = Math.min(1600, sw), outH = Math.round(outW * 3 / 4);
        const out = document.createElement('canvas');
        out.width = outW; out.height = outH;
        const octx = out.getContext('2d');

        const prevPos     = camera.position.clone();
        const prevTarget  = controls.target.clone();
        const prevAspect  = camera.aspect;
        const prevHandles = handleGroup ? handleGroup.visible : null;
        if (handleGroup) handleGroup.visible = false;
        camera.aspect = 4 / 3; camera.updateProjectionMatrix();
        bgMat.uniforms.aspect.value = 4 / 3;

        const corners = [
          { id: 'front-right', label: 'Front right', sx:  1, sz:  1 },
          { id: 'front-left',  label: 'Front left',  sx: -1, sz:  1 },
          { id: 'back-left',   label: 'Back left',   sx: -1, sz: -1 },
          { id: 'back-right',  label: 'Back right',  sx:  1, sz: -1 },
        ];
        let shots = [];
        try {
          renderer.setScissorTest(true);
          shots = corners.map(({ id, label, sx, sz }) => {
            const dir = new THREE.Vector3(sx * w, 0, sz * d).normalize();
            place(solve(dir), dir);
            renderer.setViewport(rx, ry, rw, rh);
            renderer.setScissor(rx, ry, rw, rh);
            renderer.autoClear = true;
            renderer.render(bgScene, bgCam);
            renderer.autoClear = false;
            renderer.render(scene, camera);
            octx.drawImage(cv, sx0, sy0, sw, sh, 0, 0, outW, outH);
            return { id, label, dataUrl: out.toDataURL('image/jpeg', 0.88), width: outW, height: outH };
          });
        } finally {
          quality.restore();
          renderer.autoClear = true;
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, size.x, size.y);
          camera.aspect = prevAspect; camera.updateProjectionMatrix();
          bgMat.uniforms.aspect.value = prevAspect;
          camera.position.copy(prevPos);
          controls.target.copy(prevTarget);
          controls.update();
          if (handleGroup && prevHandles !== null) handleGroup.visible = prevHandles;
        }
        return shots;
      },
      itemGroup, spawnContainer, whenLoaded: (c) => Promise.resolve(containerReady.get(c)), pendingPositions, project3D, camera, controls,
      selectedUidRef: { current: null },
      clearSelection: () => {
        setGroupOutline(selectedUids, false);
        if (hoveredUid) { setGroupHover(getGroupUids(hoveredUid), false); hoveredUid = null; dot.visible = false; }   // the hover outline would stay stuck: pointer moves are ignored in graphic mode
        selectedUid = null; selectedUids = [];
        if (engRef.current) engRef.current.selectedUidRef.current = null;
      },
      deleteContainer, rotateObject, applyColor, duplicateObject, applyArray,
      toggleMeshVisibility, applySocket, applySocketToUids,
      getSocketPositions: (uid) => {
        const container = itemGroup.children.find(x => x.userData.uid === uid);
        const root = container?.children.find(c => c.userData.uid === uid);
        return root?.userData?.socketPositions || {};
      },
      applyToggleStates: (uid, toggleStates) => {
        const container = itemGroup.children.find(x => x.userData.uid === uid);
        if (!container) return;
        container.traverse(obj => {
          if (toggleStates[obj.name] !== undefined) obj.visible = toggleStates[obj.name];
        });
        dirtyShadows();
      },
      syncWallItem, removeWallItem, rebuildHandles, wallMeshMap, handleGroup,
      getRotation: (uid) => {
        const obj = itemGroup.children.find(x => x.userData.uid === uid);
        return obj ? obj.rotation.y : 0;
      },
      restoreSnapshot: (items) => {
        const snapshotUids = new Set(items.map(i => i.uid));

        // Remove objects not in snapshot
        const toRemove = itemGroup.children.filter(x => x.userData.uid && !snapshotUids.has(x.userData.uid));
        toRemove.forEach(obj => { itemGroup.remove(obj); });

        // Move existing objects and restore sockets
        items.forEach(item => {
          const obj = itemGroup.children.find(x => x.userData.uid === item.uid);
          if (!obj) return;

          // Restore position and rotation
          obj.position.x = item.x ?? obj.position.x;
          obj.position.z = item.z ?? obj.position.z;
          obj.position.y = item.y || 0;
          if (isStackable(obj)) syncLedFloorGlow(obj);
          obj.rotation.y = item.rotY ?? obj.rotation.y;

          // Restore socket states
          if (item.socketStates) {
            Object.entries(item.socketStates).forEach(([socketName, state]) => {
              const catalogItem = catalogRef.current.find(c => c?.id === item.modelId);
              const socketDef = catalogItem?.sockets?.find?.(s => s.name === socketName || s.name?.startsWith(socketName));
              console.log('[RESTORE SOCKET]', socketName, state, 'catalogItem:', catalogItem?.id, 'socketDef:', socketDef?.name);
              cancelSocketToken(item.uid, socketName);
              const sc = getSocketContainer(item.uid);
              if (sc[socketName]) { obj.remove(sc[socketName]); delete sc[socketName]; }
              if (socketDef) applySocketVisual(item.uid, obj, sc, socketName, state, socketDef);
            });
          }
        });

        itemsRef.current = items;
        rebuildHandles?.();
      },
      highlightModel: (modelId) => {
        // Clear current selection
        setGroupOutline(selectedUids, false);
        if (!modelId) {
          selectedUid = null; selectedUids = [];
          if (engRef.current) engRef.current.selectedUidRef.current = null;
          return;
        }
        // Select all items of this modelId
        const uids = itemGroup.children
          .filter(x => x.userData.modelId === modelId)
          .map(x => x.userData.uid);
        selectedUids = uids;
        selectedUid = uids[0] || null;
        if (engRef.current) engRef.current.selectedUidRef.current = selectedUid;
        setGroupOutline(uids, true);
      },
    };
    if (externalEngRef) externalEngRef.current = engRef.current;
    handleGroup.visible = modeRef.current === 'draw';

    // ── Zoom from toolbar ──────────────────────────────────────
    const onZoom = e => {
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      camera.position.addScaledVector(dir, e.detail*0.8);
    };
    window.addEventListener('viewport:zoom', onZoom);

    // ── Keyboard add: place a product at the floor center and select it ──
    const onAddModel = e => {
      const modelId = e.detail?.modelId;
      if (!modelId) return;
      const x = snap(0), z = snap(0);
      const uid = `${modelId}_${Date.now()}`;
      pendingPositions.set(uid, { x, z });
      const next = [...itemsRef.current, { uid, modelId, count: 1, x, z, rotY: 0 }];
      onChangeRef.current?.(next);
      onCommitRef.current?.(next);
      // Select it so the arrow keys move it right away
      setGroupOutline(selectedUids, false);
      selectedUid = uid; selectedUids = [uid];
      if (engRef.current) engRef.current.selectedUidRef.current = uid;
      onRadialMenuRef.current?.(null);
      onSelectRef.current?.(uid);
      // Outline once the model has finished loading
      let tries = 0;
      const wait = () => {
        if (selectedUid !== uid) return;
        if (itemGroup.children.some(c => c.userData.uid === uid)) { setGroupOutline([uid], true); return; }
        if (++tries < 120) setTimeout(wait, 50);
      };
      wait();
    };
    window.addEventListener('viewport:add-model', onAddModel);
    if (!document.getElementById('vp-focus-style')) {
      const st = document.createElement('style');
      st.id = 'vp-focus-style';
      st.textContent = 'canvas[data-design-canvas]:focus-visible{outline:2px solid #b48b31;outline-offset:-3px}';
      document.head.appendChild(st);
    }

    // ── Resize ────────────────────────────────────────────────
    const onResize = () => {
      const w = window.innerWidth, h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      bgMat.uniforms.aspect.value = w / h;
      renderer.setSize(w, h);
      OUTLINE_RES.value.set(w, h);
      renderer.setPixelRatio(quality.dpr);
      wake();
    };
    window.addEventListener('resize', onResize);

    // ── Render loop ───────────────────────────────────────────
    let raf, lastRender = 0, prevBusy = false, sigA = 0, sigB = 0;
    const startT = performance.now();
    const qa = { time: 0, frames: 0, goodMs: 0, lastDown: -1e9, lastUp: -1e9 };
    function createPerfOverlay() {
      const el = document.createElement('pre');
      el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;padding:6px 9px;background:rgba(0,0,0,.72);color:#9f9;font:11px/1.4 ui-monospace,Menlo,monospace;border-radius:6px;pointer-events:none;white-space:pre';
      document.body.appendChild(el);
      let frames = 0, t0 = performance.now(), cpu = 0;
      return {
        frame(now, cpuMs, busy) {
          frames++; cpu += cpuMs;
          if (now - t0 < 500) return;
          const info = renderer.info, fps = frames / ((now - t0) / 1000);
          const heap = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : 'n/a';
          el.textContent = `${busy ? 'ACTIVE' : 'idle  '}  ${fps.toFixed(0)} drawn/s · cpu ${(cpu / frames).toFixed(1)} ms/frame\n` +
            `calls ${info.render.calls} · tris ${(info.render.triangles / 1000).toFixed(0)}k · geometries ${info.memory.geometries} · textures ${info.memory.textures}\n` +
            `pixel ratio ${renderer.getPixelRatio()} · tier ${quality.idx + 1}/${quality.steps} · shadow map ${key.shadow.mapSize.x}\n` +
            `graphics ${gfxMemoryMB().toFixed(0)} MB · js heap ${heap}`;
          frames = 0; cpu = 0; t0 = now;
        },
        dispose() { el.remove(); },
      };
    }
    const perf = perfQs.get('perf') === '1' ? createPerfOverlay() : null;
    // ?diag=1: what this machine renders with and which model files it really received (to compare two computers)
    let diagEl = null;
    if (perfQs.get('diag') === '1') {
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      const head = [
        'app ' + (window.__APP_VERSION__ || '') + ' · build ' + __BUILD__ + ' · ' + new Date().toISOString(),
        'GPU: ' + (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
        'vendor: ' + (ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
        'maxTex ' + gl.getParameter(gl.MAX_TEXTURE_SIZE) + ' · depth bits ' + gl.getParameter(gl.DEPTH_BITS) + ' · dpr ' + window.devicePixelRatio + ' · logDepth ' + renderer.capabilities.logarithmicDepthBuffer,
        'UA: ' + navigator.userAgent,
      ];
      diagEl = document.createElement('div');
      diagEl.style.cssText = 'position:fixed;right:8px;top:8px;z-index:9999;max-width:560px;max-height:70vh;overflow:auto;padding:8px 10px;background:rgba(0,0,0,.82);color:#9cf;font:11px/1.4 ui-monospace,Menlo,monospace;border-radius:6px;white-space:pre-wrap;word-break:break-all';
      const body = document.createElement('div'), btn = document.createElement('button');
      btn.textContent = 'Copy report'; btn.style.cssText = 'margin-bottom:6px;padding:3px 8px;cursor:pointer';
      const lit = () => {                                                                     // the lit fabrics in the scene: is the graphics shader on them, and what do they hold
        const out = [];
        itemGroup.traverse((o) => { if (!o.isMesh || !o.visible) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m && m.name === EMISSIVE_MAT) out.push(`${o.parent?.userData?.modelId || '?'} ${o.name} | key ${m.customProgramCacheKey ? m.customProgramCacheKey() : 'none'} | emissive #${m.emissive.getHexString()} x${m.emissiveIntensity} | hasPatch ${!!m.onBeforeCompile && m.onBeforeCompile.toString().length > 40} | uGlow ${matU.get(m)?.uGlow.value} | toneMapped ${m.toneMapped}`); }); });
        return '\n\nLIT FABRICS (' + out.length + '):\n' + out.join('\n');
      };
      const report = () => head.join('\n') + lit() + '\n\nMODELS (' + (window.__modelLog || []).length + '):\n' + (window.__modelLog || []).map(m => `${m.url} | ${m.bytes} B | etag ${m.etag} | modified ${m.lastModified} | age ${m.age} | ${m.cache} ${m.via} | ${m.cacheControl}`).join('\n');
      btn.onclick = () => { navigator.clipboard?.writeText(report()); btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = 'Copy report'), 1500); };
      diagEl.append(btn, body); document.body.appendChild(diagEl);
      const iv = setInterval(() => { body.textContent = report(); }, 1000);
      diagEl._iv = iv;
    }
    (function animate() {
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      controls.update();

      // Render on demand: full speed (capped ~60 fps) while busy, a slow safety-net tick when idle
      const busy = now < activeUntil || spawnAnims.length > 0 || rotAnims.size > 0;
      const gap  = busy ? 10 : (dot.visible ? 50 : 300);
      if (now - lastRender < gap) return;
      const dt = now - lastRender; lastRender = now;

      // Spawn animations
      for (let i=spawnAnims.length-1; i>=0; i--) {
        const { container, startTime } = spawnAnims[i];
        const t = Math.min((now-startTime)/ANIM_DURATION, 1);
        const s = springEase(t);
        container.scale.set(s,s,s);
        if (t>=1) { container.scale.set(1,1,1); spawnAnims.splice(i,1); }
      }

      // Lerp rotations
      rotAnims.forEach((anim, uid) => {
        const t = Math.min((now - anim.startTime) / ROT_DUR, 1);
        const ease = t < 0.5 ? 2*t*t : -1+(4-2*t)*t; // ease in-out quad
        const c = itemGroup.children.find(x=>x.userData.uid===uid);
        if (c) {
          c.rotation.y = anim.from + (anim.to - anim.from) * ease;
          if (anim.posAnim) {
            c.position.x = anim.posAnim.fromX + (anim.posAnim.toX - anim.posAnim.fromX) * ease;
            c.position.z = anim.posAnim.fromZ + (anim.posAnim.toZ - anim.posAnim.fromZ) * ease;
          }
        }
        if (t >= 1) rotAnims.delete(uid);
      });

      // Selected veil: stronger on models that look small on screen, so the selection still shows
      if (selectedUids.length) {
        const rect = canvas.getBoundingClientRect();
        for (const uid of selectedUids) {
          const c = itemGroup.children.find(x => x.userData.uid === uid);
          if (!c) continue;
          const b = solidBox(c);
          if (b.isEmpty()) continue;
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
            const v = new THREE.Vector3(x, y, z).project(camera);
            x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
          }
          const px = Math.max((x1 - x0) * rect.width, (y1 - y0) * rect.height) / 2;
          const t = Math.min(Math.max((px - SELECT_SMALL_PX) / (SELECT_BIG_PX - SELECT_SMALL_PX), 0), 1);
          const opa = SELECT_TINT_OPA_SMALL + (SELECT_TINT_OPA - SELECT_TINT_OPA_SMALL) * t;
          if (Math.abs((c.userData.selVeilOpa ?? -1) - opa) > 0.01) {
            c.userData.selVeilOpa = opa;
            c.traverse(o => { if (o.userData.isSelectTint) o.material.opacity = opa; });
          }
        }
      }

      // Dot bob
      if (dot.visible) dot.position.y = dotBaseY + Math.sin(now*0.003)*0.04;

      // Update radial menu position to follow selected object every frame
      if (radialMenuWrapperRef?.current && engRef.current?.selectedUidRef?.current) {
        const selObj = itemGroup.children.find(x => x.userData.uid === engRef.current.selectedUidRef.current);
        if (selObj) {
          const sp = menuScreenPoint(selObj);
          if (sp && !sp.behind) {
            const cp = clampToSafe(sp);   // follows the model, but never leaves the free canvas (top/side/bottom bars)
            radialMenuWrapperRef.current.style.left = cp.x + 'px';
            radialMenuWrapperRef.current.style.top  = cp.y + 'px';
          }
        }
      }

      // Shadow map + contact shadows: only when something in the scene moved or changed
      let sa = itemGroup.children.length * 13, sb = 0;
      for (const c of itemGroup.children) { sa += c.position.x * 3.1 + c.position.z * 5.3 + c.rotation.y * 7.7 + c.scale.x * 11.3 + (c.visible ? 1 : 0); sb += c.position.y * 2.3 + c.children.length; }
      for (const w of wallGroup.children) { sa += w.position.x * 3.7 + w.position.z * 5.9 + w.rotation.y * 7.1 + w.scale.x * 9.1 + (w.visible ? 1 : 0); sb += w.children.length; }
      if (sa !== sigA || sb !== sigB) { sigA = sa; sigB = sb; shadowDirty = true; }
      if (!shadowDirty && now - lastShadow > (busy ? 1500 : 3000)) shadowDirty = true;   // safety net
      if (shadowDirty) {
        itemGroup.updateMatrixWorld(true);
        contactShadows.update();
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false; lastShadow = now;
      }
      gfxFrame(now);

      renderer.info.reset();
      const tr0 = performance.now();
      renderer.autoClear=true;
      renderer.render(bgScene, bgCam);
      renderer.autoClear=false;
      renderer.render(scene, camera);
      renderer.autoClear=true;
      if (perf) perf.frame(now, performance.now() - tr0, busy);

      // Adaptive quality: judged only on sustained busy stretches (not on idle ticks, hitches or hidden tabs)
      if (busy && prevBusy && dt < 250 && now - startT > 8000 && now > qualityHold && !document.hidden) {
        qa.time += dt; qa.frames++;
        if (qa.time >= 2000) {
          const fps = qa.frames / (qa.time / 1000);
          if ((fps < 40 && quality.idx < FLOOR) || (fps < 25 && quality.idx < FLOOR_SLOW)) { quality.set(quality.idx + 1); qa.lastDown = now; qa.goodMs = 0; }
          else if (fps >= 57) qa.goodMs += qa.time;
          else qa.goodMs = 0;
          if (qa.goodMs >= 5000 && quality.idx > 0 && now - qa.lastDown > 20000 && now - qa.lastUp > 8000) { quality.set(quality.idx - 1); qa.lastUp = now; qa.goodMs = 0; }
          qa.time = 0; qa.frames = 0;
        }
      } else if (!busy) { qa.time = 0; qa.frames = 0; }
      prevBusy = busy;

      // Wall/handle hover in draw mode
      if (modeRef.current === 'draw') {
        // Update raycaster from last known pointer
        raycaster.setFromCamera(pointer, camera);
        // Handle hover
        const handleHits = raycaster.intersectObjects(handleGroup.children, false);
        const newHovHandle = handleHits.length > 0 ? handleHits[0].object : null;
        if (newHovHandle !== hoveredHandle) {
          if (hoveredHandle) hoveredHandle.material.color.setHex(0xb48b31);
          hoveredHandle = newHovHandle;
          if (hoveredHandle) hoveredHandle.material.color.setHex(0xffd700);
        }
        // Wall hover highlight
        const wallHits = raycaster.intersectObjects(wallGroup.children, true)
          .filter(h => !h.object.userData.isMeta && !h.object.userData.isWallOutline);
        let newHovWall = null;
        if (wallHits.length > 0) {
          let cur = wallHits[0].object;
          while (cur && !cur.userData?.uid) cur = cur.parent;
          newHovWall = cur?.userData?.uid || null;
        }
        if (newHovWall !== hoveredWallUid) {
          if (hoveredWallUid && hoveredWallUid !== selectedWallUid) setWallHighlight(hoveredWallUid, 'none');
          hoveredWallUid = newHovWall;
          if (hoveredWallUid && hoveredWallUid !== selectedWallUid) setWallHighlight(hoveredWallUid, 'hover');
        }
        canvas.style.cursor = (newHovHandle || newHovWall) ? 'pointer' : 'crosshair';
      }
    })();

    return () => {
      cancelAnimationFrame(raf);
      perf?.dispose(); if (diagEl) { clearInterval(diagEl._iv); diagEl.remove(); }
      canvas.removeEventListener('pointermove', wakeEv);
      window.removeEventListener('pointermove', wakeDrag);
      WAKE_EVENTS.forEach(ev => window.removeEventListener(ev, wakeEv));
      contactShadows.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerdown', onRightDown, true);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup',   onPointerUp);
      window.removeEventListener('keydown',     onKeyDown);
      canvas.removeEventListener('dragenter',   onDragEnter);
      canvas.removeEventListener('dragover',    onDragOver);
      canvas.removeEventListener('dragleave',   onDragLeave);
      canvas.removeEventListener('drop',        onDrop);
      window.removeEventListener('viewport:zoom', onZoom);
      window.removeEventListener('viewport:add-model', onAddModel);
      window.removeEventListener('resize',      onResize);
      renderer.dispose();
    };
  }, []);

  // Any prop/state change that may alter the picture wakes the render loop and refreshes shadows
  useEffect(() => { engRef.current?.dirty?.(); }, [mode, activeTool, gfxEdit, sceneItems, config, floorSize, captureMode]);

  // ── Sync React items → Three.js ───────────────────────────
  useEffect(() => {
    const eng = engRef.current;
    if (!eng) return;
    if (!config._catalogFlat?.length) return;
    const { itemGroup, spawnContainer, pendingPositions, syncWallItem, removeWallItem, rebuildHandles } = eng;

    const currentUids = new Set(sceneItems.map(i=>i.uid));

    // Sync wall/column/door items
    const wallTypes = new Set(['wall','column','door']);
    sceneItems.filter(i => wallTypes.has(i.type)).forEach(item => {
      syncWallItem(item);
    });
    // Remove deleted wall items
    eng.wallMeshMap && eng.wallMeshMap.forEach((mesh, uid) => {
      if (!currentUids.has(uid)) removeWallItem(uid);
    });
    rebuildHandles();

    // Remove product containers no longer in items
    [...itemGroup.children].forEach(c => {
      if (c.userData.isArrayClone) return;
      if (!currentUids.has(c.userData.uid)) itemGroup.remove(c);
    });

    // Add new product items
    itemsRef.current = sceneItems; // update ref before spawn so color/rotY are available
    ensureImages([...usedImageIds(sceneItems)]).then(() => eng.gfx?.refresh());
    sceneItems.forEach((item, idx) => {
      if (item.isArrayClone) return;
      if (wallTypes.has(item.type)) return; // handled above
      if (itemGroup.children.find(c=>c.userData.uid===item.uid)) return;
      let x, z;
      if (pendingPositions.has(item.uid)) {
        const pos = pendingPositions.get(item.uid);
        x = pos.x; z = pos.z;
        pendingPositions.delete(item.uid);
      } else if (item.x != null && item.z != null) {
        x = item.x; z = item.z;
      } else {
        const col = idx%5, row = Math.floor(idx/5);
        x = (col-2)*3; z = -row*3;
      }
      const cont = spawnContainer(item.modelId, item.uid, x, z, item.y || 0);
      // A Repeat row is saved as the source (count 1) plus its clone items: rebuild the clones once the model is loaded.
      // The clone items keep their graphics, so applyArray carries them over without refitting.
      const rowCount = Math.max(item.count || 1, 1 + sceneItems.filter(i => i.isArrayClone && i.arrayParent === item.uid && !(i.arrayRow > 0)).length), rowsN = item.rows || 1;
      if (rowCount > 1 || rowsN > 1) {
        eng.whenLoaded(cont).then(() => {
          if (!itemGroup.children.includes(cont)) return;
          eng.applyArray?.(item.uid, rowCount, item.arrayGap ?? 0, rowsN);
        });
      }
    });
  }, [sceneItems, config._catalogFlat]);

  return (
    <>
      <canvas
        ref={canvasRef}
        data-design-canvas=""
        tabIndex={0}
        role="group"
        aria-roledescription="3D design area"
        aria-label="3D design area. Press N or P to select the next or previous product, M for its options, arrow keys to move it, Delete to remove it."
        style={{ display:'block', width:'100%', height:'100%', position:'absolute', inset:0 }}
      />
      <div ref={gfxLayerRef} style={{ position:'absolute', inset:0, pointerEvents:'none', overflow:'hidden' }} />
      <div ref={liveRef} role="status" aria-live="polite"
        style={{ position:'absolute', width:1, height:1, overflow:'hidden', clip:'rect(0,0,0,0)', whiteSpace:'nowrap' }} />
    </>
  );
}



























