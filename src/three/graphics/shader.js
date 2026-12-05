// The shader: patched into the fabric's existing `paint_color` material, so a graphic needs no UVs.
// It projects the image from "strip" coordinates: `sx` along the unrolled strip of faces, and world height `y`.
import * as THREE from 'three';
import { EMISSIVE_MAT } from './common.js';
import { LOGO_RADIUS } from './logo.js';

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
uniform sampler2D uLogo;
uniform vec4 uLogoRect, uLogoIn;                                                    // the black plate and the logo on it: x0, y0, x1, y1 in strip coordinates (sx, height)
uniform float uLogoOn;
// the graphic's uv at a point of the strip
vec2 gfxUv(vec2 p) {
  vec2 dm = p - uCenter; float rc = cos(uRot), rs = sin(uRot);
  return vec2(dm.x * rc - dm.y * rs, dm.x * rs + dm.y * rc) / uSize + 0.5;
}`;

const FRAGMENT_BODY = `vec3 gfxCol = vec3(0.0); float gfxA = 0.0;
{
  vec3 gn = normalize(vGfxN);
  float onFace = step(0.5, dot(gn, uN));
  float along = dot(vGfxPos - uCenterP, uAxis);
  // the thickness of the fabric (its end faces) on the outer half of the panel: continue the graphic's edge over it
  float isCap = step(0.7, abs(dot(gn, uAxis))) * step(0.0, dot(vGfxPos, uN) - uMid);
  onFace = max(onFace, isCap);
  float sx = uS0 + uHalfW + mix(along, clamp(along, -uHalfW + 0.0005, uHalfW - 0.0005), isCap);
  vec2 sp = vec2(sx, dot(vGfxPos, uUp) + uVOff);                                   // world height on walls, world position along the face's up on a canopy
  vec2 tUv = gfxUv(sp);                                                             // the image is turned clockwise by uRot: sampled turned back
  vec2 ins = step(vec2(0.0), tUv) * step(tUv, vec2(1.0));
  float wv = sx / uStripW;
  float k = clamp((uReveal * 1.3 - wv) / 0.3, 0.0, 1.0);
  vec4 g = texture2D(uGfx, tUv);
  float a = g.a * ins.x * ins.y * onFace * k * uOpacity * uHas;
  gfxCol = g.rgb; gfxA = a;
  vec3 col = mix(diffuseColor.rgb, g.rgb, a);
  // the backdrop.com logo in the bottom-right corner of the face (on the face itself, not on the fabric's edge)
  vec2 lUv = (sp - uLogoIn.xy) / (uLogoIn.zw - uLogoIn.xy);
  vec2 pHalf = (uLogoRect.zw - uLogoRect.xy) * 0.5, pq = abs(sp - (uLogoRect.xy + uLogoRect.zw) * 0.5);
  float pr = pHalf.y * ${(2 * LOGO_RADIUS).toFixed(3)};                               // rounded corners: distance to a rounded box
  vec2 pd = pq - pHalf + pr;
  float pDist = length(max(pd, 0.0)) + min(max(pd.x, pd.y), 0.0) - pr;
  float pAa = max(fwidth(pDist), 1e-5);
  float inPlate = uLogoOn * uHas * step(0.5, dot(gn, uN)) * (1.0 - smoothstep(-pAa, pAa, pDist));
  vec4 lg = texture2D(uLogo, clamp(lUv, 0.0, 1.0)) * step(0.0, lUv.x) * step(0.0, lUv.y) * step(lUv.x, 1.0) * step(lUv.y, 1.0);   // read outside the branch (mipmaps need it)
  if (inPlate > 0.001) {
    vec3 lc = mix(vec3(0.0), lg.rgb, lg.a);                                         // white logo on black
    float la = k * uOpacity * inPlate;
    col = mix(col, lc, la);
    float oa = a + la * (1.0 - a);                                                  // the plate over the graphic, for a lightbox's light
    gfxCol = (gfxCol * a * (1.0 - la) + lc * la) / max(oa, 1e-4); gfxA = oa;
  }
  float sweep = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.12, 1.0, k)) * onFace * uHas;
  col += vec3(1.0, 0.84, 0.5) * sweep * 0.3 * step(uReveal, 0.995);
  diffuseColor.rgb = col;
}`;

// A lit fabric (a lightbox) is a light source, not a lit surface: its pixels show the image (or, with no image, the fabric's own colour) exactly,
// with no scene light added to it, and the material skips tone mapping (see `patchMaterial`), because ACES washed light saturated colours out.
export const LIT_EMISSIVE_INTENSITY = 4.0;               // = EM_INTENSITY in Viewport.jsx, which sets it on the lit materials
const FRAGMENT_EMISSIVE = `
  vec3 ownCol = emissive / ${LIT_EMISSIVE_INTENSITY.toFixed(1)};                     // three hands the shader emissive x emissiveIntensity
  float hasLight = step(0.001, max(ownCol.r, max(ownCol.g, ownCol.b)));
  float litA = step(0.5, uGlow) * max(gfxA, hasLight);
  totalEmissiveRadiance = mix(totalEmissiveRadiance, mix(ownCol, gfxCol, gfxA), litA);
  diffuseColor.rgb *= 1.0 - litA;`;
const FRAGMENT_LIT_OUT = '  outgoingLight = mix(outgoingLight, totalEmissiveRadiance, litA);   // no reflections of the scene lights on a light source\n#include <opaque_fragment>';
export const LIT_GLOW = 1;                            // only a flag: lit fabrics are the ones with uGlow on

/** Add the graphic to a fabric material. `meshToCont` takes mesh space to the container's. */
export function patchMaterial(mat, meshToCont) {
  const u = {
    uGfx: { value: blankTex }, uHas: { value: 0 }, uOpacity: { value: 1 }, uReveal: { value: 1 }, uStripW: { value: 1 },
    uCenter: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(1, 1) },
    uS0: { value: 0 }, uHalfW: { value: 0.5 }, uMid: { value: -1e9 },
    uUp: { value: new THREE.Vector3(0, 1, 0) }, uVOff: { value: 0 }, uRot: { value: 0 }, uGlow: { value: mat.name === EMISSIVE_MAT ? LIT_GLOW : 0 }, uN: { value: new THREE.Vector3(0, 0, 1) }, uAxis: { value: new THREE.Vector3(1, 0, 0) }, uCenterP: { value: new THREE.Vector3() },
    uMeshToCont: { value: meshToCont },
    uLogo: { value: blankTex }, uLogoRect: { value: new THREE.Vector4(0, 0, -1, -1) }, uLogoIn: { value: new THREE.Vector4(0, 0, -1, -1) }, uLogoOn: { value: 0 },
  };
  matU.set(mat, u);
  mat.customProgramCacheKey = () => 'moduluxe-panel-gfx18';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLARATIONS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAGMENT_BODY}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_EMISSIVE}`)
      .replace('#include <opaque_fragment>', FRAGMENT_LIT_OUT);
  };
  if (mat.name === EMISSIVE_MAT) mat.toneMapped = false;   // a light source shows its colour as is
  mat.needsUpdate = true;
}
