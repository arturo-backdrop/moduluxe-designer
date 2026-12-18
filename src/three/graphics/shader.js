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
uniform float uVOff, uRot, uGlow, uRevUp;
uniform float uLitGain;
uniform float uLed, uLedPitch, uLedDot, uLedGlow, uLedSeam;
uniform vec2 uLedCab;`;

const FRAGMENT_BODY = `vec3 gfxCol = vec3(0.0); float gfxA = 0.0;
{
  vec3 gn = normalize(vGfxN);
  float onFace = step(0.5, dot(gn, uN));
  float along = dot(vGfxPos - uCenterP, uAxis);
  // the thickness of the fabric (its end faces) on the outer half of the panel: continue the graphic's edge over it
  float isCap = step(0.7, abs(dot(gn, uAxis))) * step(0.0, dot(vGfxPos, uN) - uMid);
  onFace = max(onFace, isCap);
  float sx = uS0 + uHalfW + mix(along, clamp(along, -uHalfW + 0.0005, uHalfW - 0.0005), isCap);
  vec2 dm = vec2(sx, dot(vGfxPos, uUp) + uVOff) - uCenter;                         // world height on walls, world position along the face's up on a canopy
  float rc = cos(uRot), rs = sin(uRot);                                             // the image is turned clockwise by uRot: sample it turned back
  vec2 tUv = vec2(dm.x * rc - dm.y * rs, dm.x * rs + dm.y * rc) / uSize + 0.5;
  vec2 ins = step(vec2(0.0), tUv) * step(tUv, vec2(1.0));
  float wv = mix(sx / uStripW, tUv.y, uRevUp);                                   // the sweep runs along the strip, or (brand reveal) from the bottom of the image to the top
  float k = clamp((uReveal * 1.3 - wv) / 0.3, 0.0, 1.0);
  vec4 g = texture2D(uGfx, tUv);
  float a = g.a * ins.x * ins.y * onFace * k * uOpacity * uHas;
  gfxCol = g.rgb; gfxA = a;
  vec3 col = mix(diffuseColor.rgb, g.rgb, a);
  float sweep = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.12, 1.0, k)) * onFace * uHas;
  col += vec3(1.0, 0.84, 0.5) * sweep * 0.3 * step(uReveal, 0.995);
  diffuseColor.rgb = col;
}`;

// A lit fabric (a lightbox) is a light source, not a lit surface: its pixels show the image (or, with no image, the fabric's own colour) exactly,
// with no scene light added to it, and the material skips tone mapping (see `patchMaterial`), because ACES washed light saturated colours out.
export const LIT_EMISSIVE_INTENSITY = 4.0;               // = EM_INTENSITY in Viewport.jsx, which sets it on the lit materials
const FRAGMENT_EMISSIVE = `
  // brighter light source without clipping whites: scale the colour as a whole, capped so the largest channel stays <= 1 (keeps the hue)
  #define min_gain(c) ((c) * uLitGain / max(1.0, max((c).r, max((c).g, (c).b)) * uLitGain))
  vec3 ownCol = emissive / ${LIT_EMISSIVE_INTENSITY.toFixed(1)};                     // three hands the shader emissive x emissiveIntensity
  float hasLight = step(0.001, max(ownCol.r, max(ownCol.g, ownCol.b)));
  float litA = step(0.5, uGlow) * max(gfxA, hasLight);
  totalEmissiveRadiance = mix(totalEmissiveRadiance, min_gain(mix(ownCol, gfxCol, gfxA)), litA);
  diffuseColor.rgb *= 1.0 - litA;`;

// LED cabinet look (demo): the image is shown as a grid of round-ish pixels (pitch in metres), emitted as light, with a dark seam at
// the edge of each cabinet. Pure fragment maths on the existing patch: no textures, no per-frame cost. When the pixels get smaller than a
// screen pixel the grid fades into its average coverage, so it never moires.
const FRAGMENT_LED = `
  if (uLed > 0.5) {
    float front = step(0.5, normalize(vGfxN).z);
    vec2 q = vec2(vGfxPos.x + uLedCab.x * 0.5, vGfxPos.y) / uLedPitch;
    vec2 aa = fwidth(q) + 1e-4;
    vec2 d = abs(fract(q) - 0.5);
    float dotM = (1.0 - smoothstep(uLedDot - aa.x, uLedDot + aa.x, d.x)) * (1.0 - smoothstep(uLedDot - aa.y, uLedDot + aa.y, d.y));
    float avg = min(1.0, 4.0 * uLedDot * uLedDot);
    float mask = mix(dotM, avg, smoothstep(0.35, 0.9, max(aa.x, aa.y)));
    float edge = min(uLedCab.x * 0.5 - abs(vGfxPos.x), min(vGfxPos.y, uLedCab.y - vGfxPos.y));
    float seam = uLedSeam > 0.0 ? smoothstep(0.0, uLedSeam, edge) : 1.0;
    vec3 screen = mix(vec3(0.015), gfxCol, gfxA);                                         // no content: a dark, switched-off screen
    vec3 boosted = screen * uLedGlow;                                                     // brighter content without washing out: scale the colour down to 1.0 as a whole (keeps the hue)
    boosted /= max(1.0, max(boosted.r, max(boosted.g, boosted.b)));
    vec3 lit = boosted * mask * seam;                                                     // the gaps stay black, whatever the brightness
    totalEmissiveRadiance = mix(totalEmissiveRadiance, lit, front);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), front);
  }`;
const FRAGMENT_LED_OUT = '  outgoingLight = mix(outgoingLight, totalEmissiveRadiance, step(0.5, uLed) * step(0.5, normalize(vGfxN).z));   // a screen emits: no reflection of the scene lights\n#include <opaque_fragment>';
const FRAGMENT_LIT_OUT = '  outgoingLight = mix(outgoingLight, totalEmissiveRadiance, litA);   // no reflections of the scene lights on a light source\n#include <opaque_fragment>';
export const LIT_GLOW = 1;
export const LIT_LOOK = { gain: 2.0 };
const litMats = new Set();
export function setLitLook(look) { Object.assign(LIT_LOOK, look); litMats.forEach((m) => { const u = matU.get(m); if (u) u.uLitGain.value = LIT_LOOK.gain; }); }
/** Look of the LED cabinets. Change it at runtime with setLedLook(): every LED material follows. */
export const LED_LOOK = { pitch: 0.010, dot: 0.45, glow: 3.0, seam: 0, cabW: 0.48, cabH: 0.48 };
const ledMats = new Set();
export function setLedLook(look) {
  Object.assign(LED_LOOK, look);
  ledMats.forEach((m) => { const u = matU.get(m); if (!u) return;
    u.uLedPitch.value = LED_LOOK.pitch; u.uLedDot.value = LED_LOOK.dot; u.uLedGlow.value = LED_LOOK.glow; u.uLedSeam.value = LED_LOOK.seam; u.uLedCab.value.set(LED_LOOK.cabW, LED_LOOK.cabH); });
}
/** Turn a patched fabric material into an LED screen. */
export function markLed(mat) {
  const u = matU.get(mat); if (!u) return;
  u.uLed.value = 1; mat.toneMapped = false; ledMats.add(mat); mat.needsUpdate = true; setLedLook({});
}                            // only a flag: lit fabrics are the ones with uGlow on

/** Add the graphic to a fabric material. `meshToCont` takes mesh space to the container's. */
export function patchMaterial(mat, meshToCont) {
  const u = {
    uGfx: { value: blankTex }, uHas: { value: 0 }, uOpacity: { value: 1 }, uReveal: { value: 1 }, uStripW: { value: 1 },
    uCenter: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(1, 1) },
    uS0: { value: 0 }, uHalfW: { value: 0.5 }, uMid: { value: -1e9 },
    uUp: { value: new THREE.Vector3(0, 1, 0) }, uVOff: { value: 0 }, uRot: { value: 0 }, uRevUp: { value: 0 }, uLitGain: { value: LIT_LOOK.gain }, uGlow: { value: mat.name === EMISSIVE_MAT ? LIT_GLOW : 0 }, uN: { value: new THREE.Vector3(0, 0, 1) }, uAxis: { value: new THREE.Vector3(1, 0, 0) }, uCenterP: { value: new THREE.Vector3() },
    uMeshToCont: { value: meshToCont },
    uLed: { value: 0 }, uLedPitch: { value: LED_LOOK.pitch }, uLedDot: { value: LED_LOOK.dot }, uLedGlow: { value: LED_LOOK.glow }, uLedSeam: { value: LED_LOOK.seam }, uLedCab: { value: new THREE.Vector2(LED_LOOK.cabW, LED_LOOK.cabH) },
  };
  matU.set(mat, u);
  mat.customProgramCacheKey = () => 'moduluxe-panel-gfx18-led';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLARATIONS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAGMENT_BODY}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_EMISSIVE}${FRAGMENT_LED}`)
      .replace('#include <opaque_fragment>', FRAGMENT_LIT_OUT.replace('#include <opaque_fragment>', FRAGMENT_LED_OUT));
  };
  if (mat.name === EMISSIVE_MAT) { mat.toneMapped = false; litMats.add(mat); }   // a light source shows its colour as is
  mat.needsUpdate = true;
}
