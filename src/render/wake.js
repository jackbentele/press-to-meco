// A boat's wake: a ribbon of points dropped at the stern, spreading as they age, painted as a
// plume of foam flecks swept back like a feather, as in the style frames (a2_topdown, style_a_chase).
// The ribbon rides the same waves as the hull, re-sampled every frame.
//
// Ahead of the stern the ribbon carries on up the hull to the bow, so the plume starts as a bow
// wave: a curl of white at the stem that runs aft along the topsides as a torn band of foam,
// heavier to leeward as she heels. Behind the transom the water is churned white, solid for a
// boat length or so and then torn into clumps that shrink as they drift astern; flecks scatter
// round the clumps and out along the plume's edges. All of it fades out as the boat slows.
//
// The solid foam (the bow wave and the churn) is a threshold on noise fixed in the world, so its
// edges are torn like a loaded brush's and it erodes into islands instead of fading.
//
// The flecks sit on lattices fixed in the world, not in the ribbon, so foam stays where it was
// laid while the plume spreads over it, and a fleck never changes shape as its point ages. The
// ribbon only decides how much foam there is (by age and distance from the track) and which way
// the flecks lean.

import * as THREE from 'three';
import { heightAt } from './waves.js';
import { NOISE_GLSL } from './water.js';
import { HULL } from './boatMesh.js';

const LIFE = 24;        // seconds a wake point lasts
const SPREAD = 0.62;    // m/s the plume's edge moves out
const DROP = 0.25;      // seconds between points
const ARM = 0.62;       // the edge band starts this far out across the ribbon (share of its half-width)
const START = 2.3;      // half-width at the transom (m), so the plume leaves from its corners

const CHURN = 1.9;      // half-width of the churned water behind the transom (m); it doesn't spread

// The bow wave: at distances (m) forward of the stern, bow last, the hull's half-beam (m), how far
// the foam reaches out from the topsides (m) and how heavy it is (0..1), for the Cup boat. It is
// widest and solid just aft of the stem, where the bow throws it, and thins along the hull.
const HULL_PTS = [
  [0.7, 1.8, 0.7, 0.6], [5, 1.95, 0.8, 0.62], [10, 2.05, 0.95, 0.68], [15, 1.85, 1.3, 0.8], [19.5, 1.35, 1.9, 0.95],
  [21.2, 1.05, 2.2, 1.0], [22.6, 0.72, 2.0, 1.0], [23.6, 0.42, 1.3, 1.0], [HULL.L - 0.3, 0.2, 0.5, 0.95],
];

const vert = /* glsl */ `
attribute vec4 aInfo;   // age (s; -1 on the hull), side (-1..1), distance along the wake (m), speed (kn)
attribute vec2 aDir;    // the track's direction (world xz, toward the bow)
attribute vec2 aHull;   // on the hull: where the topsides are across the ribbon (0..1), how heavy the bow wave is
varying vec4 vInfo;
varying vec2 vDir;
varying vec2 vHull;
varying vec2 vWorld;
void main() {
  vInfo = aInfo;
  vDir = aDir;
  vHull = aHull;
  vWorld = position.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const frag = /* glsl */ `
uniform vec3 cFoam;
uniform float uLife;
uniform float uArm;
uniform vec3 uK;        // a small boat's scales against the Cup boat's: time, fleck size, density
uniform vec3 uGeo;      // half-width at the transom (m), how fast the plume's edge moves out (m/s), the churn's half-width (m)
varying vec4 vInfo;
varying vec2 vDir;
varying vec2 vHull;
varying vec2 vWorld;
${NOISE_GLSL}

// Noise for torn foam: big clumps, their ragged edges, and the tears in those. About 0.2 to 0.8.
float torn(vec2 p) { return 0.6 * vnoise(p) + 0.28 * vnoise(p * 2.9 + 7.3) + 0.12 * vnoise(p * 7.1 + 2.1); }

// One lattice of foam flecks, turned by ang in the world. A is the fleck's axis (world xz, unit),
// dens the share of cells that carry one, wid its width scale, fp metres per pixel. Each fleck is
// a short blunt-ended dab that fits inside its cell at any angle, with an edge one pixel soft.
// Once a fleck would be thinner than a pixel it fades to its average coverage.
float flecks(vec2 p, vec2 A, float cell, float ang, float seed, float dens, float wid, float fp) {
  float c = cos(ang), s = sin(ang);
  vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y) / cell;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec2 r = hash22(id + seed * 19.0);
  float on = step(hash12(id * 1.37 + seed * 3.1), dens);
  vec2 a = vec2(c * A.x + s * A.y, -s * A.x + c * A.y);
  vec2 d = f - (r - 0.5) * 0.2;
  float u = dot(d, a), v = dot(d, vec2(-a.y, a.x));
  float hl = mix(0.24, 0.38, r.x);
  float hw = mix(0.06, 0.11, r.y) * wid;
  float tx = clamp(abs(u) / hl, 0.0, 1.0);
  // a torn edge: the width wobbles along the stroke, so no two flecks are the same pill
  float w = hw * (1.0 - tx * tx * tx * tx) * (0.55 + 0.9 * vnoise(vec2(u * 9.0, r.y * 40.0 + seed)));
  float aa = fp / cell * 0.75;
  float ink = (1.0 - smoothstep(w - aa, w + aa, abs(v))) * (1.0 - smoothstep(hl - aa, hl + aa, abs(u)));
  float vis = 1.0 - smoothstep(hw * cell * 0.7, hw * cell * 2.6, fp);
  return mix(dens * hl * hw * 3.2, ink * on, vis);
}

void main() {
  vec2 p = vWorld;
  float hull = step(vInfo.x, -0.5);
  float sec = max(vInfo.x, 0.0);
  float age = sec * uK.x, side = abs(vInfo.y);
  float life = 1.0 - clamp(age / uLife, 0.0, 1.0);
  // A small boat is at full cry at five knots; the Cup boat is barely moving.
  float speed = smoothstep(1.0, uK.x > 1.5 ? 4.8 : 7.0, vInfo.w);
  float fp = max(length(dFdx(p)), length(dFdy(p)));
  float m = side * (uGeo.x + sec * uGeo.y);          // metres off the track

  // The bow wave: across the ribbon, b runs from the topsides (0) to the foam's outer reach (1).
  float b = clamp((side - vHull.x) / max(1.0 - vHull.x, 0.05), 0.0, 1.0);
  float band = hull * smoothstep(vHull.x - 0.04, vHull.x, side);
  float hs = band * (1.0 - b) * vHull.y * speed;
  // The churn: as wide as the hull however far the plume has spread, solid at the transom, then
  // a long tail of clumps.
  float fill = min(1.0, uK.z * 1.4);
  float cs = (1.0 - hull) * (1.0 - smoothstep(0.5, 1.0, m / uGeo.z))
    * max(exp(-age / 2.2), 0.64 * (1.0 - smoothstep(2.5, 14.0, age))) * fill;
  // Solid foam is wherever its strength beats the noise, so it tears and erodes at its edges.
  float cf = max(hs * 1.35 - torn(p * (1.25 / uK.y) + 11.0), cs * speed * 1.15 - 1.1 * torn(p * (0.55 / uK.y)));
  float caa = fwidth(cf) * 0.8 + 0.01;
  float solid = smoothstep(0.3 - caa, 0.3 + caa, cf);

  // How much loose foam: off the bow wave's outer edge, round the churn, in a band at the
  // plume's edge that lasts, and a filled middle that thins within seconds. All of it ragged,
  // from noise fixed in the world, so the plume breaks into clumps and holes.
  float rag = vnoise(p * 0.11 + 3.0) * 0.6 + vnoise(p * 0.37) * 0.4;
  float edge = smoothstep(uArm - 0.1, uArm + 0.1, side) * (1.0 - smoothstep(0.84, 1.0, side));
  float edgeD = (1.0 - hull) * 0.95 * pow(life, 1.3) * edge;
  float hullD = band * (1.0 - smoothstep(0.3, 1.0, b)) * vHull.y * 0.9;
  float midD = (1.0 - hull) * (1.0 - smoothstep(0.45, 0.85, side)) * (1.0 - smoothstep(3.0, 16.0, age));
  float nearD = min(1.0, cs * 1.7);
  float densK = mix(0.45, 1.2, rag) * speed * uK.z;
  float dens = max(max(edgeD, hullD), max(midD, nearD)) * densK;

  // The flecks lean outward and a little aft: a feather from above, flat dabs from the chase
  // camera. Small flecks near the camera, big ones that still read from the top-down view.
  vec2 T = dot(vDir, vDir) > 1e-8 ? normalize(vDir) : vec2(0.0, -1.0);   // a stopped boat drops points on top of each other
  vec2 Nout = vec2(-T.y, T.x) * (vInfo.y < 0.0 ? -1.0 : 1.0);
  // On the track itself the lean fades to straight aft, so a fleck that straddles it bends
  // instead of snapping into a cross.
  vec2 A = normalize(Nout * 0.8 * smoothstep(0.0, 0.35, side) - T * 0.6);
  float wid = mix(1.0, 0.7, 1.0 - life);
  float ink = flecks(p, A, 1.4 * uK.y, 0.0, 1.0, dens, wid, fp);
  ink = max(ink, flecks(p, A, 1.4 * uK.y, 0.79, 2.0, dens * 0.9, wid, fp));
  ink = max(ink, flecks(p, A, 3.2 * uK.y, 0.37, 3.0, dens * 0.85, wid, fp));
  ink = max(ink, flecks(p, A, 3.2 * uK.y, 1.21, 4.0, dens * 0.7, wid, fp));
  // From far off (the top-down view, the far wakes) bigger flecks take over along the plume's
  // edges, so it still reads as a white feather once the small ones are below a pixel. The
  // middle is left to the clumps: big flecks there lie along the track like a dashed line.
  float far = smoothstep(0.07, 0.2, fp);
  if (far > 0.0) {
    float fd = max(edgeD, hullD) * densK;
    ink = max(ink, far * flecks(p, A, 6.5, 0.6, 5.0, min(1.0, fd * 1.4), wid * 1.5, fp));
    ink = max(ink, far * flecks(p, A, 5.0, 1.4, 6.0, min(1.0, fd * 1.2), wid * 1.4, fp));
  }

  float a = max(ink, solid) * 0.94 * smoothstep(0.0, 0.08, life);
  if (a < 0.03) discard;
  gl_FragColor = vec4(cFoam, a);
}
`;

// dims: the boat's { L, B } (boatMesh.js dims), the Cup boat's by default. A smaller boat's wake
// is scaled to its hull: narrower, spreading slower (as its speed, about √ of its length), shorter
// lived, with smaller flecks and less of them.
export function createWake(P, dims = { L: HULL.L, B: HULL.B }) {
  const L = dims.L, B = dims.B;
  const kL = L / HULL.L, kB = B / HULL.B, kV = Math.sqrt(kL);
  const small = kL < 0.9;
  const hullPts = HULL_PTS.map(([d, hb, reach, heavy]) => [d * kL, hb * kB, reach * kB, heavy]);
  const start = START * kB, spread = SPREAD * kV, life = small ? LIFE * 0.7 : LIFE;
  const maxPts = Math.ceil(life / DROP) + 2;
  const n = maxPts + hullPts.length;
  const pos = new Float32Array(n * 2 * 3), info = new Float32Array(n * 2 * 4), dir = new Float32Array(n * 2 * 2), hul = new Float32Array(n * 2 * 2);
  const idx = [];
  for (let k = 0; k < n - 1; k++) {
    const a = k * 2, b = a + 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aHull', new THREE.BufferAttribute(hul, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    // uK: how much faster a small boat's churn and fill fade, how much smaller its flecks are, and
    // how much less foam it makes (1, 1, 1 for the Cup boat).
    uniforms: { cFoam: { value: P.foam }, uLife: { value: life }, uArm: { value: ARM },
      uGeo: { value: new THREE.Vector3(start, spread, CHURN * kB) },
      uK: { value: new THREE.Vector3(small ? 2.2 : 1, small ? 0.55 : 1, small ? 0.7 : 1) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const pts = [];          // newest first: { x, z, t, along, v }
  let lastDrop = -1e9;

  return {
    mesh,
    reset() { pts.length = 0; lastDrop = -1e9; },
    shift(dx, dz) { for (const p of pts) { p.x += dx; p.z += dz; } },
    // x, z: the stern in three.js world coordinates; t: sim time; boat: its view (simView.js),
    // for the heading and speed.
    update(x, z, t, waves, boat) {
      const v = boat.bsp;
      if (t - lastDrop >= DROP) {
        const prev = pts[0];
        const along = prev ? prev.along + Math.hypot(x - prev.x, z - prev.z) : 0;
        pts.unshift({ x, z, t, along, v });
        lastDrop = t;
        while (pts.length > n || (pts.length && t - pts[pts.length - 1].t > life)) pts.pop();
      }
      if (pts.length < 2) { geo.setDrawRange(0, 0); return; }

      // The ribbon, bow first: the hull points, the stern now, then the dropped points.
      const h = boat.hdg * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h);
      const along0 = pts[0].along + Math.hypot(x - pts[0].x, z - pts[0].z);
      const rib = [];
      // Heeled, she throws more of her bow wave to leeward and her waterline moves that way.
      const lean = Math.min(1, Math.abs(boat.heel ?? 0) / 20), lee = (boat.heel ?? 0) > 0 ? -1 : 1;
      for (let k = hullPts.length - 1; k >= 0; k--) {
        const [d, hb, reach, heavy] = hullPts[k];
        rib.push({ x: x + fx * d, z: z + fz * d, age: -1, half: hb + reach, along: along0 + d, v,
          inner: hb / (hb + reach), heavy, off: 0.16 * B * lean * lee * Math.min(1, d / (0.15 * L)) });
      }
      rib.push({ x, z, age: 0, half: start, along: along0, v });
      for (let k = 1; k < pts.length; k++) {
        const p = pts[k], age = t - p.t;
        rib.push({ x: p.x, z: p.z, age, half: start + age * spread, along: p.along, v: p.v });
      }

      for (let k = 0; k < rib.length; k++) {
        const p = rib[k];
        const q = rib[Math.min(k + 1, rib.length - 1)], r = rib[Math.max(k - 1, 0)];
        let dx = r.x - q.x, dz = r.z - q.z;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        for (let s = 0; s < 2; s++) {
          const sign = s === 0 ? -1 : 1;
          const out = p.half * sign + (p.off ?? 0);   // sign: -1 port, 1 starboard
          const vx = p.x - dz * out, vz = p.z + dx * out;
          const o = (k * 2 + s) * 3, o4 = (k * 2 + s) * 4, o2 = (k * 2 + s) * 2;
          pos[o] = vx; pos[o + 1] = heightAt(waves, vx, vz, t) + 0.05; pos[o + 2] = vz;
          info[o4] = p.age; info[o4 + 1] = sign; info[o4 + 2] = p.along; info[o4 + 3] = p.v;
          dir[o2] = dx; dir[o2 + 1] = dz;
          hul[o2] = p.inner ?? 0;
          hul[o2 + 1] = p.heavy === undefined ? 1 : p.heavy * (1 + lean * (sign === lee ? 0.2 : -0.25));
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aInfo.needsUpdate = true;
      geo.attributes.aDir.needsUpdate = true;
      geo.attributes.aHull.needsUpdate = true;
      geo.setDrawRange(0, (rib.length - 1) * 6);
    },
  };
}
