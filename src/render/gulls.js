// Gulls: a few cream birds with dark wingtips wheeling over the course. Two keep company with
// your boat, circling loosely over the water just ahead of her bow, where the chase view sees them; three hang round the committee boat and two
// round the windward mark. They glide most of the time, banked into their circles, and every so
// often flap a few beats to climb back up. Drawn a little bigger than life, so they read.
//
// Local bird axes: forward -Z, right +X, up +Y.

import * as THREE from 'three';
import { toonMaterial } from './boatMesh.js';
import { heightAt } from './waves.js';

const SIZE = 1.5;      // drawn this much bigger than a real herring gull (1.4 m wingspan)

function birdMeshes(P) {
  const body = new THREE.Group();
  const cream = toonMaterial({ color: P.sail_cream.clone().lerp(new THREE.Color(1, 1, 1), 0.3) });
  const grey = toonMaterial({ color: P.sail_shade }), dark = toonMaterial({ color: P.navy, side: THREE.DoubleSide });
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), cream);
  torso.scale.set(1, 0.9, 2.6);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), cream);
  head.position.set(0, 0.04, -0.27);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.09, 5), toonMaterial({ color: P.mustard }));
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.03, -0.37);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 4), cream);
  tail.rotation.x = Math.PI / 2;
  tail.scale.set(1, 1, 0.3);
  tail.position.set(0, 0, 0.3);
  body.add(torso, head, beak, tail);
  // A wing: a grey inner panel and an outer one with a dark tip, hinged at the shoulder. The
  // outer panel has its own hinge at the wrist, so a downstroke bends.
  const wing = sx => {
    const shoulder = new THREE.Group();
    const inner = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(sx * 0.32, 0, -0.08), new THREE.Vector3(sx * 0.32, 0, 0.1),
      new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(sx * 0.32, 0, 0.1), new THREE.Vector3(0, 0, 0.12),
    ]), grey);
    inner.material.side = THREE.DoubleSide;
    const wrist = new THREE.Group();
    wrist.position.x = sx * 0.32;
    const outer = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -0.08), new THREE.Vector3(sx * 0.26, 0, -0.02), new THREE.Vector3(sx * 0.2, 0, 0.06),
      new THREE.Vector3(0, 0, -0.08), new THREE.Vector3(sx * 0.2, 0, 0.06), new THREE.Vector3(0, 0, 0.1),
    ]), grey);
    const tip = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(sx * 0.2, 0, -0.035), new THREE.Vector3(sx * 0.4, 0, 0.0), new THREE.Vector3(sx * 0.2, 0, 0.06),
    ]), dark);
    wrist.add(outer, tip);
    shoulder.add(inner, wrist);
    for (const m of [inner, outer, tip]) m.geometry.computeVertexNormals();
    return { shoulder, wrist };
  };
  const L = wing(-1), R = wing(1);
  body.add(L.shoulder, R.shoulder);
  body.scale.setScalar(SIZE);
  return { root: body, L, R };
}

// marks: the course's marks (course.js, world sim coords). scale: the boat's camera scale.
export function createGulls({ P, marks, scale = 1, seed = 3 }) {
  let s = (seed * 7919 + 13) % 233280;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const group = new THREE.Group();
  const committee = marks.find(m => m.kind === 'committee'), windward = marks.find(m => m.kind === 'windward');
  const birds = [];
  const add = (anchor, r, h) => {
    const m = birdMeshes(P);
    group.add(m.root);
    birds.push({
      m, anchor, r: r * (0.8 + rnd() * 0.5), h: h * (0.8 + rnd() * 0.5), a: rnd() * 6.28,
      w: (0.18 + rnd() * 0.12) * (rnd() < 0.5 ? -1 : 1), flapT: rnd() * 4, phase: rnd() * 6.28,
      ax: 0, ay: 0, init: false,
    });
  };
  const near = 0.5 + 0.5 * scale, ahead = 30 * near;
  for (let k = 0; k < 2; k++) add('you', 22 * near, 11 * near);
  for (let k = 0; k < 3; k++) add(committee, 18, 9);
  for (let k = 0; k < 2; k++) add(windward, 16, 8);

  // dt: frame seconds; t: sim time; you: your boat (sim x, y, hdg); waves: for the bob of a bird
  // that dips low. running: false while the clock holds (they still breathe, but don't travel).
  function update(dt, t, you, waves, running = true) {
    const step = running ? dt : 0;
    for (const b of birds) {
      // The point it circles: your boat (followed lazily), or a mark that stays put.
      const fwd = (you.hdg ?? 0) * Math.PI / 180;
      const tx = b.anchor === 'you' ? you.x + Math.sin(fwd) * ahead : b.anchor.x;
      const ty = b.anchor === 'you' ? you.y + Math.cos(fwd) * ahead : b.anchor.y;
      if (!b.init) { b.ax = tx; b.ay = ty; b.init = true; }
      const k = Math.min(1, step / 5);
      b.ax += (tx - b.ax) * k; b.ay += (ty - b.ay) * k;
      b.a += b.w * step;
      // Glide most of the time; flap for a second or so every few seconds, climbing a little.
      b.flapT -= step;
      if (b.flapT < -1.2) b.flapT = 2.5 + rnd() * 4;
      const flapping = b.flapT < 0;
      const climb = flapping ? 0.6 : -0.15;
      b.h = Math.max(4, Math.min(16, b.h + climb * step * 0.6));
      const x = b.ax + Math.cos(b.a) * b.r, y = b.ay + Math.sin(b.a) * b.r;
      const z = -y;
      const hgt = b.h + Math.sin(t * 0.7 + b.phase) * 0.6;
      const r = b.m.root;
      r.position.set(x, hgt + heightAt(waves, x, z, t) * 0.2, z);
      // Heading along the circle (tangent), banked into the turn.
      const vx = -Math.sin(b.a) * b.w, vy = Math.cos(b.a) * b.w;
      r.rotation.set(0, 0, 0);
      r.rotation.order = 'YXZ';
      r.rotation.y = Math.atan2(-vx, vy);                // forward (-Z) along the velocity ((vx, -vy) in xz)
      r.rotation.z = Math.sign(b.w) * 0.35;              // anticlockwise (w > 0) is a left turn: left wing down
      const beat = flapping ? Math.sin(t * 11 + b.phase) : 0;
      const glide = 0.12;   // a gull's shallow M: shoulders up, wrists down
      b.m.L.shoulder.rotation.z = -(glide + beat * 0.55);
      b.m.R.shoulder.rotation.z = glide + beat * 0.55;
      b.m.L.wrist.rotation.z = glide * 1.6 - beat * 0.25;
      b.m.R.wrist.rotation.z = -(glide * 1.6 - beat * 0.25);
    }
  }

  return { group, update };
}
