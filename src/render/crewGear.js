// Crew, deck gear, lifelines and telltales for the yacht. The aim is the onboard view in
// gen/out/style_round2/a2_onboard.png: a helmsman from behind with his hands on a big wheel,
// capped crew along the rail and at the grinders, a cockpit, winches, thin dark lifelines, and
// red and green yarns on the jib luff. Every figure is a few capsules merged into one
// vertex-coloured geometry, so a whole crew costs a couple of draw calls.
//
// Figures face -Z (forward) unless posed otherwise; the origin is where they sit or stand.

import * as THREE from 'three';
import { toonMaterial } from './boatMesh.js';
import { boatModels, paintedGeometry } from './models.js';

const Y = new THREE.Vector3(0, 1, 0);

// Merge [{ geo, color, matrix }] into one non-indexed geometry with a colour attribute.
export function mergeParts(parts) {
  const pos = [], nor = [], col = [];
  for (const { geo, color, matrix } of parts) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      pos.push(p[i], p[i + 1], p[i + 2]);
      nor.push(n[i], n[i + 1], n[i + 2]);
      col.push(color.r, color.g, color.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// A capsule of radius r from point a to point b.
function limb(a, b, r, color) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const len = Math.max(0.01, d.length() - 2 * r);
  const m = new THREE.Matrix4().compose(
    A.clone().add(B).multiplyScalar(0.5),
    new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()),
    new THREE.Vector3(1, 1, 1),
  );
  return { geo: new THREE.CapsuleGeometry(r, len, 3, 8), color, matrix: m };
}
function ball(c, r, color) {
  return { geo: new THREE.SphereGeometry(r, 10, 8), color, matrix: new THREE.Matrix4().makeTranslation(...c) };
}
function cap(c, r, color, brimDir = [0, 0, -1]) {
  const crown = new THREE.SphereGeometry(r * 1.06, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const brim = new THREE.CylinderGeometry(r * 0.75, r * 0.75, 0.02, 10);
  return [
    { geo: crown, color, matrix: new THREE.Matrix4().makeTranslation(c[0], c[1] + 0.02, c[2]) },
    { geo: brim, color, matrix: new THREE.Matrix4().makeTranslation(c[0] + brimDir[0] * r * 0.8, c[1] + 0.01, c[2] + brimDir[2] * r * 0.8) },
  ];
}

// pose: 'hike' (sitting on the rail, leaning out to +X), 'grind' (bent over a pedestal ahead),
// 'helm' (standing, both hands forward on the wheel rim).
export function figureGeometry({ shirt, trim, skin, shorts, capColor }, pose) {
  // The Blender figures (models.js) when they loaded, painted in this crew's colours.
  if (boatModels()?.parts[`${pose}_shirt`]) {
    const roles = ['shirt', 'trim', 'skin', 'shorts', 'cap'];
    return paintedGeometry(roles.map(r => `${pose}_${r}`), { shirt, trim, skin, shorts, cap: capColor });
  }
  const parts = [];
  if (pose === 'hike') {
    parts.push(limb([0.05, 0.08, 0], [0.62, -0.05, 0], 0.13, shorts));       // legs over the side
    parts.push(limb([0, 0.18, 0], [0.22, 0.72, 0], 0.22, shirt));              // torso leaning out
    parts.push(limb([-0.05, 0.6, 0.08], [0.3, 0.45, -0.2], 0.08, shirt));      // arm on the lifeline
    parts.push(ball([0.27, 0.98, 0], 0.15, skin));
    parts.push(...cap([0.27, 1.04, 0], 0.15, capColor, [1, 0, 0]));
  } else if (pose === 'grind') {
    parts.push(limb([0.12, 0.05, 0.1], [0.1, 0.8, 0], 0.11, shorts));
    parts.push(limb([-0.12, 0.05, 0.1], [-0.1, 0.8, 0], 0.11, shorts));
    parts.push(limb([0, 0.85, 0], [0, 1.35, -0.32], 0.22, shirt));             // torso bent forward
    parts.push(limb([0.2, 1.25, -0.2], [0.1, 0.95, -0.55], 0.075, shirt));
    parts.push(limb([-0.2, 1.25, -0.2], [-0.1, 0.95, -0.55], 0.075, shirt));
    parts.push(ball([0, 1.58, -0.46], 0.15, skin));
    parts.push(...cap([0, 1.64, -0.46], 0.15, capColor));
  } else {
    parts.push(limb([0.13, 0.05, 0], [0.12, 0.85, 0], 0.12, shorts));
    parts.push(limb([-0.13, 0.05, 0], [-0.12, 0.85, 0], 0.12, shorts));
    parts.push(limb([0, 0.9, 0], [0, 1.5, 0], 0.25, shirt));
    parts.push(limb([-0.27, 1.5, 0.02], [0.27, 1.5, 0.02], 0.13, trim));       // shoulder yoke
    parts.push(limb([0.3, 1.45, 0], [0.34, 1.12, -0.48], 0.075, trim));         // arms to the wheel
    parts.push(limb([-0.3, 1.45, 0], [-0.3, 1.12, -0.48], 0.075, trim));
    parts.push(ball([0, 1.82, 0], 0.16, skin));
    parts.push(...cap([0, 1.88, 0], 0.16, capColor));
  }
  return mergeParts(parts);
}

// Pedestals, winches, the cockpit well and a spoked wheel. Symmetric parts go on the hull;
// the wheel goes with the (mirrored) crew so it is always on the windward side.
export function deckGear(P, { halfBeam, freeboard, zOf }) {
  const navy = P.navy, steel = P.sail_shade.clone().multiplyScalar(0.85);
  const parts = [];
  const at = (s, x, y, geo, color) => parts.push({ geo, color, matrix: new THREE.Matrix4().makeTranslation(x, freeboard(s) + y, zOf(s)) });
  for (const s of [0.47, 0.53]) {
    at(s, 0, 0.42, new THREE.CylinderGeometry(0.09, 0.13, 0.84, 8), navy);
    at(s, 0, 0.86, new THREE.BoxGeometry(0.62, 0.05, 0.05), steel);
  }
  for (const s of [0.6, 0.68]) for (const sx of [-1, 1]) {
    at(s, sx * (halfBeam(s) - 0.55), 0.12, new THREE.CylinderGeometry(0.17, 0.2, 0.24, 10), steel);
  }
  const well = new THREE.BoxGeometry(1.25, 0.04, zOf(0.82) - zOf(0.58));
  parts.push({ geo: well, color: P.sail_cream.clone().lerp(P.sail_shade, 0.75), matrix: new THREE.Matrix4().makeTranslation(0, freeboard(0.7) + 0.06, (zOf(0.82) + zOf(0.58)) / 2) });
  const hull = new THREE.Mesh(mergeParts(parts), toonMaterial({ vertexColors: true }));

  const w = [];
  const wz = zOf(0.83), wy = freeboard(0.84) + 1.05, wx = 1.15;
  w.push({ geo: new THREE.TorusGeometry(0.62, 0.035, 6, 28), color: navy, matrix: new THREE.Matrix4().makeTranslation(wx, wy, wz) });
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Matrix4().makeRotationZ(k * Math.PI / 3).premultiply(new THREE.Matrix4().makeTranslation(wx, wy, wz));
    w.push({ geo: new THREE.BoxGeometry(1.22, 0.035, 0.035), color: navy, matrix: m });
  }
  w.push({ geo: new THREE.CylinderGeometry(0.08, 0.12, 1.0, 8), color: navy, matrix: new THREE.Matrix4().makeTranslation(wx, wy - 0.55, wz + 0.12) });
  const wheel = new THREE.Mesh(mergeParts(w), toonMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  return { hull, wheel, wheelPos: [wx, wy, wz] };
}

// Stanchions and two wires along each rail, as one set of line segments. opts: { h (stanchion
// height, m), from, to (s along the hull), n (stanchions a side) }; the Cup boat's by default.
export function lifelines(P, { halfBeam, freeboard, zOf }, opts = {}) {
  const pts = [];
  const ss = [];
  const H = opts.h ?? 0.7;
  if (opts.n) for (let k = 0; k < opts.n; k++) ss.push(opts.from + (opts.to - opts.from) * k / (opts.n - 1));
  else for (let s = 0.1; s <= 0.93; s += 0.0725) ss.push(s);
  for (const side of [-1, 1]) {
    const top = s => [side * (halfBeam(s) - 0.06), freeboard(s), zOf(s)];
    for (const s of ss) { const [x, y, z] = top(s); pts.push(x, y, z, x, y + H, z); }
    for (let i = 0; i < ss.length - 1; i++) {
      const [x0, y0, z0] = top(ss[i]), [x1, y1, z1] = top(ss[i + 1]);
      for (const h of [H * 0.51, H]) pts.push(x0, y0 + h, z0, x1, y1 + h, z1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: P.navy }));
}

// Six yarns on the jib luff: three heights, one each side of the sail, red to port and green to
// starboard. place(point, t, st) re-lays them on the sail every frame; point(u, v, out)
// evaluates the jib, and st is the jib's trim state from the sim ({ side, windTT, leeTT, tell },
// see simView.js). As on a real jib: with the trim right both yarns stream straight aft; easing
// too far (or pinching) makes the windward yarn lift and spin; over-trimming makes the leeward
// one droop and curl; a flapping sail sets them both dancing.
// size: theirs against the Cup boat's (a small boat's jib gets smaller yarns).
export function telltales(P, size = 1) {
  const heights = [0.16, 0.36, 0.56];
  const n = heights.length * 2;
  const pos = new Float32Array(n * 6 * 3), col = new Float32Array(n * 6 * 3);
  const red = P.vermilion, green = P.telltale_green || new THREE.Color('#3f8f5a');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const norm = p => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };

  function place(point, t, st = {}) {
    const windFace = -(st.side ?? -1);          // the windward face is the one away from the sail's side
    const flap = st.tell === 'flap' ? 1 : 0;
    let k = 0;
    heights.forEach((v, hi) => {
      point(0.08, v, a); point(0.08 + 0.16 * size, v - 0.015, b); point(0.08, v + 0.02, c);   // drawn bigger than life, to be read
      const along = sub(b, a), up = norm(sub(c, a));
      const len = Math.hypot(...along) || 1;
      const fwd = [along[0] / len, along[1] / len, along[2] / len];
      let nrm = norm(cross(along, up));
      if (nrm[0] < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];                         // +nrm is the starboard face
      for (const side of [1, -1]) {             // +1: the sail's starboard face
        const color = side > 0 ? green : red;
        const windward = side === windFace;
        const amt = windward ? (st.windTT ?? 0) : (st.leeTT ?? 0);
        // + lifts up and off the sail (windward yarn, luffing); - droops (leeward yarn, stalled)
        const lift = windward ? amt : -amt;
        const wild = Math.max(amt, flap);
        const flutter = (0.05 + 0.3 * wild) * Math.sin(t * (9 + 9 * wild) + hi * 2.1 + side);
        const th = (lift > 0 ? lift * 1.1 : lift * 1.35) + flap * 0.9 * Math.sin(t * 13 + hi + side * 2);
        const dir = [fwd[0] * Math.cos(th) + up[0] * Math.sin(th), fwd[1] * Math.cos(th) + up[1] * Math.sin(th), fwd[2] * Math.cos(th) + up[2] * Math.sin(th)];
        const off = side * 0.05 * size;
        const standOff = side * (0.05 * size + Math.max(0, lift) * 0.35 * len + flutter * size);
        const p0 = [a[0] + nrm[0] * off, a[1] + nrm[1] * off, a[2] + nrm[2] * off];
        const p1 = [a[0] + dir[0] * len + nrm[0] * standOff, a[1] + dir[1] * len + nrm[1] * standOff, a[2] + dir[2] * len + nrm[2] * standOff];
        const wd = [up[0] * Math.cos(th) - fwd[0] * Math.sin(th), up[1] * Math.cos(th) - fwd[1] * Math.sin(th), up[2] * Math.cos(th) - fwd[2] * Math.sin(th)];
        const w = [wd[0] * 0.08 * size, wd[1] * 0.08 * size, wd[2] * 0.08 * size];
        const quad = [
          [p0[0] - w[0], p0[1] - w[1], p0[2] - w[2]], [p1[0] - w[0], p1[1] - w[1], p1[2] - w[2]], [p1[0] + w[0], p1[1] + w[1], p1[2] + w[2]],
          [p0[0] - w[0], p0[1] - w[1], p0[2] - w[2]], [p1[0] + w[0], p1[1] + w[1], p1[2] + w[2]], [p0[0] + w[0], p0[1] + w[1], p0[2] + w[2]],
        ];
        for (const q of quad) {
          pos[k] = q[0]; pos[k + 1] = q[1]; pos[k + 2] = q[2];
          col[k] = color.r; col[k + 1] = color.g; col[k + 2] = color.b;
          k += 3;
        }
      }
    });
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }
  return { mesh, place };
}
