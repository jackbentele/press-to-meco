// The painted coast: Higgsfield strips (assets/horizon/) on arcs of a cylinder around the camera
// (main.js moves the group with it), standing on the horizon. Each venue lays its own strips
// (src/venues.js). The procedural ridges in scenery.js are the fallback if the images fail to
// load.
//
// A strip's spans map the painting's width (u) to compass degrees from upwind, piecewise linear,
// so a lighthouse can keep its painted shape while the dunes either side are stretched to fill
// the arc. Spans may use only part of a painting, so one painting can be laid as two strips with
// open water between (San Francisco's Alcatraz). Its height comes from deg (how high the
// painting's top stands, seen from the course) or, for the original strips, from squash (a share
// of the painting's height at its arc length). fade softens a strip's ends into the haze over
// that many degrees (one number for both ends, or [left, right]), for paintings that stop on a
// hillside instead of tapering to the sea.

import * as THREE from 'three';

const RAD = Math.PI / 180;

// Textures and sizes load once and are shared by every venue: preload() at boot behind the
// start screen, and createHorizon() picks them up when the race is built.
let metaP = null;
const texP = new Map();
function meta() {
  return (metaP ??= fetch('./assets/horizon/horizon.json').then(r => {
    if (!r.ok) throw new Error(`horizon.json: ${r.status}`);
    return r.json();
  }));
}
function texture(file, anisotropy) {
  if (!texP.has(file)) {
    texP.set(file, new THREE.TextureLoader().loadAsync(`./assets/horizon/${file}.png`).then(tex => {
      tex.anisotropy = anisotropy;
      return tex;
    }));
  }
  return texP.get(file);
}

// Starts loading every strip the venues use. Failures surface later, in createHorizon.
export function preloadHorizons(venues, anisotropy = 8) {
  meta().catch(() => {});
  for (const v of venues) for (const s of v.horizon) texture(s.file, anisotropy).catch(() => {});
}

// u along the painting at azimuth az (deg from upwind), from a strip's spans [[u, az], ...]
// (az increasing; u may run either way, which mirrors the painting).
function uAt(spans, az) {
  for (let k = 0; k < spans.length - 1; k++) {
    const [u0, a0] = spans[k], [u1, a1] = spans[k + 1];
    if (az <= a1 || k === spans.length - 2) return u0 + (u1 - u0) * (az - a0) / (a1 - a0);
  }
  return spans[0][0];
}

function arcGeometry({ spans, radius, height }, upwind) {
  // Vertices at every knot, and enough between them that the arc stays round.
  const azs = [];
  for (let k = 0; k < spans.length - 1; k++) {
    const a0 = spans[k][1], a1 = spans[k + 1][1];
    const n = spans.length === 2 ? 96 : Math.max(2, Math.ceil((a1 - a0) / 0.75));
    for (let i = 0; i < n; i++) azs.push(a0 + (a1 - a0) * (i / n));
  }
  azs.push(spans[spans.length - 1][1]);

  const pos = [], uv = [], arc = [], idx = [];
  const first = azs[0], len = azs[azs.length - 1] - first;
  for (const a of azs) {
    const az = (upwind + a) * RAD;
    const x = Math.sin(az) * radius, z = -Math.cos(az) * radius;
    const u = uAt(spans, a);
    pos.push(x, -3, z, x, height - 3, z);   // the waterline sits a touch under the sea
    uv.push(u, 0, u, 1);
    arc.push((a - first) / len, (a - first) / len);   // 0..1 along the arc, for fade
  }
  for (let i = 0; i < azs.length - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('arc', new THREE.Float32BufferAttribute(arc, 1));
  geo.setIndex(idx);
  return geo;
}

// The painting, faded toward the horizon colour by haze (0..1): further strips sit further back.
// fade: [left, right] shares of the arc over which its ends soften away.
function stripMaterial(map, hazeColor, haze, fade) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map }, cHaze: { value: hazeColor }, uHaze: { value: haze },
      uFade: { value: new THREE.Vector2(...fade) },
    },
    vertexShader: /* glsl */ `
      attribute float arc;
      varying vec2 vUv;
      varying float vArc;
      void main() { vUv = uv; vArc = arc; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 cHaze;
      uniform float uHaze;
      uniform vec2 uFade;
      varying vec2 vUv;
      varying float vArc;
      void main() {
        vec4 c = texture2D(map, vUv);
        if (uFade.x > 0.0) c.a *= smoothstep(0.0, uFade.x, vArc);
        if (uFade.y > 0.0) c.a *= smoothstep(0.0, uFade.y, 1.0 - vArc);
        if (c.a < 0.02) discard;
        gl_FragColor = vec4(mix(c.rgb, cHaze, uHaze), c.a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

// venue: from src/venues.js. P: the venue's palette (its horizon colour hazes the strips).
export async function createHorizon({ venue, P, upwind, anisotropy = 8 }) {
  const m = await meta();
  const group = new THREE.Group();
  for (const s of venue.horizon) {
    const tex = await texture(s.file, anisotropy);
    const info = m[s.file];
    if (!info) throw new Error(`horizon.json has no ${s.file}`);
    const span = s.spans[s.spans.length - 1][1] - s.spans[0][1];
    const height = s.deg !== undefined
      ? Math.tan(s.deg * RAD) * s.radius
      : (info.height / info.width) * span * RAD * s.radius * s.squash;
    const fade = (Array.isArray(s.fade) ? s.fade : [s.fade ?? 0, s.fade ?? 0]).map(d => d / span);
    const mat = s.haze || s.fade
      ? stripMaterial(tex, P.sky_horizon, s.haze ?? 0, fade)
      : new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.02, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(arcGeometry({ ...s, height }, upwind), mat);
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  return group;
}
