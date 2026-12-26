// Flat cast shadows of the sails on the sea, as the posters paint them (docs/STYLE.md: single
// flat shapes in a darker band of the surface colour). Each sail's own geometry is squashed onto
// the swell along the sun's rays in the vertex shader, so a shadow bends, swings and flogs with
// its sail for free. They all share one tone and never double up where they overlap: the first
// to land on a pixel marks the stencil, and the rest skip that pixel.

import * as THREE from 'three';

const vert = /* glsl */ `
uniform vec3 uSun;
uniform float uTime;
uniform vec2 uWaveDir[4];
uniform float uWaveK[4];
uniform float uWaveA[4];
uniform float uWaveW[4];
varying float vDist;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 p = w.xyz - uSun * (w.y / uSun.y);          // down the sun's ray to sea level
  // then onto the swell there, which fades with distance exactly as the water's does
  float fade = 1.0 - smoothstep(450.0, 2000.0, length(p.xz - cameraPosition.xz));
  float h = 0.0;
  for (int i = 0; i < 4; i++) h += uWaveA[i] * sin(uWaveK[i] * dot(uWaveDir[i], p.xz) - uWaveW[i] * uTime);
  p.y = h * fade + 0.15;
  vDist = length(p.xz - cameraPosition.xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const frag = /* glsl */ `
uniform vec3 cShadow;
uniform float uAlpha;
varying float vDist;
void main() {
  gl_FragColor = vec4(cShadow, uAlpha * (1.0 - smoothstep(400.0, 3000.0, vDist)));
}
`;

// waves: from waves.js; sunDir: unit vector toward the sun (three.js axes).
export function createSailShadows({ P, waves, sunDir }) {
  const uniforms = {
    uSun: { value: sunDir },
    uTime: { value: 0 },
    uWaveDir: { value: waves.map(v => new THREE.Vector2(v.dir[0], v.dir[1])) },
    uWaveK: { value: waves.map(v => v.k) },
    uWaveA: { value: waves.map(v => v.amp) },
    uWaveW: { value: waves.map(v => v.w) },
    // Deeper than sea_gust, so a shadow still reads where it falls across dark gust strokes
    // (a2_topdown paints them as distinct navy shapes).
    cShadow: { value: P.sea_gust.clone().multiplyScalar(0.55) },
    uAlpha: { value: 0.62 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, uniforms,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  return {
    // A shadow for this sail mesh, as its child: it shares the sail's geometry, transform and
    // visibility (a lowered jib or a stowed kite casts nothing).
    cast(sail) {
      const shadow = new THREE.Mesh(sail.geometry, material);
      shadow.frustumCulled = false;   // the shadow lands well away from the sail's bounds
      shadow.renderOrder = 3;         // after the wakes, so foam in the shade is shaded too
      sail.add(shadow);
    },
    update(t) { uniforms.uTime.value = t; },
  };
}
