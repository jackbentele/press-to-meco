// The symmetric spinnaker of a 2000s Cup boat: a big ballooned sail flown from a pole on the
// windward side, its clew out to leeward, in bold radial team panels (a2_downwind, a2_gate).
// The sim hoists it by itself past 105 degrees true wind angle and drops it below 95 (b.kite,
// 0..1); here it grows out of the bow as it goes up and the jib comes down (boatMesh.js).
//
// Local boat axes, as boatMesh.js: forward -Z, starboard +X, up +Y.

import * as THREE from 'three';
import { toonMaterial, sailMaterial, sailGrid, fillSail } from './boatMesh.js';

const hex = c => '#' + c.getHexString();

// The poster's three accents, so every kite gets its team's two plus the one they don't use
// (the player's: vermilion, navy and mustard, as in a2_downwind).
const ACCENTS = ['vermilion', 'navy', 'mustard'];

function kiteTexture(P, team) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  // A boat with its own kite colours (classes.js render.you.kite: [accent, third]) flies those:
  // Wave's is green and white, like the rest of her.
  const accent = team.kite?.[0] ?? (team.hull === 'sail_cream' || team.hull === team.panel ? 'navy' : team.hull);
  const third = team.kite?.[1] ?? ACCENTS.find(a => a !== team.panel && a !== accent) ?? 'vermilion';
  // Navy cloth would go black where the kite curves away from the sun; the frames paint those
  // panels a brighter blue, so the kite's navy leans toward sea_mid.
  const cloth = k => (k === 'navy' ? P.navy.clone().lerp(P.sea_mid, 0.6) : P[k]);
  const colours = [third, 'sail_cream', team.panel, 'sail_cream', accent, 'sail_cream'].map(cloth);
  // Radial wedges fanning down from the head (top centre), as in the style frames, over a band
  // of the second accent across the foot.
  const n = 9;
  // The fan doesn't reach the canvas edges near the head, so the outer panels are first painted
  // out to the sides (unpainted canvas is transparent black, and drew as black strips).
  g.fillStyle = hex(colours[0]);
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = hex(colours[(n - 1) % colours.length]);
  g.fillRect(128, 0, 128, 256);
  for (let k = 0; k < n; k++) {
    g.fillStyle = hex(colours[k % colours.length]);
    g.beginPath();
    g.moveTo(128, -40);
    g.lineTo(-60 + (k / n) * 376, 256);
    g.lineTo(-60 + ((k + 1) / n) * 376, 256);
    g.closePath(); g.fill();
  }
  g.fillStyle = hex(cloth(accent));
  g.fillRect(0, 200, 256, 56);                             // the foot band
  g.fillStyle = hex(P.sail_cream);
  g.fillRect(0, 194, 256, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

// scale: the rig's size against the Cup boat's (mast heights); every offset below is the Cup
// boat's, scaled by it.
export function createSpinnaker(P, team, { zMast, fbMast, mastH, zBow, fbBow, scale = 1 }) {
  const k = scale;
  const group = new THREE.Group();
  // Shaded like the main and jib (boatMesh.js sailMaterial): the shadow side is one flat band,
  // so the kite's navy panels stay navy in shade instead of going black.
  const sail = new THREE.Mesh(sailGrid(9, 12), sailMaterial(P, kiteTexture(P, team)));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 6), toonMaterial({ color: P.navy }));
  group.add(sail, pole);
  group.visible = false;

  const head = new THREE.Vector3(0, fbMast + mastH * 0.94, zMast - 0.35 * k);
  const stow = new THREE.Vector3(0, fbBow + 0.6 * k, zBow + 1.5 * k);
  const poleRoot = new THREE.Vector3(0, fbMast + 2.6 * k, zMast - 0.2 * k);
  const T = new THREE.Vector3(), C = new THREE.Vector3(), L = new THREE.Vector3(), R = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  // hoist: 0..1 how far up it is; side: the side the sails are on (leeward), +1 starboard.
  function update(hoist, side, t) {
    group.visible = hoist > 0.02;
    if (!group.visible) return;
    const e = hoist * hoist * (3 - 2 * hoist);
    const w = -side;                                       // the pole goes to windward
    // A Cup boat's kite is huge (about 450 m²) and flies well forward of the bow.
    T.set(w * 4.6 * k, fbMast + 2.9 * k, zMast - 7.8 * k);             // tack, at the pole end
    C.set(side * 9.0 * k, fbMast + 3.4 * k, zMast - 9.5 * k);          // clew, out to leeward and forward
    const breathe = (0.2 * Math.sin(t * 2.3) + 0.1 * Math.sin(t * 5.1)) * k;
    fillSail(sail.geometry, (u, v, o) => {
      // Luff and leech bow out into broad shoulders about 45% of the way up, so the kite reads
      // as the big round sail of the frames, not a triangle.
      const shoulder = 4.5 * k * Math.sin(Math.PI * Math.pow(v, 0.85));
      L.lerpVectors(T, head, v);
      R.lerpVectors(C, head, v);
      L.x += w * shoulder;
      R.x += side * shoulder;
      p.lerpVectors(L, R, u);
      const belly = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.15 + v * 0.95)), 0.8);
      p.z -= (8.5 * k + breathe) * belly * (1 - 0.3 * v);   // ballooned forward
      p.x += side * 3.0 * k * belly;                         // and out to leeward
      p.y += 1.8 * k * belly * (1 - v);                      // the foot lifts
      p.lerpVectors(stow, p, e);                             // grows out of the bow as it's hoisted
      o[0] = p.x; o[1] = p.y; o[2] = p.z;
    });
    // pole from the mast to the tack
    const tip = T.clone().lerp(stow, 1 - e);
    const mid = poleRoot.clone().add(tip).multiplyScalar(0.5);
    const dir = tip.clone().sub(poleRoot);
    pole.position.copy(mid);
    pole.scale.set(1, dir.length(), 1);
    pole.quaternion.setFromUnitVectors(up, dir.normalize());
  }

  return { group, sail, update };
}
