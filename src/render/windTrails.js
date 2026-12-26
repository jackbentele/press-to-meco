// Wind you can see: thin cream brush strokes drifting through the air downwind, the way a poster
// paints the breeze. Each one is carried by the sim's own wind at its spot (wind.sample, the same
// breeze the boats sail in), so they show where it's coming from and how hard: in a puff there
// are more of them and they hurry; in a lull or in another boat's dirty air they thin out and
// dawdle. Now and then one loops over itself before it fades.
//
// All of them are one ribbon mesh, rebuilt on the CPU each frame (a few hundred points), facing
// the camera and kept a steady width on screen, so they read from the chase view and from the
// top-down one alike.

import * as THREE from 'three';
import { KN } from '../sim/wind.js';

const N = 40;          // trails at most
const M = 40;          // points along each
const PUSH = 1 / 26;   // seconds between points: a stroke is about 1.5 s of travel long
const DRIFT = 0.75;    // they drift at this share of the true wind (full speed looks frantic)
const RAD = Math.PI / 180;

const vert = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha;
  vec4 mvPosition = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const frag = /* glsl */ `
uniform vec3 cTrail;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  if (vAlpha < 0.02) discard;
  gl_FragColor = vec4(cTrail, vAlpha);
  #include <fog_fragment>
}
`;

// wind: the sim's wind. scale: the boat's camera scale (boatMesh.js dims.camera): a small boat's
// trails fly lower and closer, round its shorter mast.
export function createWindTrails({ P, wind, scale = 1, seed = 1 }) {
  let s = (seed * 9301 + 49297) % 233280;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const reach = 40 + 110 * scale, hMin = 2 + 2 * scale, hMax = 6 + 18 * scale;

  const verts = N * M * 2;
  const pos = new Float32Array(verts * 3), alpha = new Float32Array(verts);
  const idx = [];
  for (let n = 0; n < N; n++) for (let k = 0; k < M - 1; k++) {
    const a = (n * M + k) * 2, b = a + 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { cTrail: { value: P.foam.clone().lerp(new THREE.Color(1, 1, 1), 0.35) } }]),
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;

  // A trail: its head (sim x, y and height), age and life, and the points it has laid.
  const trails = Array.from({ length: N }, () => ({ alive: false, hist: new Float32Array(M * 3), n: 0 }));
  let spawnAcc = 0;

  function spawn(t, fx, fy) {
    const tr = trails.find(q => !q.alive);
    if (!tr) return;
    // Somewhere round the boat, more often upwind of it, so they drift through the view.
    const w = wind.sample(fx, fy, t);
    const up = (w.twd + (rnd() - 0.5) * 220) * RAD;
    const d = reach * (0.08 + 0.92 * rnd());   // as many close by as far off
    tr.x = fx + Math.sin(up) * d;
    tr.y = fy + Math.cos(up) * d;
    tr.h = hMin + Math.pow(rnd(), 0.8) * (hMax - hMin);   // round the rig and up into the sky
    tr.age = 0;
    tr.life = 2.4 + rnd() * 1.8;
    tr.phase = rnd() * 6.28;
    tr.sway = 0.9 + rnd() * 1.2;
    tr.curlAt = rnd() < 0.45 ? 0.5 + rnd() * (tr.life - 1.6) : -1;   // about half of them loop once
    tr.curlDur = 0.65 + rnd() * 0.3;
    tr.curlR = (0.6 + rnd() * 0.6) * (0.5 + 0.5 * scale);
    tr.n = 0;
    tr.push = 0;
    tr.alive = true;
  }

  const cam = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  const tan = new THREE.Vector3(), toCam = new THREE.Vector3(), side = new THREE.Vector3();

  // dt: frame seconds; t: sim time; camera; focus: the boat followed ({ x, y } sim coordinates).
  // running: false on a paused or held clock (nothing drifts, nothing spawns).
  function update(dt, t, camera, focus, running = true) {
    camera.getWorldPosition(cam);
    if (running) {
      // How many there should be follows the breeze where you are: few in light air, lots when fresh.
      const here = wind.sample(focus.x, focus.y, t);
      const want = Math.round(N * Math.min(1, Math.max(0.25, (here.tws - 3) / 14)));
      const alive = trails.reduce((c, q) => c + (q.alive ? 1 : 0), 0);
      spawnAcc += dt * want / 3.2;
      while (spawnAcc >= 1) { spawnAcc -= 1; if (alive < want) spawn(t, focus.x, focus.y); }

      for (const tr of trails) {
        if (!tr.alive) continue;
        tr.age += dt;
        if (tr.age > tr.life + M * PUSH) { tr.alive = false; continue; }
        // Carried by the breeze at its spot, swaying a little across it.
        const w = wind.sample(tr.x, tr.y, t);
        const dir = (w.twd + 180) * RAD, v = w.tws * KN * DRIFT;
        const sway = Math.sin(tr.age * 1.7 + tr.phase) * tr.sway;
        tr.x += (Math.sin(dir) * v + Math.cos(dir) * sway) * dt;
        tr.y += (Math.cos(dir) * v - Math.sin(dir) * sway) * dt;
        tr.h += Math.sin(tr.age * 1.3 + tr.phase) * 0.6 * dt;
        tr.dir = dir;
        // The head lays points while it lives; then the tail runs out after it.
        tr.push += dt;
        if (tr.age <= tr.life && tr.push >= PUSH) {
          tr.push = 0;
          // A loop: a circle in the upright plane along the wind, quicker than the drift, so the
          // stroke curls over itself.
          let ox = 0, oy = 0, oh = 0;
          if (tr.curlAt >= 0 && tr.age > tr.curlAt && tr.age < tr.curlAt + tr.curlDur) {
            const th = 2 * Math.PI * (tr.age - tr.curlAt) / tr.curlDur;
            const along = -Math.sin(th) * tr.curlR;
            ox = Math.sin(dir) * along; oy = Math.cos(dir) * along; oh = (1 - Math.cos(th)) * tr.curlR;
          }
          tr.hist.copyWithin(3, 0, (M - 1) * 3);
          tr.hist[0] = tr.x + ox; tr.hist[1] = tr.h + oh; tr.hist[2] = -(tr.y + oy);
          tr.n = Math.min(M, tr.n + 1);
        } else if (tr.age > tr.life && tr.push >= PUSH) {
          tr.push = 0;
          tr.n = Math.max(0, tr.n - 1);   // the tail catches up with the head
        }
      }
    }

    // The ribbon: each trail tapers at both ends, fades in and out with its life, and is kept
    // about the same width on screen however far it is.
    let o = 0;
    for (let n = 0; n < N; n++) {
      const tr = trails[n];
      const base = n * M * 2;
      const fade = !tr.alive ? 0 : Math.min(1, tr.age / 0.4) * Math.min(1, Math.max(0, (tr.life + M * PUSH - tr.age) / 0.9));
      for (let k = 0; k < M; k++) {
        const i = (base + k * 2) * 3;
        const kk = Math.min(k, Math.max(0, tr.n - 1));
        p.set(tr.hist[kk * 3], tr.hist[kk * 3 + 1], tr.hist[kk * 3 + 2]);
        const k2 = Math.min(kk + 1, Math.max(0, tr.n - 1)), k0 = Math.max(kk - 1, 0);
        q.set(tr.hist[k2 * 3], tr.hist[k2 * 3 + 1], tr.hist[k2 * 3 + 2]);
        tan.set(tr.hist[k0 * 3], tr.hist[k0 * 3 + 1], tr.hist[k0 * 3 + 2]).sub(q);
        if (tan.lengthSq() < 1e-8) tan.set(1, 0, 0);
        toCam.subVectors(cam, p);
        const dist = toCam.length();
        side.crossVectors(tan, toCam).normalize();
        const u = tr.n > 1 ? kk / (tr.n - 1) : 0;
        const taper = Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04));
        const w = Math.max(0.06, dist * 0.0032) * taper;
        pos[i] = p.x + side.x * w; pos[i + 1] = p.y + side.y * w; pos[i + 2] = p.z + side.z * w;
        pos[i + 3] = p.x - side.x * w; pos[i + 4] = p.y - side.y * w; pos[i + 5] = p.z - side.z * w;
        const a = tr.n > 2 && k < tr.n ? 0.92 * fade * Math.pow(taper, 0.4) : 0;
        alpha[base + k * 2] = a; alpha[base + k * 2 + 1] = a;
      }
      o++;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  }

  return { mesh, update };
}
