// A flat poster sky: warm sand at the horizon rising to pale blue-grey overhead. Flat cream cloud
// streaks come in low down only as the breeze freshens, and race by in a fresh one (docs/STYLE.md:
// clouds belong to the fresh preset, and light air is clear). Below the horizon it paints
// sea_haze, the same colour the far water fades to, so the edge of the water grid never shows.
// A venue can lay a fog bank on the horizon (src/venues.js bank): one flat cream shape with a
// lumpy top and a hazier foot, sitting behind the coast, out on the open water.

import * as THREE from 'three';
import { NOISE_GLSL } from './water.js';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;          // always on the far plane
}
`;

const frag = /* glsl */ `
uniform vec3 cHorizon;
uniform vec3 cHigh;
uniform vec3 cMid;
uniform vec3 cZenith;
uniform vec3 cSeaHaze;
uniform vec3 cCloud;
uniform float uCloud;
uniform vec2 uDrift;
uniform vec3 cBank;
uniform vec4 uBank;   // xy: the bank's centre as a horizontal unit vector (xz); z: half-width (rad); w: height (sky y)
varying vec3 vDir;

${NOISE_GLSL}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  if (d.y < 0.0) { gl_FragColor = vec4(cSeaHaze, 1.0); return; }
  float y = d.y;
  vec3 col = mix(cHorizon, cHigh, smoothstep(0.0, 0.07, y));
  col = mix(col, cMid, smoothstep(0.05, 0.2, y));
  col = mix(col, cZenith, smoothstep(0.16, 0.45, y));

  // Clouds live on a flat plane overhead, so perspective lays them into horizontal bands low down.
  vec2 cp = d.xz / max(y, 0.02) * 0.35 + uDrift;
  float n = fbm(cp * vec2(0.5, 1.4));
  float cut = mix(0.82, 0.6, uCloud);      // fbm rarely tops 0.8: a clear sky in light air
  float cover = smoothstep(cut, cut + 0.025, n) * smoothstep(0.012, 0.05, y) * (1.0 - smoothstep(0.22, 0.45, y));
  col = mix(col, cCloud, cover * 0.8);

  if (uBank.w > 0.0) {
    vec2 h = normalize(d.xz);
    float ang = atan(h.x * uBank.y - h.y * uBank.x, dot(h, uBank.xy));   // signed, from the centre
    float e = clamp(abs(ang) / uBank.z, 0.0, 1.0);
    float lump = 0.58 + 0.32 * vnoise(vec2(ang * 13.0, 4.7)) + 0.14 * vnoise(vec2(ang * 37.0, 9.1));   // billows a few degrees wide
    float top = uBank.w * sqrt(max(0.0, 1.0 - pow(e, 3.0))) * lump;
    float inBank = 1.0 - smoothstep(top - 0.0006, top + 0.0006, y);
    vec3 bank = mix(cBank, cSeaHaze, 0.45 * (1.0 - smoothstep(top * 0.32, top * 0.32 + 0.0008, y)));
    col = mix(col, bank, inBank);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// bank: { az (compass deg the bank is centred on), width (deg), height (deg), color? } or null.
export function createSky({ P, tws, bank = null }) {
  const bankAz = bank ? bank.az * Math.PI / 180 : 0;
  const uniforms = {
    cHorizon: { value: P.sky_horizon },
    cHigh: { value: P.sky_high },
    cMid: { value: P.sky_mid },
    cZenith: { value: P.sky_zenith },
    cSeaHaze: { value: P.sea_haze },
    cCloud: { value: P.foam.clone().lerp(new THREE.Color(1, 1, 1), 0.35) },
    uCloud: { value: THREE.MathUtils.smoothstep(tws, 8, 20) },
    uDrift: { value: new THREE.Vector2() },
    // Cooler than the warm horizon behind it, so it reads as fog and not as more sky. A venue can
    // set its own (San Francisco's is a thicker grey).
    cBank: { value: bank?.color ? new THREE.Color(bank.color) : P.sail_shade.clone().lerp(new THREE.Color(1, 1, 1), 0.5) },
    uBank: {
      value: bank
        ? new THREE.Vector4(Math.sin(bankAz), -Math.cos(bankAz), bank.width / 2 * Math.PI / 180, Math.sin(bank.height * Math.PI / 180))
        : new THREE.Vector4(0, -1, 1, 0),
    },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, uniforms,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  const drift = 0.004 * Math.max(0.5, tws / 12);   // the clouds run faster in more wind
  return {
    mesh,
    update(camera, t, downwind) {
      mesh.position.copy(camera.position);
      uniforms.uDrift.value.set(downwind.x * t * drift, downwind.y * t * drift);
    },
  };
}

// Sun direction (pointing at the sun) from compass azimuth and elevation, in three.js axes.
export function sunVector(azDeg, elDeg) {
  const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
