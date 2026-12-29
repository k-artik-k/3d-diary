// Zero-blur physical ink-absorption, diegetic damp-paper thinking pulse,
// and organic ink-emergence shader patched cleanly into MeshStandardMaterial.

import * as THREE from 'three';

const PAPER_FIBER_GLSL = /* glsl */ `
float pal_hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float pal_noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(pal_hash(i + vec2(0.0, 0.0)), pal_hash(i + vec2(1.0, 0.0)), u.x),
    mix(pal_hash(i + vec2(0.0, 1.0)), pal_hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float pal_fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * pal_noise(p);
    p = rot * p * 2.06;
    a *= 0.5;
  }
  return v;
}
`;

export function createParchmentInkMaterial({
  baseMap,
  roughMap = null,
  normalMap = null,
  userInkTex = null,
  replyInkTex = null,
}) {
  const mat = new THREE.MeshStandardMaterial({
    map: baseMap,
    roughnessMap: roughMap,
    normalMap: normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.92,
    metalness: 0.0,
  });

  const uniforms = {
    uUserInk: { value: userInkTex },
    uReplyInk: { value: replyInkTex },
    uFade: { value: 0.0 },         // 0 = sharp fresh ink, 1 = absorbed cleanly into pulp
    uReplyReveal: { value: 0.0 },  // 0 = hidden beneath fibers, 1 = fully emerged
    uThinkPulse: { value: 0.0 },   // 0..1 diegetic damp-paper breathing shadow while waiting for AI
    uTime: { value: 0.0 },
    uSeed: { value: 1.7 },
  };

  mat.userData.palUniforms = uniforms;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPalUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
         vPalUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPalUv;
         uniform sampler2D uUserInk;
         uniform sampler2D uReplyInk;
         uniform float uFade;
         uniform float uReplyReveal;
         uniform float uThinkPulse;
         uniform float uTime;
         uniform float uSeed;
         ${PAPER_FIBER_GLSL}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec2 pUv = vPalUv;
         float coarseFiber = pal_fbm(pUv * vec2(18.0, 26.0) + vec2(uSeed * 5.7, uSeed * 3.3));
         float fineFiber = pal_fbm(pUv * vec2(72.0, 96.0) + vec2(-uSeed * 2.1, uSeed * 6.9));
         float paperDepth = clamp(0.58 * coarseFiber + 0.42 * fineFiber, 0.0, 1.0);

         // --- 0. DIEGETIC WAITING PULSE (subtle damp shadow gathering under first line, zero spinner!) ---
         if (uThinkPulse > 0.005) {
           float breathe = 0.55 + 0.45 * sin(uTime * 2.6);
           vec2 anchor = pUv - vec2(0.28, 0.24);
           float poolDist = length(anchor * vec2(1.9, 3.2)) + (paperDepth - 0.5) * 0.22;
           float dampSpot = exp(-poolDist * poolDist * 5.2) * breathe * uThinkPulse;
           vec3 dampTint = diffuseColor.rgb * vec3(0.62, 0.52, 0.44);
           diffuseColor.rgb = mix(diffuseColor.rgb, dampTint, clamp(dampSpot * 0.52, 0.0, 0.45));
         }

         // --- 1. USER INK ABSORPTION (zero blur — sinks straight down into cotton fibers!) ---
         if (uFade < 0.999) {
           vec4 uSample = texture2D(uUserInk, pUv);
           if (uSample.a > 0.004) {
             float rowBias = (1.0 - pUv.y) * 0.14;
             float localSink = clamp((uFade * 1.24) - rowBias * (1.0 - uFade * 0.35), 0.0, 1.2);
             float soak = smoothstep(0.0, 0.35, uFade);
             vec3 paperBrown = diffuseColor.rgb * vec3(0.42, 0.31, 0.22);
             vec3 absorbedCol = mix(uSample.rgb, paperBrown, soak * 0.72);
             float sinkBand = localSink * 1.06;
             float remain = smoothstep(sinkBand - 0.10, sinkBand + 0.06, paperDepth + 0.06);
             float poreGhost = (1.0 - remain) * smoothstep(sinkBand - 0.22, sinkBand - 0.05, paperDepth + 0.06) * (1.0 - smoothstep(0.76, 1.0, uFade));

             diffuseColor.rgb = mix(diffuseColor.rgb, paperBrown * 1.25, clamp(poreGhost * uSample.a * 0.32, 0.0, 0.34));
             diffuseColor.rgb = mix(diffuseColor.rgb, absorbedCol, clamp(uSample.a * remain, 0.0, 1.0));
           }
         }

         // --- 2. DIARY REPLY EMERGENCE (book producing ink upward straight from its fibers!) ---
         if (uReplyReveal > 0.001) {
           vec4 rSample = texture2D(uReplyInk, pUv);
           if (rSample.a > 0.004) {
             float lineOrder = clamp((pUv.y - 0.08) / 0.80, 0.0, 1.0);
             float xOrder = clamp((pUv.x - 0.08) / 0.84, 0.0, 1.0);
             float sweepPos = lineOrder * 0.86 + xOrder * 0.14;
             float waveFront = uReplyReveal * 1.22 - 0.08;
             float emergeMask = smoothstep(sweepPos + (paperDepth - 0.5) * 0.16 - 0.05, sweepPos + (paperDepth - 0.5) * 0.16 + 0.02, waveFront);
             float darkenToGall = smoothstep(sweepPos - 0.02, sweepPos + 0.12, waveFront);
             vec3 risingSepia = diffuseColor.rgb * vec3(0.32, 0.24, 0.18);
             vec3 finalInk = mix(risingSepia, rSample.rgb, darkenToGall);
             diffuseColor.rgb = mix(diffuseColor.rgb, finalInk, clamp(rSample.a * emergeMask, 0.0, 1.0));
           }
         }`
      );
  };

  mat.customProgramCacheKey = () => 'palimpsest-sharp-absorb-v3';
  return mat;
}
