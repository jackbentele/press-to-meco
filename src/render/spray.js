// Spray off the bow: when a boat is driving hard upwind in a breeze, every few seconds she slams
// into a wave and a sheet of white droplets bursts up off her windward bow and blows back across
// the deck and the crew. More breeze,
// more speed and more heel make more of it; off the wind, or sailing gently, there's none. All
// boats share one Points mesh of flat cream dabs.

import * as THREE from 'three';
import { KN } from '../sim/wind.js';

const PER = 46;          // drops per boat at most
const GRAV = 9.8;

const vert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha;
  vec4 mvPosition = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = max(1.5, aSize * uScale / max(0.5, -mvPosition.z));
  #include <fog_vertex>
}
`;
const frag = /* glsl */ `
uniform vec3 cSpray;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  vec2 d = gl_PointCoord - 0.5;
  if (dot(d, d) > 0.25 || vAlpha < 0.02) discard;
  gl_FragColor = vec4(cSpray, vAlpha);
  #include <fog_fragment>
}
`;

// boats: their meshes (boatMesh.js: root, heel, dims). Each boat's sim state comes in update().
// onBurst(i, strength): called as boat i throws a sheet of spray, so the sound can land with it.
export function createSpray({ P, boats, onBurst }) {
  const n = boats.length * PER;
  const pos = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
  const vel = new Float32Array(n * 3), age = new Float32Array(n).fill(9), life = new Float32Array(n).fill(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { cSpray: { value: P.foam.clone().lerp(new THREE.Color(1, 1, 1), 0.3) }, uScale: { value: 400 } }]),
    transparent: true, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;

  const next = boats.map((_, i) => 1 + i * 0.37);   // seconds to each boat's next slam
  let seed = 12345;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const local = new THREE.Vector3();

  function burst(i, b, sim, strength) {
    const { L, B } = b.dims, k = Math.sqrt(L / 24.5);
    const wwd = sim.awa >= 0 ? 1 : -1;           // wind over starboard: the starboard bow takes it
    const count = Math.round(PER * Math.min(1, strength) * (0.6 + 0.4 * rnd()));
    b.heel.updateWorldMatrix(true, false);
    const h = sim.hdg * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
    const v = sim.bsp * KN;
    // The apparent wind blows the drops aft and across the deck to leeward.
    const aw = Math.min(8, sim.aws * KN * 0.35);
    const awx = (-fx * 0.85 - rx * wwd * 0.5) * aw, awz = (-fz * 0.85 - rz * wwd * 0.5) * aw;
    for (let c = 0, j = i * PER; c < count && j < (i + 1) * PER; j++) {
      if (age[j] < life[j]) continue;
      c++;
      local.set(wwd * B * (0.25 + 0.15 * rnd()), 0.35 * k + 0.3 * rnd() * k, -L * (0.34 + 0.08 * rnd()));
      b.heel.localToWorld(local);
      pos[j * 3] = local.x; pos[j * 3 + 1] = local.y; pos[j * 3 + 2] = local.z;
      const out = (0.6 + 1.6 * rnd()) * (0.5 + 0.5 * k) * strength, up = (2.4 + 2.8 * rnd()) * Math.sqrt(k) * Math.min(1.3, strength);
      vel[j * 3] = fx * v * 0.6 + rx * wwd * out + awx * 0.5;
      vel[j * 3 + 1] = up;
      vel[j * 3 + 2] = fz * v * 0.6 + rz * wwd * out + awz * 0.5;
      age[j] = 0;
      life[j] = 0.7 + 0.6 * rnd();
      size[j] = (0.12 + 0.3 * rnd()) * (0.4 + 0.6 * k) * 2.2;
    }
  }

  // dt: frame seconds; sims: the boats' sim states (world.boats); camera and drawing height, for
  // the dabs' size on screen. running: false while the clock holds.
  function update(dt, sims, camera, heightPx, running = true) {
    mat.uniforms.uScale.value = heightPx * camera.projectionMatrix.elements[5] * 0.5;
    if (running) {
      boats.forEach((b, i) => {
        const sim = sims[i];
        if (!sim || sim.aws === undefined) return;
        // How hard she's driving into it: upwind, in a breeze, at speed, heeled.
        const upwind = Math.max(0, Math.cos(Math.abs(sim.awa) * Math.PI / 180));
        const breeze = Math.max(0, (sim.aws - 11) / 9);
        const drive = Math.min(1, sim.pct ?? 0) * Math.min(1, 0.4 + Math.abs(sim.heel) / 25);
        const strength = upwind * breeze * drive;
        next[i] -= dt;
        if (next[i] <= 0) {
          next[i] = 1.2 + rnd() * 2.6;
          if (strength > 0.08) { burst(i, b, sim, Math.min(1.4, strength * 1.6)); onBurst?.(i, Math.min(1.4, strength * 1.6)); }
        }
      });
      for (let j = 0; j < n; j++) {
        if (age[j] >= life[j]) continue;
        age[j] += dt;
        vel[j * 3 + 1] -= GRAV * dt;
        pos[j * 3] += vel[j * 3] * dt; pos[j * 3 + 1] += vel[j * 3 + 1] * dt; pos[j * 3 + 2] += vel[j * 3 + 2] * dt;
      }
    }
    for (let j = 0; j < n; j++) {
      const a = age[j] / life[j];
      alpha[j] = a >= 1 || pos[j * 3 + 1] < -0.2 ? 0 : 0.9 * Math.min(1, a * 6) * (1 - a * a);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  }

  return { mesh, update };
}
