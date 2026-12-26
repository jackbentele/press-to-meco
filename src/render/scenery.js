// Everything that is not water, sky or a yacht: the coast on the horizon, the marks and the
// committee boat.
//
// The coast is flat poster silhouettes in three haze bands. Each ridge is chunky facets with a
// sunlit sandy top over a hazy blue base, coloured per facet so the edges stay crisp. Ridges sit
// on arcs around the group's origin (main.js keeps it on the camera), mostly upwind, like a bay
// the course is laid inside.

import * as THREE from 'three';
import { heightAt } from './waves.js';

const RAD = Math.PI / 180;

function hash1(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}
function noise1(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash1(i + seed * 31.7) * (1 - u) + hash1(i + 1 + seed * 31.7) * u;
}
function fbm1(x, seed) {
  return 0.55 * noise1(x, seed) + 0.3 * noise1(x * 2.1, seed + 1) + 0.15 * noise1(x * 4.3, seed + 2);
}

// One ridge along a compass arc [from, to] at a radius. Facet colours: lit or shaded top, haze base.
function ridge({ radius, from, to, hMin, hMax, seed, lit, shade, base, sunAz, facets }) {
  const pos = [], col = [];
  const H = [];
  for (let i = 0; i <= facets; i++) {
    const u = i / facets;
    const taper = Math.min(1, u / 0.1, (1 - u) / 0.1);
    H.push(-8 + (hMin + (hMax - hMin) * fbm1(u * 9 + seed, seed)) * Math.pow(Math.max(0, taper), 0.7));
  }
  const at = (az, h) => [Math.sin(az * RAD) * radius, h, -Math.cos(az * RAD) * radius];
  const quad = (a, b, c, d, color) => {
    for (const v of [a, b, c, a, c, d]) { pos.push(...v); col.push(color.r, color.g, color.b); }
  };
  for (let i = 0; i < facets; i++) {
    const az0 = from + (to - from) * (i / facets), az1 = from + (to - from) * ((i + 1) / facets);
    const h0 = H[i], h1 = H[i + 1];
    // A facet rising toward the sun's side is lit; one falling away is in shade.
    const sunSide = Math.sign(Math.sin((sunAz - (az0 + az1) / 2) * RAD)) * Math.sign(to - from);
    const color = (h1 - h0) * sunSide < 0 ? lit : shade;
    const m0 = Math.max(-8, h0 * 0.45), m1 = Math.max(-8, h1 * 0.45);
    quad(at(az0, m0), at(az1, m1), at(az1, h1), at(az0, h0), color);
    quad(at(az0, -40), at(az1, -40), at(az1, m1), at(az0, m0), base);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

export function createCoast({ P, upwind, sunAz }) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const haze = (c, k) => c.clone().lerp(P.sky_horizon, k);
  const bands = [
    // far, mid, near: further ridges are taller but fade further into the horizon colour
    { radius: 11500, hMin: 160, hMax: 560, k: 0.55, arcs: [[-120, -35], [-20, 70], [95, 150]], facets: 90 },
    { radius: 8200, hMin: 90, hMax: 330, k: 0.35, arcs: [[-95, -48], [-30, 25], [40, 105]], facets: 70 },
    { radius: 5600, hMin: 40, hMax: 170, k: 0.12, arcs: [[-70, -38], [8, 52]], facets: 46 },
  ];
  let seed = 3;
  for (const b of bands) {
    for (const [a0, a1] of b.arcs) {
      const geo = ridge({
        radius: b.radius, from: upwind + a0, to: upwind + a1, hMin: b.hMin, hMax: b.hMax, seed: seed++,
        lit: haze(P.coast_sun, b.k), shade: haze(P.coast_sun.clone().lerp(P.coast_haze, 0.55), b.k),
        base: haze(P.coast_haze, b.k), sunAz, facets: b.facets,
      });
      group.add(new THREE.Mesh(geo, mat));
    }
  }
  return group;
}

// Marks as the style frames paint them: tall yellow inflatables with a rounded top for the
// windward mark and the gate (a2_gate), and an orange cone for the pin (style_a_start). Each bobs
// on the waves. marks: course marks in sim coordinates ({ kind, x, y }); the committee boat is
// drawn by createCommitteeBoat.
export function createMarks({ P, toon, marks }) {
  const group = new THREE.Group();
  const items = marks.filter(m => m.kind !== 'committee').map(m => {
    const mesh = m.kind === 'pin' ? pinBuoy(P, toon) : inflatable(P, toon);
    mesh.position.set(m.x, 0, -m.y);
    group.add(mesh);
    return { mesh, x: m.x, z: -m.y };
  });
  return {
    group,
    update(waves, t) {
      for (const it of items) it.mesh.position.y = heightAt(waves, it.x, it.z, t) * 0.9;
    },
  };
}

function inflatable(P, toon) {
  const g = new THREE.Group();
  const r = 1.7, h = 3.6;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.02, h, 20), toon(P.mark_yellow));
  body.position.y = h / 2 - 0.6;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(P.mark_yellow));
  cap.scale.y = 0.45;
  cap.position.y = h - 0.6;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.03, 0.35, 20), toon(P.mark_yellow.clone().lerp(P.shadow_warm, 0.35)));
  band.position.y = 0.15;
  g.add(body, cap, band);
  return g;
}

function pinBuoy(P, toon) {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 1.25, 3.0, 18), toon(P.buoy_orange));
  cone.position.y = 1.5 - 0.45;
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 6), toon(P.buoy_orange));
  top.position.y = 3.0 - 0.45;
  g.add(cone, top);
  return g;
}

// The committee boat at the starboard end of the line: a white motor cruiser lying head to wind,
// with a signal mast. Flags hoist and lower with the start sequence (race.flags()): the class
// flag (navy over mustard, as in style_a_start), P (blue with a white square) and X (white with
// a blue cross, the individual recall).
export function createCommitteeBoat({ P, toon, x, y, twd }) {
  const root = new THREE.Group();
  root.position.set(x, 0, -y);
  root.rotation.y = -twd * RAD;   // bow (−Z) into the wind
  const hull = new THREE.Group();
  root.add(hull);
  const white = toon(P.sail_cream.clone().lerp(new THREE.Color(1, 1, 1), 0.35));
  const navy = toon(P.navy);

  // Hull: a box with a raked, narrowing bow, built from a shape lofted along its length.
  const L = 14, B = 4.4, Hh = 1.9;
  const shape = new THREE.Shape();
  shape.moveTo(-B / 2, 0); shape.lineTo(B / 2, 0); shape.lineTo(B / 2 * 0.82, -Hh * 0.72); shape.lineTo(-B / 2 * 0.82, -Hh * 0.72); shape.closePath();
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: L * 0.72, bevelEnabled: false }), white);
  body.position.set(0, Hh * 0.95, -L * 0.22);
  const bowGeo = new THREE.ConeGeometry(B / 2, L * 0.3, 4, 1);
  bowGeo.rotateY(Math.PI / 4);
  bowGeo.scale(1, 1, Hh * 0.45);
  bowGeo.rotateX(-Math.PI / 2);
  const bow = new THREE.Mesh(bowGeo, white);
  bow.position.set(0, Hh * 0.6, -L * 0.22 - L * 0.15 + 0.02);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(B * 1.005, 0.28, L * 0.72), navy);
  stripe.position.set(0, Hh * 0.82, -L * 0.22 + L * 0.36);
  hull.add(body, bow, stripe);

  // Cabin and flybridge.
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(B * 0.78, 1.6, L * 0.38), white);
  cabin.position.set(0, Hh + 0.75, L * 0.02);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(B * 0.8, 0.5, L * 0.3), navy);
  windows.position.set(0, Hh + 0.95, L * 0.0);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(B * 0.62, 0.9, L * 0.2), white);
  bridge.position.set(0, Hh + 1.95, L * 0.05);
  hull.add(cabin, windows, bridge);

  // A race officer on the flybridge, in the poster's vermilion.
  const officer = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.9, 4, 8), toon(P.vermilion));
  officer.position.set(0.6, Hh + 3.0, L * 0.12);
  hull.add(officer);

  // Signal mast with a yard; flags hang from the yard's ends and stream aft.
  const mastH = 7.5, mastZ = L * 0.12;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, mastH, 6), navy);
  mast.position.set(0, Hh + 2.4 + mastH / 2, mastZ);
  const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), navy);
  yard.rotation.z = Math.PI / 2;
  yard.position.set(0, Hh + 2.4 + mastH * 0.82, mastZ);
  hull.add(mast, yard);

  const top = Hh + 2.4 + mastH * 0.82, low = Hh + 2.6;
  const flags = {
    class: flag(flagTexture(P, 'class'), -1.2, top, mastZ),
    P: flag(flagTexture(P, 'P'), 1.2, top, mastZ),
    X: flag(flagTexture(P, 'X'), 0, Hh + 2.4 + mastH, mastZ),
  };
  for (const f of Object.values(flags)) hull.add(f.pivot);

  return {
    root,
    // up: { class, P, X } booleans from race.flags(t). Flags take about two seconds to hoist.
    update(waves, t, dt, up) {
      root.position.y = heightAt(waves, root.position.x, root.position.z, t) * 0.8;
      hull.rotation.x = Math.sin(t * 0.9) * 0.015;
      hull.rotation.z = Math.sin(t * 0.7 + 1) * 0.02;
      for (const [k, f] of Object.entries(flags)) {
        f.h += ((up[k] ? 1 : 0) - f.h) * Math.min(1, dt * 1.8);
        f.pivot.visible = f.h > 0.03;
        f.pivot.position.y = low + (f.top - low) * f.h;
        f.pivot.rotation.y = Math.sin(t * 5.3 + f.top) * 0.18;
      }
    },
  };

  function flag(tex, xOff, yTop, z) {
    const geo = new THREE.PlaneGeometry(1.5, 1.0);
    geo.translate(0.75, -0.5, 0);   // hangs from its top luff corner...
    geo.rotateY(-Math.PI / 2);      // ...and streams aft (+Z), downwind of the bow
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const pivot = new THREE.Group();
    pivot.position.set(xOff, yTop, z);
    pivot.add(m);
    return { pivot, top: yTop, h: 0 };
  }
}

const hexOf = c => '#' + c.getHexString();

function flagTexture(P, kind) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 64;
  const g = c.getContext('2d');
  const navy = hexOf(P.navy), cream = hexOf(P.sail_cream);
  if (kind === 'class') {
    g.fillStyle = navy; g.fillRect(0, 0, 96, 32);
    g.fillStyle = hexOf(P.mustard); g.fillRect(0, 32, 96, 32);
  } else if (kind === 'P') {
    g.fillStyle = navy; g.fillRect(0, 0, 96, 64);
    g.fillStyle = cream; g.fillRect(32, 21, 32, 22);
  } else {
    g.fillStyle = cream; g.fillRect(0, 0, 96, 64);
    g.fillStyle = navy; g.fillRect(40, 0, 16, 64); g.fillRect(0, 24, 96, 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// Ships passing the course (venues.js ship). Each kind builds itself into a hull group, bow
// toward −Z like the committee boat, and says how large to draw it and how much it rolls;
// createShip steams it along a straight line at an even speed and, far off in the haze, starts
// it again.

// Shared by the kinds: a top-view hull outline (square stern, parallel sides, a rounded bow that
// takes `bow` metres) stood up to its height.
function hullShape(L, B, bow, s = 1) {
  const sh = new THREE.Shape();
  const b = (B / 2) * s;
  sh.moveTo(-b, -L / 2);
  sh.lineTo(b, -L / 2);
  sh.lineTo(b, L / 2 - bow);
  sh.quadraticCurveTo(b, L / 2 - 2, 0, L / 2);
  sh.quadraticCurveTo(-b, L / 2 - 2, -b, L / 2 - bow);
  sh.closePath();
  return sh;
}
function stand(shape, depth) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);   // outline y (bow) to −Z, extrusion up
  return g;
}
function addBox(group, w, h, l, mat, y, z, x = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

// The island ferry (Nantucket): a white car-and-passenger ferry with a navy boot stripe, two
// decks of dark windows, a bridge forward and a buff funnel. 64 m, drawn a little larger than
// life, as a poster would paint her.
function buildFerry({ P, toon, hull }) {
  const white = toon(P.sail_cream.clone().lerp(new THREE.Color(1, 1, 1), 0.45));
  const navy = toon(P.navy);
  const buff = toon(P.sail_cream.clone().lerp(P.mustard, 0.35));
  const L = 64, B = 13;

  const body = new THREE.Mesh(stand(hullShape(L, B, 16), 5.6), white);
  body.position.y = -0.8;
  const boot = new THREE.Mesh(stand(hullShape(L, B, 16, 1.012), 0.9), navy);
  boot.position.y = -0.3;
  hull.add(body, boot);

  // Superstructure: two decks with window bands, the bridge forward, the funnel aft.
  addBox(hull, B * 0.92, 3.0, L * 0.64, white, 4.8 + 1.5, 4);
  addBox(hull, B * 0.93, 0.8, L * 0.6, navy, 4.8 + 1.7, 4);
  addBox(hull, B * 0.78, 2.6, L * 0.4, white, 7.8 + 1.3, 6);
  addBox(hull, B * 0.79, 0.7, L * 0.37, navy, 7.8 + 1.45, 6);
  addBox(hull, B * 0.86, 2.3, 5, white, 7.8 + 1.15, -12);
  addBox(hull, B * 0.87, 0.75, 5.05, navy, 7.8 + 1.4, -12);
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 4.6, 12), buff);
  funnel.position.set(0, 10.4 + 2.3, 14);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.9, 12), navy);
  cap.position.set(0, 10.4 + 4.3, 14);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), navy);
  mast.position.set(0, 10.1 + 3.5, -11);
  hull.add(funnel, cap, mast);
  return { scale: 1.2, bob: 0.25, roll: 0.008 };
}

// A container ship coming up the Houston Ship Channel (Galveston Bay): a navy hull with a
// vermilion boot at the waterline, rows of container stacks in the poster's colours, a tall white
// deckhouse aft with navy window bands, and a mustard funnel. 220 m long.
function buildFreighter({ P, toon, hull }) {
  const L = 220, B = 32, D = 11;   // length, beam, freeboard (m)
  const navy = toon(P.navy), red = toon(P.vermilion);
  const white = toon(P.sail_cream.clone().lerp(new THREE.Color(1, 1, 1), 0.45));

  const body = new THREE.Mesh(stand(hullShape(L, B, 46), D + 2), navy);
  body.position.y = -2;
  const boot = new THREE.Mesh(stand(hullShape(L, B, 46, 1.006), 2.6), red);
  boot.position.y = -1.6;
  hull.add(body, boot);

  // Containers: bays of three stacks across, two to six boxes high, from just forward of the
  // deckhouse to the forecastle. A fixed little random sequence, so every race paints her alike.
  const colours = [P.vermilion, P.mustard, P.sea_light, P.sail_cream, P.navy, P.buoy_orange].map(c => toon(c));
  let r = 7;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const tier = 2.6, bayLen = 12.2, stackW = B * 0.31;
  for (let z = L / 2 - 38; z > -L / 2 + 34; z -= bayLen + 0.8) {
    for (const x of [-stackW, 0, stackW]) {
      const n = 2 + Math.floor(rand() * 5);
      addBox(hull, stackW - 0.4, n * tier, bayLen, colours[Math.floor(rand() * colours.length)], D + (n * tier) / 2, z - bayLen / 2, x);
    }
  }

  // The deckhouse aft: a tall white block with window bands, bridge wings across the top, and
  // the funnel behind it; a foremast at the bow.
  const zh = L / 2 - 24;
  addBox(hull, B * 0.84, 24, 12, white, D + 12, zh);
  for (const y of [D + 9, D + 15, D + 21]) addBox(hull, B * 0.85, 0.9, 12.1, navy, y, zh);
  addBox(hull, B * 1.02, 2.4, 5, white, D + 23, zh - 3.5);
  addBox(hull, B * 1.03, 0.8, 5.05, navy, D + 23.2, zh - 3.5);
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 13, 12), toon(P.mustard));
  funnel.position.set(0, D + 6.5 + 8, L / 2 - 10);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.25, 2, 12), navy);
  cap.position.set(0, D + 6.5 + 15.5, L / 2 - 10);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 16, 6), navy);
  mast.position.set(0, D + 8, -L / 2 + 16);
  hull.add(funnel, cap, mast);
  return { scale: 1, bob: 0.08, roll: 0.002 };
}

const SHIPS = { ferry: buildFerry, freighter: buildFreighter };

// center: the course's middle in sim coordinates ({ x, y }); twd: the course's wind direction;
// ship: the venue's ship (venues.js).
export function createShip({ P, toon, center, twd, ship }) {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  const look = SHIPS[ship.kind]({ P, toon, hull });

  // Its line: through the point `ahead` metres upwind of the course's middle and `abeam` metres
  // to the right of that (negative: left), seen looking upwind; it steams `heading` degrees
  // clockwise from straight upwind (90: across to the right, 180: downwind) at `speed`, over ±span.
  const up = [Math.sin(twd * RAD), Math.cos(twd * RAD)], right = [up[1], -up[0]];
  const abeam = ship.abeam ?? 0;
  const ox = center.x + up[0] * ship.ahead + right[0] * abeam;
  const oy = center.y + up[1] * ship.ahead + right[1] * abeam;
  const h = (twd + ship.heading) * RAD, dir = [Math.sin(h), Math.cos(h)];
  root.rotation.y = -h;
  root.scale.setScalar(look.scale);
  const span = ship.span;
  return {
    root,
    update(waves, t) {
      const s = ((ship.start + ship.speed * t + span) % (2 * span) + 2 * span) % (2 * span) - span;
      const x = ox + dir[0] * s, z = -(oy + dir[1] * s);
      root.position.set(x, heightAt(waves, x, z, t) * look.bob, z);
      hull.rotation.z = Math.sin(t * 0.45) * look.roll;
    },
  };
}
