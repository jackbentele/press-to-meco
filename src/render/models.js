// The yacht's solid parts, built in Blender: the hull, deck and cockpit trench, deck gear and the
// crew in their three poses. tools/blender/build_boat.py makes assets/models/boat.blend (the
// editable source) and exports assets/models/boat.json, which this reads. Each part carries a
// colour role (hull, deck, deck_dark, navy, steel; shirt, trim, skin, shorts, cap) that the
// game paints per team, and the file's anchors mark where the grinders stand.
//
// Until loadBoatModels() succeeds, boatModels() is null and boatMesh.js / crewGear.js build
// the older procedural boat instead, so a missing or broken file never stops the game.

import * as THREE from 'three';

let models = null;

function bytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}

export async function loadBoatModels(url = './assets/models/boat.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const data = await res.json();
  const parts = {};
  for (const [name, p] of Object.entries(data.parts)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bytes(p.pos)), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bytes(p.nrm)), 3));
    if (p.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bytes(p.uv)), 2));
    g.setIndex(new THREE.BufferAttribute(p.wide ? new Uint32Array(bytes(p.idx)) : new Uint16Array(bytes(p.idx)), 1));
    g.computeBoundingSphere();
    parts[name] = { geo: g, role: p.role };
  }
  models = { parts, anchors: data.anchors || {} };
  return models;
}

export const boatModels = () => models;

// Several parts as one geometry with a colour attribute, each part painted by its role from
// colours ({ role: THREE.Color }), so a whole deck or a figure is a single draw call.
export function paintedGeometry(names, colours) {
  const list = names.map(n => models.parts[n]).filter(Boolean);
  const nv = list.reduce((k, p) => k + p.geo.attributes.position.count, 0);
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = [];
  let o = 0;
  for (const p of list) {
    const g = p.geo, n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    const c = colours[p.role] || new THREE.Color(1, 0, 1);
    for (let i = 0; i < n; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    for (const k of g.index.array) idx.push(k + o);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(nv < 65536 ? new THREE.Uint16BufferAttribute(idx, 1) : new THREE.Uint32BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}
