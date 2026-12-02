// The shader: patched into the fabric's existing `paint_color` material, so a graphic needs no UVs.
// It projects the image from "strip" coordinates: `sx` along the unrolled strip of faces, and world height `y`.
import * as THREE from 'three';
import { EMISSIVE_MAT } from './common.js';

export const matU = new WeakMap();                    // material -> its uniforms (never in userData: clone() would JSON-copy them)
export const matCenter = new WeakMap();               // material -> fabric centre in container space (tells the outer half of a thick fabric)
export const blankTex = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
})();

const VERTEX_DECLARATIONS = 'uniform mat4 uMeshToCont;\nvarying vec3 vGfxPos;\nvarying vec3 vGfxN;';
const VERTEX_BODY = 'vGfxPos = (uMeshToCont * vec4(transformed, 1.0)).xyz;\nvGfxN = mat3(uMeshToCont) * objectNormal;';

const FRAGMENT_DECLARATIONS = `varying vec3 vGfxPos;
varying vec3 vGfxN;
uniform sampler2D uGfx;
uniform float uHas, uOpacity, uReveal, uStripW, uS0, uHalfW, uMid;
uniform vec2 uCenter, uSize;
uniform vec3 uN, uAxis, uCenterP, uUp;
uniform float uVOff, uRot, uGlow;
uniform vec3 uBoxMin, uBoxMax, uEdge;
uniform float uDbg;`;

const FRAGMENT_BODY = `vec3 gfxCol = vec3(0.0); float gfxA = 0.0;
{
  vec3 gn = normalize(vGfxN);
  float onFace = step(0.5, dot(gn, uN));
  float along = dot(vGfxPos - uCenterP, uAxis);
  // the thickness of the fabric (its end faces) on the outer half of the panel: continue the graphic's edge over it
  float isCap = step(0.7, abs(dot(gn, uAxis))) * step(0.0, dot(vGfxPos, uN) - uMid);
  onFace = max(onFace, isCap);
  float sx = uS0 + uHalfW + mix(along, clamp(along, -uHalfW + 0.0005, uHalfW - 0.0005), isCap);
  vec2 gUv = (vec2(sx, dot(vGfxPos, uUp) + uVOff) - uCenter) / uSize + 0.5;     // world height on walls, world position along the face's up on a canopy
  vec2 ins = step(vec2(0.0), gUv) * step(gUv, vec2(1.0));
  float wv = sx / uStripW;
  float k = clamp((uReveal * 1.3 - wv) / 0.3, 0.0, 1.0);
  vec2 d = gUv - 0.5;                                                               // quarter turns, clockwise: sample the image turned back
  vec2 tUv = uRot < 0.5 ? gUv : uRot < 1.5 ? vec2(0.5 - d.y, 0.5 + d.x) : uRot < 2.5 ? vec2(0.5 - d.x, 0.5 - d.y) : vec2(0.5 + d.y, 0.5 - d.x);
  vec4 g = texture2D(uGfx, tUv);
  float a = g.a * ins.x * ins.y * onFace * k * uOpacity * uHas;
  gfxCol = g.rgb; gfxA = a;
  vec3 col = mix(diffuseColor.rgb, g.rgb, a);
  float sweep = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.12, 1.0, k)) * onFace * uHas;
  col += vec3(1.0, 0.84, 0.5) * sweep * 0.3 * step(uReveal, 0.995);
  diffuseColor.rgb = col;
}`;

// A lit fabric (a lightbox) shows the image as light, not just as colour: the image replaces its glow where it covers it.
const FRAGMENT_EMISSIVE = 'totalEmissiveRadiance = mix(totalEmissiveRadiance, gfxCol * uGlow, gfxA * step(0.5, uGlow));';
// ...and it is shown exactly as uploaded: after tone mapping the lit pixels go back to the image's own colour, because ACES washed light saturated colours out.
// A lit fabric is lit from its edges: a soft band along them goes a little lighter and the middle a little deeper.
// The band is measured from the box of the face (`uBoxMin`/`uBoxMax`, container space) along its two in-plane axes.
export const EDGE_WIDTH = 0.14;                       // of the face's shorter side
export const EDGE_LIGHT = 0.32;                       // how far the band goes toward white
export const CENTER_DARK = 0.03;                      // how much the middle is deepened
const DBG = (() => { try { return new URLSearchParams(window.location.search).get('litdebug') === '1' ? 1 : 0; } catch (e) { return 0; } })();
// ?edge=width,light,dark overrides them (to tune on a real screen): ?edge=0.2,0.6,0.05
const EDGE = (() => { try { const q = new URLSearchParams(window.location.search).get('edge'); const v = q && q.split(',').map(Number); if (v && v.length === 3 && v.every(Number.isFinite)) return v; } catch (e) { /* no window */ } return [EDGE_WIDTH, EDGE_LIGHT, CENTER_DARK]; })();
const FRAGMENT_EXACT = `#include <colorspace_fragment>
float hasLight = step(0.001, max(emissive.r, max(emissive.g, emissive.b)));       // a lit fabric shows its image, or else its own colour, exactly
  gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(mix(emissive, gfxCol, gfxA), 1.0)).rgb, step(0.5, uGlow) * max(gfxA, hasLight));
{
  vec3 bs = uBoxMax - uBoxMin, inPlane = step(vec3(0.03), bs);
  vec3 dd = mix(vec3(1e9), min(vGfxPos - uBoxMin, uBoxMax - vGfxPos), inPlane), sz = mix(vec3(1e9), bs, inPlane);
  float w = min(sz.x, min(sz.y, sz.z)) * uEdge.x;
  float edge = 1.0 - smoothstep(0.0, w, min(dd.x, min(dd.y, dd.z))); edge *= edge;
  float lit = step(0.5, uGlow) * step(uBoxMin.x, uBoxMax.x);
  gl_FragColor.rgb = mix(gl_FragColor.rgb * (1.0 - uEdge.z * (1.0 - edge)), vec3(1.0), uEdge.y * edge) * lit + gl_FragColor.rgb * (1.0 - lit);
  if (uDbg > 0.5 && uGlow > 0.5) {                                                    // ?litdebug=1: control colours by height, to see what this GPU computes
    float yy = vGfxPos.y;
    if (yy < 0.6) gl_FragColor.rgb = vec3(1.0, 0.0, 1.0);                             // magenta: this block runs
    else if (yy < 1.2) gl_FragColor.rgb = vec3(gfxA);                                 // grey: how much image covers (white = all)
    else if (yy < 1.8) gl_FragColor.rgb = vec3(edge);                                 // grey: the edge band (white at the border)
    else gl_FragColor.rgb = vec3(uGlow > 0.5 ? 1.0 : 0.0, lit, hasLight);             // R: glow on · G: box valid · B: has emissive colour
  }
}`;

/** Make the box of a lit face known to its shader (several meshes can share a material: the box grows). */
export function growBox(mat, box) {
  const u = matU.get(mat); if (!u) return;
  u.uBoxMin.value.min(box.min); u.uBoxMax.value.max(box.max);
}
export const LIT_GLOW = 0.9;

/** Add the graphic to a fabric material. `meshToCont` takes mesh space to the container's. */
export function patchMaterial(mat, meshToCont) {
  const u = {
    uGfx: { value: blankTex }, uHas: { value: 0 }, uOpacity: { value: 1 }, uReveal: { value: 1 }, uStripW: { value: 1 },
    uCenter: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(1, 1) },
    uS0: { value: 0 }, uHalfW: { value: 0.5 }, uMid: { value: -1e9 },
    uUp: { value: new THREE.Vector3(0, 1, 0) }, uVOff: { value: 0 }, uRot: { value: 0 }, uGlow: { value: mat.name === EMISSIVE_MAT ? LIT_GLOW : 0 }, uN: { value: new THREE.Vector3(0, 0, 1) }, uAxis: { value: new THREE.Vector3(1, 0, 0) }, uCenterP: { value: new THREE.Vector3() },
    uMeshToCont: { value: meshToCont }, uBoxMin: { value: new THREE.Vector3(1e9, 1e9, 1e9) }, uBoxMax: { value: new THREE.Vector3(-1e9, -1e9, -1e9) }, uEdge: { value: new THREE.Vector3(...EDGE) }, uDbg: { value: DBG },
  };
  matU.set(mat, u);
  mat.customProgramCacheKey = () => 'moduluxe-panel-gfx11';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLARATIONS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAGMENT_BODY}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_EMISSIVE}`)
      .replace('#include <colorspace_fragment>', FRAGMENT_EXACT);
  };
  mat.needsUpdate = true;
}
