// The boats, one builder for every class (src/sim/classes.js, its render block).
//
// The 2000s America's Cup yacht, built from gen/out/style_round2/a2_model.png: a long, low, narrow
// hull with a sharp bow, a fractional rig with a 32 m mast at about 42% of the length, a big fully
// battened, square-topped main and an overlapping jib. Its hull, deck and crew come from the
// Blender model when it loaded (models.js).
//
// The small boats (Wave the J/24, Gold Fever the Santana 22, The Bayliner the Buccaneer 240) are
// built here in code: a beamy round-bilged hull with a raked transom, a cabin trunk (with windows
// on the two cruisers), a cockpit well and a tiller, a masthead rig with a backstay and one pair of
// spreaders, a pinhead main and a genoa, the crew sitting out on the windward rail, sheer stripes,
// and on your boat its name lettered on each quarter.
//
// Painted with toon shading (three flat bands) and team colours from docs/STYLE.md.
//
// Local axes: forward is -Z, starboard is +X, up is +Y, the waterline is y = 0.
// Tree: root (position, heading) > heel (heel and pitch) > hull, deck, rig, sails, crew.

import * as THREE from 'three';
import { heightAt, slopeAt } from './waves.js';
import { figureGeometry, deckGear, lifelines, telltales, mergeParts } from './crewGear.js';
import { createSpinnaker } from './spinnaker.js';
import { boatModels, paintedGeometry } from './models.js';

const RAD = Math.PI / 180;
// The Cup boat's dimensions (classes.js IACC render block).
export const HULL = { L: 24.5, B: 4.1, mastS: 0.42, mastH: 32, boomY: 2.3, boomLen: 8.6, forestay: 0.83 };

// A hull's shape as functions of s, 0 at the bow to 1 at the transom: half-beam and freeboard at
// the sheer, the canoe body's depth below the waterline, and z along the boat. yLo..yHi is the
// height range the hull texture covers.
export function hullShape(R = HULL) {
  const L = R.L, B = R.B;
  const zOf = s => -L / 2 + s * L;
  if (!R.freeboard) {
    // The Cup boat: a little deeper than life, as the posters draw it.
    return {
      L, B, zOf, yLo: -1, yHi: 1.6, crown: 0.08,
      halfBeam: s => (s < 0.62
        ? (B / 2) * Math.pow(Math.sin((s / 0.62) * Math.PI / 2), 0.75)
        : (B / 2) * (1 - 0.28 * ((s - 0.62) / 0.38) ** 2)),
      freeboard: s => 1.2 + 0.45 * (1 - s) ** 2.2,
      canoeDepth: s => 0.85 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, s))), 0.6),
    };
  }
  const [fb0, fb1] = R.freeboard, peak = R.beamAt, tr = R.transom, d = R.depth;
  return {
    L, B, zOf, yLo: -d - 0.05, yHi: fb0 + 0.05, crown: 0.04,
    // Full forward and carried well aft to a broad transom, as small keelboats are.
    halfBeam: s => (s < peak
      ? (B / 2) * Math.pow(Math.sin((s / peak) * Math.PI / 2), 0.7)
      : (B / 2) * (1 - (1 - tr) * ((s - peak) / (1 - peak)) ** 2)),
    freeboard: s => fb1 + (fb0 - fb1) * (1 - s) ** 1.5,     // the sheer springs up to the bow
    canoeDepth: s => d * Math.pow(Math.max(0, Math.sin(Math.PI * (0.04 + 0.92 * s))), 0.6),
  };
}

export const TEAMS = [
  { hull: 'navy', panel: 'mustard', crew: 'mustard' },          // the player
  { hull: 'vermilion', panel: 'navy', crew: 'navy' },
  { hull: 'sail_cream', panel: 'vermilion', crew: 'vermilion' },
  { hull: 'mustard', panel: 'navy', crew: 'navy' },
  { hull: 'shadow_warm', panel: 'mustard', crew: 'mustard' },
  { hull: 'sea_light', panel: 'sail_cream', crew: 'navy' },
  { hull: 'coast_haze', panel: 'vermilion', crew: 'vermilion' },
];

// levels: the brightness of each flat band, darkest first (0..255).
const gradients = new Map();
export function toonGradient(levels = [90, 165, 255]) {
  const key = levels.join();
  let map = gradients.get(key);
  if (!map) {
    map = new THREE.DataTexture(new Uint8Array(levels), levels.length, 1, THREE.RedFormat);
    map.minFilter = map.magFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    gradients.set(key, map);
  }
  return map;
}
export function toonMaterial(opts) {
  return new THREE.MeshToonMaterial({ gradientMap: toonGradient(), ...opts });
}

// Sails are shaded as the posters shade them (docs/STYLE.md), not by the scene's lights: the lit
// cloth is its paint colour, a narrow middle band where it turns from the sun, and the side away
// from the sun one flat band tinted to sail_shade, so the team panels darken with it but keep
// their colour. The scene's hemisphere light would otherwise wash the shadow side with the blue
// of the sea and turn it olive. main.js sets sailSun to the sun's direction.
export const sailSun = { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() };

const sailVert = /* glsl */ `
#include <fog_pars_vertex>
varying vec2 vUv;
varying vec3 vN;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const sailFrag = /* glsl */ `
#include <fog_pars_fragment>
uniform sampler2D map;
uniform vec3 uSun;
uniform vec3 uShade;
uniform vec3 uMid;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
void main() {
  // A rival's sail between the camera and your boat is thinned to a printed screen (a 4 x 4
  // ordered dither on the pixel grid), so you see through it without any sorting or blending.
  if (uFade < 0.999) {
    vec2 c = floor(mod(gl_FragCoord.xy, 4.0)), h = floor(c * 0.5);
    float bayer = fract(h.x * 0.5 + h.y * h.y * 0.75) * 0.25 + fract(c.x * 0.5 + c.y * c.y * 0.75);
    if (bayer + 0.03 > uFade) discard;
  }
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float ndl = dot(N, uSun);
  vec3 tint = ndl < 0.0 ? uShade : ndl < 0.22 ? uMid : vec3(1.0);
  gl_FragColor = vec4(texture2D(map, vUv).rgb * tint, 1.0);
  #include <fog_fragment>
}
`;

export function sailMaterial(P, map) {
  const shade = new THREE.Vector3(P.sail_shade.r / P.sail_cream.r, P.sail_shade.g / P.sail_cream.g, P.sail_shade.b / P.sail_cream.b);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    map: { value: null }, uShade: { value: shade }, uMid: { value: shade.clone().lerp(new THREE.Vector3(1, 1, 1), 0.55) },
    uFade: { value: 1 },
  }]);
  uniforms.map.value = map;
  uniforms.uSun = sailSun;
  return new THREE.ShaderMaterial({ vertexShader: sailVert, fragmentShader: sailFrag, uniforms, side: THREE.DoubleSide, fog: true });
}

// The standing rig as thin navy lines: two spreaders a side, cap and lower shrouds to the
// chainplates just aft of the mast, and the forestay's partner, the windward running backstay,
// which goes with the (mirrored) crew group so it is always the one set up.
// A small boat's masthead rig has one pair of spreaders, the cap shrouds to the masthead and a
// fixed backstay to the transom instead of runners.
function shrouds(P, shape, R) {
  const { halfBeam, freeboard, zOf } = shape;
  const pts = [];
  const sM = R.mastS, zM = zOf(sM), fb = freeboard(sM), H = R.mastH;
  const mastAt = k => [0, fb + k * H, zM];
  const small = !!R.freeboard;
  const spreaders = small ? [[0.5, 0.55]] : [[0.34, 1.55], [0.62, 1.05]];
  const seg = (a, b) => pts.push(...a, ...b);
  for (const sx of [-1, 1]) {
    const plate = [sx * (halfBeam(sM + 0.03) - (small ? 0.08 : 0.18)), freeboard(sM + 0.03) + 0.05, zOf(sM + 0.03)];
    const tips = spreaders.map(([k, w]) => [sx * w, fb + k * H, zM + 0.05]);
    spreaders.forEach(([k], i) => seg(mastAt(k), tips[i]));                              // spreader
    seg(plate, tips[0]);
    for (let i = 1; i < tips.length; i++) seg(tips[i - 1], tips[i]);
    seg(tips[tips.length - 1], mastAt(R.forestay));                                     // cap shroud
    seg(plate, mastAt(small ? 0.5 : 0.33));                                              // lower
  }
  if (small) seg(mastAt(0.995), [0, freeboard(0.99) + 0.05, zOf(0.99)]);                // backstay
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: P.navy }));
}
function runner(P, { halfBeam, freeboard, zOf }) {
  const sM = HULL.mastS, zM = zOf(sM), fb = freeboard(sM), H = HULL.mastH;
  const pts = [0, fb + HULL.forestay * H, zM, halfBeam(0.95) - 0.25, freeboard(0.95) + 0.1, zOf(0.95),
    0, fb + H - 0.4, zM, halfBeam(0.95) - 0.25, freeboard(0.95) + 0.1, zOf(0.95)];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: P.navy }));
}

const hex = c => '#' + c.getHexString();

function hullTexture(P, team, shape) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = hex(P[team.hull]);
  g.fillRect(0, 0, 512, 128);
  // x = s along the hull, y = height (v = (y - yLo) / (yHi - yLo), top is v = 1)
  const v = y => (1 - (y - shape.yLo) / (shape.yHi - shape.yLo)) * 128;
  if (!team.stripe) {
    // the Cup boats' swoosh from the bow
    g.fillStyle = hex(P[team.panel]);
    g.beginPath();
    g.moveTo(0.05 * 512, v(1.8)); g.lineTo(0.17 * 512, v(1.8));
    g.lineTo(0.34 * 512, v(0.12)); g.lineTo(0.24 * 512, v(0.12));
    g.closePath(); g.fill();
  } else {
    // A small boat's stripes: a boot top at the waterline, and cove stripes following the sheer.
    const band = (top, bottom, colour) => {
      g.fillStyle = hex(P[colour]);
      g.beginPath();
      for (let i = 0; i <= 64; i++) { const s = i / 64; g.lineTo(s * 512, v(top(s))); }
      for (let i = 64; i >= 0; i--) { const s = i / 64; g.lineTo(s * 512, v(bottom(s))); }
      g.closePath(); g.fill();
    };
    band(() => 0.1, () => -0.2, team.stripe);
    band(s => shape.freeboard(s) - 0.09, s => shape.freeboard(s) - 0.09 - (team.stripeW ?? 0.06), team.stripe);
    if (team.stripe2) band(s => shape.freeboard(s) - 0.18, s => shape.freeboard(s) - 0.23, team.stripe2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

// u runs luff to leech, v foot to head. One bold diagonal team panel, faint panel seams and a
// thin dark leech line, as in the style frames, and what a sailmaker adds, which shows from the
// onboard camera: battens in the main's leech and a luff tape.
// fine: twice the texels, for your own boat, whose sails fill the onboard view.
function sailTexture(P, team, kind, fine = false) {
  const c = document.createElement('canvas');
  const K = fine ? 2 : 1;
  c.width = 256 * K; c.height = 512 * K;
  const g = c.getContext('2d');
  g.scale(K, K);
  g.fillStyle = hex(P.sail_cream);
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = hex(P[team.panel]);
  g.beginPath();
  if (kind === 'main') {
    g.moveTo(256 * 0.25, 512); g.lineTo(256 * 0.62, 512);
    g.lineTo(256, 512 * 0.38); g.lineTo(256, 512 * 0.12);
  } else {
    g.moveTo(256 * 0.45, 512); g.lineTo(256, 512); g.lineTo(256, 512 * 0.55);
  }
  g.closePath(); g.fill();
  const ink = a => `rgba(8, 55, 94, ${a})`;
  g.strokeStyle = ink(0.15);
  g.lineWidth = 1.6;
  for (let k = 1; k < 8; k++) {
    g.beginPath(); g.moveTo(0, 512 * k / 8); g.lineTo(256, 512 * k / 8 - 18); g.stroke();
  }
  if (kind === 'main') {
    // battens along the upper seams, in from the leech
    g.strokeStyle = ink(0.32);
    g.lineWidth = 3;
    for (const k of [2, 3, 4, 5]) {
      const y = 512 * k / 8, len = 256 * (k === 2 ? 0.5 : 0.3);
      g.beginPath(); g.moveTo(256 - len, y - 18 * (1 - len / 256)); g.lineTo(256 - 5, y - 18); g.stroke();
    }
  }
  g.fillStyle = ink(0.28);
  g.fillRect(0, 0, 3, 512);                 // luff tape
  g.fillStyle = hex(P.navy);
  g.fillRect(256 - 6, 0, 6, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function hullGeometry({ halfBeam, freeboard, canoeDepth, zOf, yLo, yHi }) {
  const NS = 56, M = 12;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, hb = halfBeam(s), fb = freeboard(s), d = canoeDepth(s);
    for (let j = 0; j <= M; j++) {
      const phi = (j / M) * Math.PI;
      const x = hb * Math.cos(phi);
      const y = fb - (fb + d) * Math.pow(Math.sin(phi), 0.65);
      pos.push(x, y, zOf(s));
      uv.push(s, (y - yLo) / (yHi - yLo));
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j, b = a + M + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // transom
  const c = pos.length / 3;
  pos.push(0, (freeboard(1) - canoeDepth(1)) * 0.5, zOf(1)); uv.push(1, 0.6);
  const r0 = NS * (M + 1);
  for (let j = 0; j < M; j++) idx.push(c, r0 + j, r0 + j + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function deckGeometry({ halfBeam, freeboard, zOf, crown }) {
  const NS = 40, pos = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, hb = halfBeam(s), fb = freeboard(s);
    pos.push(-hb, fb, zOf(s), 0, fb + crown, zOf(s), hb, fb, zOf(s));
  }
  for (let i = 0; i < NS; i++) {
    const a = i * 3, b = a + 3;
    idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// A sail as a grid of nu x nv quads; fill(u, v, out) writes each vertex position.
export function sailGrid(nu, nv) {
  const geo = new THREE.BufferGeometry();
  const uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) uv.push(i / nu, j / nv);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(uv.length / 2 * 3), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.userData = { nu, nv };
  return geo;
}

export function fillSail(geo, fn) {
  const { nu, nv } = geo.userData;
  const p = geo.attributes.position.array, o = [0, 0, 0];
  let k = 0;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      fn(i / nu, j / nv, o);
      p[k++] = o[0]; p[k++] = o[1]; p[k++] = o[2];
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

// ---- The small boats' deck: cabin trunk, cockpit, tiller, and the name on the quarters.

// The cabin trunk as one vertex-coloured mesh: low sides that lean in a little, a flat top, a
// rounded nose and a darker companionway face aft. With windows, a dark band runs along the sides.
function cabinGeometry(P, shape, cab, tones) {
  const { halfBeam, freeboard, zOf, B } = shape;
  const N = 14, pos = [], col = [];
  const push = (p, c) => { pos.push(...p); col.push(c.r, c.g, c.b); };
  const quad = (a, b, c, d, k) => { push(a, k); push(b, k); push(c, k); push(a, k); push(c, k); push(d, k); };
  // Section k: its half-width at the deck, its top's half-width, and heights.
  const sec = k => {
    const s = cab.from + (cab.to - cab.from) * k;
    const nose = Math.min(1, k / 0.28);
    const hw = Math.min(halfBeam(s) - 0.2, cab.w * B / 2) * (0.55 + 0.45 * Math.sqrt(nose));
    const base = freeboard(s) + shape.crown * 0.6, h = cab.h * (0.75 + 0.25 * nose);
    return { z: zOf(s), hw, top: hw - 0.07, base, y: base + h, h };
  };
  const secs = Array.from({ length: N + 1 }, (_, i) => sec(i / N));
  for (let i = 0; i < N; i++) {
    const a = secs[i], b = secs[i + 1];
    const win = cab.windows && i >= 2 && i < N - 1 && (i % 4 !== 1);   // three windows a side
    for (const sx of [-1, 1]) {
      const p = (q, f) => [sx * (q.hw + (q.top - q.hw) * f), q.base + q.h * f, q.z];
      const bands = win ? [[0, 0.35, tones.side], [0.35, 0.75, tones.window], [0.75, 1, tones.side]] : [[0, 1, tones.side]];
      for (const [f0, f1, c] of bands) {
        if (sx > 0) quad(p(a, f0), p(b, f0), p(b, f1), p(a, f1), c);
        else quad(p(a, f0), p(a, f1), p(b, f1), p(b, f0), c);
      }
    }
    quad([-a.top, a.y, a.z], [a.top, a.y, a.z], [b.top, b.y, b.z], [-b.top, b.y, b.z], tones.top);   // the top
  }
  const f = secs[0], e = secs[N];
  quad([-f.hw, f.base, f.z], [f.hw, f.base, f.z], [f.top, f.y, f.z], [-f.top, f.y, f.z], tones.side);   // nose
  quad([e.hw, e.base, e.z], [-e.hw, e.base, e.z], [-e.top, e.y, e.z], [e.top, e.y, e.z], tones.aft);    // companionway
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// The cockpit well (a dark floor just below the deck) and its coamings, plus a winch a side.
function cockpitGeometry(P, shape, [s0, s1], tones) {
  const { halfBeam, freeboard, zOf } = shape;
  const parts = [];
  const zA = zOf(s0), zB = zOf(s1), len = zB - zA, zm = (zA + zB) / 2, sm = (s0 + s1) / 2;
  const hw = Math.min(halfBeam(sm), halfBeam(s1)) - 0.32;
  const fb = freeboard(sm);
  parts.push({ geo: new THREE.BoxGeometry(hw * 2, 0.02, len), color: tones.well, matrix: new THREE.Matrix4().makeTranslation(0, fb + 0.005, zm) });
  for (const sx of [-1, 1]) {
    parts.push({ geo: new THREE.BoxGeometry(0.05, 0.14, len), color: tones.coaming, matrix: new THREE.Matrix4().makeTranslation(sx * (hw + 0.03), fb + 0.07, zm) });
    parts.push({ geo: new THREE.CylinderGeometry(0.07, 0.085, 0.14, 10), color: tones.steel, matrix: new THREE.Matrix4().makeTranslation(sx * (hw + 0.14), fb + 0.1, zA + 0.25) });
  }
  return mergeParts(parts);
}

// Your boat's name, lettered on each quarter as a thin strip that follows the hull's surface.
// The starboard strip runs its letters the other way along the hull, so both read forward-to-aft
// from outside.
function nameDecals(P, shape, name, colour) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.font = 'bold 92px Futura, "Trebuchet MS", "Gill Sans", sans-serif';
  const text = name.toUpperCase();
  const w = Math.min(1000, g.measureText(text).width + 24);
  g.clearRect(0, 0, 1024, 128);
  g.fillStyle = hex(P[colour] ?? P.navy);
  g.textBaseline = 'middle';
  g.fillText(text, 12, 68, 1000);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  const uMax = w / 1024;
  const { halfBeam, freeboard, canoeDepth, zOf, L } = shape;
  const hgt = 0.2;                                  // letter band height (m)
  const lenM = hgt * (w / 128) * 0.95;
  const s1 = 0.93, s0 = Math.max(0.45, s1 - lenM / L);
  // A point on the hull's surface at s and height y: invert the section y(phi) of hullGeometry.
  const surf = (s, y, sx) => {
    const fb = freeboard(s), d = canoeDepth(s);
    const sp = Math.min(1, Math.pow(Math.max(0, (fb - y) / (fb + d)), 1 / 0.65));
    return [sx * (halfBeam(s) * Math.sqrt(1 - sp * sp) + 0.012), y, zOf(s)];
  };
  const NU = 16, group = new THREE.Group();
  const mat = toonMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const sx of [-1, 1]) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= NU; i++) {
      const s = s0 + (s1 - s0) * i / NU, top = freeboard(s) - 0.27, bot = top - hgt;
      pos.push(...surf(s, bot, sx), ...surf(s, top, sx));
      const u = sx < 0 ? uMax * i / NU : uMax * (1 - i / NU);
      uv.push(u, 0.08, u, 0.92);
    }
    for (let i = 0; i < NU; i++) {
      const a = i * 2;
      if (sx > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, mat));
  }
  return group;
}

// The AI fleet's colours, with your colours swapped out of it: an AI boat whose hull would match
// yours takes the Cup boat player's navy instead (free in a small-boat race).
const CLASH = { harvest_gold: 'mustard', hull_white: 'sail_cream' };
export function teamFor(index, cls) {
  const you = cls?.render?.you ?? TEAMS[0];
  if (index === 0) return you;
  const t = TEAMS[index % TEAMS.length];
  if (you === TEAMS[0]) return t;
  return t.hull === you.hull || t.hull === CLASH[you.hull] ? TEAMS[0] : t;
}

// teamIndex: 0 is you. opts: { cls (the class, classes.js; the Cup boat by default), name (your
// boat's name, lettered on the hull) }.
export function createBoat(P, teamIndex = 0, opts = {}) {
  const Rd = opts.cls?.render ?? { ...HULL, model: true, camera: 1 };
  const small = !!Rd.freeboard;
  const team = teamFor(teamIndex, opts.cls);
  const shape = hullShape(small ? Rd : HULL);
  const { halfBeam, freeboard, zOf } = shape;
  const root = new THREE.Group();
  const heel = new THREE.Group();
  root.add(heel);

  // The Blender model (models.js) when it loaded and this is the Cup boat: a closed hull, and the
  // deck, trench, toe rail and deck gear as one painted mesh. Otherwise the procedural hull.
  const M = small ? null : boatModels();
  const deckTone = P.sail_cream.clone().lerp(P.sail_shade, 0.4);
  const hull = new THREE.Mesh(M ? M.parts.hull.geo : hullGeometry(shape),
    toonMaterial({ map: hullTexture(P, team, shape), side: M ? THREE.FrontSide : THREE.DoubleSide }));
  const deck = M
    ? new THREE.Mesh(paintedGeometry(['deck', 'deck_dark', 'hatches', 'rail', 'gear_navy', 'gear_steel'], {
      deck: deckTone, deck_dark: P.sail_cream.clone().lerp(P.sail_shade, 0.75), navy: P.navy,
      steel: P.sail_shade.clone().multiplyScalar(0.85),
    }), toonMaterial({ vertexColors: true }))
    : new THREE.Mesh(deckGeometry(shape), toonMaterial({ color: deckTone }));
  heel.add(hull, deck);

  const sM = Rd.mastS, zMast = zOf(sM), fbMast = freeboard(sM);
  const rigMat = toonMaterial({ color: P.navy });
  const mast = new THREE.Mesh(small ? new THREE.CylinderGeometry(0.055, 0.075, Rd.mastH, 8) : new THREE.CylinderGeometry(0.1, 0.19, Rd.mastH, 8), rigMat);
  mast.position.set(0, fbMast + Rd.mastH / 2, zMast);
  const boomPivot = new THREE.Group();
  boomPivot.position.set(0, fbMast + Rd.boomY, zMast);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(small ? 0.045 : 0.12, small ? 0.045 : 0.12, Rd.boomLen, 6), rigMat);
  boom.rotation.x = Math.PI / 2;
  boom.position.z = Rd.boomLen / 2;
  boomPivot.add(boom);
  heel.add(mast, boomPivot);

  const main = new THREE.Mesh(sailGrid(8, 16), sailMaterial(P, sailTexture(P, team, 'main', teamIndex === 0)));
  const jib = new THREE.Mesh(sailGrid(7, 14), sailMaterial(P, sailTexture(P, team, 'jib', teamIndex === 0)));
  heel.add(main, jib, shrouds(P, shape, Rd));

  // Crew and deck gear (crewGear.js). The crew group is mirrored on each tack so the hikers and
  // the helmsman are always on the windward side.
  const skin = P.sail_cream.clone().lerp(P.shadow_warm, 0.42);
  const look = shirt => ({ shirt, trim: P.navy, skin, shorts: P.navy, capColor: P.navy });
  const crewMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const crew = new THREE.Group();
  const shirts = [P[team.crew], P.sail_cream];
  let tiller = null;
  if (!small) {
    const hikeSpots = [0.3, 0.345, 0.39, 0.435, 0.48, 0.525, 0.57, 0.615, 0.7];
    shirts.forEach((shirt, si) => {
      const spots = hikeSpots.filter((_, k) => k % 2 === si);
      const mesh = new THREE.InstancedMesh(figureGeometry(look(shirt), 'hike'), crewMat, spots.length);
      spots.forEach((s, k) => mesh.setMatrixAt(k, new THREE.Matrix4().makeTranslation(halfBeam(s) - 0.3, freeboard(s), zOf(s))));
      crew.add(mesh);
    });
    const grinders = new THREE.InstancedMesh(figureGeometry(look(P[team.crew]), 'grind'), crewMat, 2);
    // In the model they stand in the cockpit trench, behind its pedestals (the file's anchors).
    [0.47, 0.53].forEach((s, k) => grinders.setMatrixAt(k, new THREE.Matrix4().makeTranslation(
      ...(M?.anchors[`grinder${k}`] ?? [0, freeboard(s), zOf(s) + 0.62]))));
    const gear = deckGear(P, shape);
    const helm = new THREE.Mesh(figureGeometry(look(P.sail_cream), 'helm'), crewMat);
    helm.position.set(gear.wheelPos[0], freeboard(0.86), gear.wheelPos[2] + 0.62);
    crew.add(grinders, gear.wheel, helm, runner(P, shape));
    heel.add(crew, lifelines(P, shape));
    if (!M) heel.add(gear.hull);                      // the model has its own pedestals and winches
  } else {
    // Sitting out on the windward rail, legs over the side, the helmsman aft with the tiller
    // extension, all in the team's shirts.
    const spots = [...Rd.crew, Rd.helm];
    shirts.forEach((shirt, si) => {
      const mine = spots.filter((_, k) => k % 2 === si);
      const mesh = new THREE.InstancedMesh(figureGeometry(look(shirt), 'hike'), crewMat, mine.length);
      mine.forEach((s, k) => mesh.setMatrixAt(k, new THREE.Matrix4().makeTranslation(halfBeam(s) - 0.22, freeboard(s), zOf(s))));
      crew.add(mesh);
    });
    heel.add(crew);
    const tones = {
      side: deckTone.clone().lerp(P.sail_shade, 0.25), top: deckTone, window: P.navy.clone().lerp(P.sea_dark, 0.4),
      aft: P.sail_cream.clone().lerp(P.sail_shade, 0.75), well: P.sail_cream.clone().lerp(P.sail_shade, 0.8),
      coaming: deckTone.clone().lerp(P.shadow_warm, 0.15), steel: P.sail_shade.clone().multiplyScalar(0.85),
    };
    heel.add(new THREE.Mesh(cabinGeometry(P, shape, Rd.cabin, tones), toonMaterial({ vertexColors: true })));
    heel.add(new THREE.Mesh(cockpitGeometry(P, shape, Rd.cockpit, tones), toonMaterial({ vertexColors: true })));
    // The tiller: from the rudder head at the transom forward over the cockpit, to the helmsman.
    tiller = new THREE.Group();
    tiller.position.set(0, freeboard(0.985) + 0.22, zOf(0.985));
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.15), toonMaterial({ color: P.shadow_warm }));
    bar.position.z = -0.57;
    bar.rotation.x = -0.12;
    tiller.add(bar);
    heel.add(tiller);
    if (Rd.rails) heel.add(lifelines(P, shape, { h: 0.55, from: 0.1, to: 0.9, n: 5 }));
    if (opts.name) heel.add(nameDecals(P, shape, opts.name, team.stripe ?? 'navy'));
  }
  const yarns = telltales(P, small ? 0.5 : 1);
  heel.add(yarns.mesh);

  // The running rigging, which moves with the sails (setSails): the mainsheet from the boom down
  // to the cockpit and the working jib sheet from the clew to its lead on the deck, in vermilion
  // like the ropes in a2_onboard, and the vang from the boom to the foot of the mast in navy.
  // Thin lines, as the standing rig is: they show from the onboard camera and close alongside.
  const ropePos = new Float32Array(3 * 2 * 3);
  const ropeGeo = new THREE.BufferGeometry();
  ropeGeo.setAttribute('position', new THREE.BufferAttribute(ropePos, 3).setUsage(THREE.DynamicDrawUsage));
  const ropeCol = [];
  for (const c of [P.vermilion, P.vermilion, P.navy]) ropeCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
  ropeGeo.setAttribute('color', new THREE.Float32BufferAttribute(ropeCol, 3));
  const ropes = new THREE.LineSegments(ropeGeo, new THREE.LineBasicMaterial({ vertexColors: true }));
  ropes.frustumCulled = false;
  heel.add(ropes);

  const zTack = zOf(0.02), yTack = freeboard(0.02) + (small ? 0.1 : 0.3);
  const yHead = fbMast + Rd.forestay * Rd.mastH;
  const overlap = small ? 0.9 : 1.6;               // how far aft of the mast the jib's clew reaches
  const footLen = zMast + overlap - zTack;
  const clewUp = small ? 0.25 : 0.6;
  const sSheet = Math.min(0.96, sM + 0.85 * Rd.boomLen / shape.L);        // where the mainsheet comes down
  const sLead = Math.min(0.9, sM + (overlap + (small ? 1.0 : 2.6)) / shape.L);   // the jib sheet's lead, aft of the clew

  const kite = createSpinnaker(P, team, { zMast, fbMast, mastH: Rd.mastH, zBow: zOf(0.03), fbBow: freeboard(0.03), scale: Rd.mastH / HULL.mastH });
  heel.add(kite.group);

  // The shape of a sail beyond its camber: a flogging sail (flapping head to wind, or crossing in
  // a tack) loses its shape and ripples, worst at the leech; a sail whose windward telltale lifts
  // backs in a little at the luff.
  const flogAt = (u, v, t, flog, seed) => flog * Math.sin(u * 8 + v * 5 - t * 15 + seed) * (0.15 + u) * (1 - 0.4 * v);
  const luffAt = (u, luff) => luff * Math.max(0, 1 - u / 0.32);
  // The main's plan: the Cup boat's square top, or a small boat's pinhead with a little roach.
  const headChord = small ? 0.12 : 1.1, roach = small ? 0.3 : 1.6, headGap = small ? 0.2 : 0.6;

  let lastKey = '';
  let jibPoint = null;
  // m, j: { deg (off the centreline), side (+1 starboard, -1 port), flog 0..1, luff 0..1 };
  // kiteUp 0..1 lowers the jib as the spinnaker goes up. t animates any flogging.
  function setSails(m, j, kiteUp, t) {
    const live = m.flog > 0.01 || j.flog > 0.01 || m.luff > 0.05 || j.luff > 0.05;
    const key = `${m.deg.toFixed(1)}|${m.side}|${j.deg.toFixed(1)}|${j.side}|${kiteUp.toFixed(2)}`;
    if (!live && key === lastKey) return;
    lastKey = key;

    const sm = m.side, a = sm * m.deg * RAD;
    boomPivot.rotation.y = a + 0.02 * m.flog * Math.sin(t * 11);
    const y0 = fbMast + Rd.boomY + (small ? 0.05 : 0.15), y1 = fbMast + Rd.mastH - headGap;
    fillSail(main.geometry, (u, v, o) => {
      const chord = Math.max(headChord, Rd.boomLen * Math.pow(1 - v, 0.95) + roach * Math.sin(Math.PI * v));
      const ang = a + sm * 0.13 * v;                         // the leech twists open aloft
      const dx = Math.sin(ang), dz = Math.cos(ang);
      const shape = 4 * u * (1 - u) * (1 - 0.3 * v) * (1 - m.flog) - luffAt(u, m.luff) * 0.6;
      const camber = sm * 0.1 * chord * shape + chord * 0.07 * flogAt(u, v, t, m.flog, 0);
      o[0] = dx * u * chord + dz * camber;
      o[1] = y0 + v * (y1 - y0);
      o[2] = zMast + (small ? 0.06 : 0.15) + dz * u * chord - dx * camber;
    });

    const sj = j.side, aj = sj * j.deg * RAD;
    const hoist = Math.max(0.03, 1 - kiteUp);                // the jib comes down as the kite goes up
    jib.visible = kiteUp < 0.97;
    const hy = yTack + (yHead - yTack) * hoist, hz = zTack + (zMast - (small ? 0.1 : 0.3) - zTack) * hoist;
    const clew = [Math.sin(aj) * footLen, yTack + clewUp, zTack + Math.cos(aj) * footLen];
    jibPoint = (u, v, o) => {
      const lx = 0, ly = yTack + v * (hy - yTack), lz = zTack + v * (hz - zTack);
      const ex = clew[0] + v * (0 - clew[0]), ey = clew[1] + v * (hy - clew[1]), ez = clew[2] + v * (hz - clew[2]);
      const cx = ex - lx, cz = ez - lz, cl = Math.hypot(cx, cz) || 1;
      const shape = 4 * u * (1 - u) * (1 - 0.5 * v) * (1 - j.flog) - luffAt(u, j.luff) * 0.6;
      const camber = sj * 0.11 * cl * shape + cl * 0.08 * flogAt(u, v, t, j.flog, 2);
      o[0] = lx + cx * u + (cz / cl) * camber;
      o[1] = ly + (ey - ly) * u;
      o[2] = lz + cz * u - (cx / cl) * camber;
    };
    fillSail(jib.geometry, jibPoint);

    const yBoom = fbMast + Rd.boomY, onBoom = (k, o) => ropePos.set([Math.sin(a) * k * Rd.boomLen, yBoom, zMast + Math.cos(a) * k * Rd.boomLen], o);
    onBoom(0.85, 0); ropePos.set([0, freeboard(sSheet) + 0.08, zOf(sSheet)], 3);
    if (jib.visible) { ropePos.set(clew, 6); ropePos.set([sj * halfBeam(sLead) * 0.72, freeboard(sLead) + 0.06, zOf(sLead)], 9); }
    else ropePos.fill(0, 6, 12);
    onBoom(0.28, 12); ropePos.set([0, fbMast + 0.12, zMast + 0.1], 15);
    ropeGeo.attributes.position.needsUpdate = true;
  }
  const still = { deg: 9, side: -1, flog: 0, luff: 0 };
  setSails(still, still, 0, 0);

  // Sampling the swell for pitch and heave over the boat's length.
  const reach = shape.L / 3;

  // s: a boat view from simView.js: { x, y (north), hdg (deg), heel (deg, + to port),
  // main, jib, kite, side, rudder } in sim axes.
  function update(s, waves, t) {
    const x = s.x, z = -s.y;
    const h = s.hdg * RAD;
    const fx = Math.sin(h), fz = -Math.cos(h);
    const bow = heightAt(waves, x + fx * reach, z + fz * reach, t), stern = heightAt(waves, x - fx * reach, z - fz * reach, t);
    root.position.set(x, (bow + stern) * 0.3, z);
    root.rotation.y = -h;
    const [sx, sz] = slopeAt(waves, x, z, t);
    const pitch = Math.atan((bow - stern) / (reach * 2)) * 0.6;
    const roll = (sz * fx - sx * fz) * 0.3;               // water higher to starboard rolls her to port; the keel damps it
    heel.rotation.set(pitch, 0, s.heel * RAD + roll);
    crew.scale.x = s.side < 0 ? 1 : -1;                    // crew sit on the windward rail
    if (tiller) tiller.rotation.y = (s.rudder ?? 0) * 0.55;   // tiller to port turns her to starboard
    setSails(s.main, s.jib, s.kite, t);
    yarns.mesh.visible = jib.visible;
    if (jib.visible) yarns.place(jibPoint, t, s.jib);      // they stream, lift or droop with the trim
    kite.update(s.kite, s.side, t);
  }

  // How solid her sails are drawn, 1 (as painted) down to about 0.25 (a thin screen): cameras.js
  // thins a rival's sails when they come between the camera and your boat.
  // Her mast and boom go with them once the sails are mostly gone: a bare spar across the
  // picture reads worse than none.
  const fade = v => {
    for (const m of [main, jib, kite.sail]) m.material.uniforms.uFade.value = v;
    mast.visible = boomPivot.visible = ropes.visible = v > 0.5;
  };

  return { root, heel, update, fade, team, sails: [main, jib, kite.sail], dims: { L: shape.L, B: shape.B, small, camera: Rd.camera ?? 1 } };
}
