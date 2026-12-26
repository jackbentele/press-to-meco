// The four cameras, all on one PerspectiveCamera:
//   chase    behind and above the boat, swinging round smoothly through tacks (style_a_chase)
//   orbit    drag to circle the boat, scroll or pinch to zoom; it follows the boat
//   topdown  straight down, upwind at the top of the screen, scroll to change height (a2_topdown)
//   onboard  at the helm on the windward side, heeling with the boat (a2_onboard)
// Keys: C cycles, 1-4 pick one. Read by e.code, so keyboard layout doesn't matter.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const RAD = Math.PI / 180;
export const MODES = ['chase', 'orbit', 'topdown', 'onboard'];
const FOV = { chase: 48, orbit: 50, topdown: 35, onboard: 68 };

// dims: the boat followed (boatMesh.js dims: { L, B, small, camera }). Chase and orbit distances
// are the Cup boat's times dims.camera, and the onboard view sits over a small boat's tiller.
export function createCameras(canvas, startMode = 'chase', startTopHeight = 380, dims = { camera: 1 }) {
  const K = dims.camera ?? 1;
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 40000);
  camera.up.set(0, 1, 0);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enabled = false;
  orbit.enableDamping = true;
  orbit.maxPolarAngle = 88 * RAD;
  orbit.minDistance = 12 * K;
  orbit.maxDistance = 900;
  orbit.enablePan = false;

  let mode = MODES.includes(startMode) ? startMode : 'chase';
  let chaseYaw = null, chaseSide = 1, chaseZoom = 1, topHeight = startTopHeight;
  const lastFocus = new THREE.Vector3();
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3();
  const boatUp = new THREE.Vector3(), q = new THREE.Quaternion();
  let snap = true;              // jump straight to the new view on the first frame of a mode

  function setMode(m) {
    if (!MODES.includes(m) || m === mode) return;
    mode = m;
    snap = true;
    orbit.enabled = m === 'orbit';
    camera.up.set(0, 1, 0);
    if (m === 'orbit') orbit.target.copy(lastFocus);
    camera.fov = FOV[m];
    camera.updateProjectionMatrix();
  }

  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyC') setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[e.code];
    if (n !== undefined) setMode(MODES[n]);
  });
  // Zoom the current camera out by factor f (under 1 zooms in).
  const orbitOff = new THREE.Vector3();
  function zoomBy(f) {
    if (mode === 'chase') chaseZoom = THREE.MathUtils.clamp(chaseZoom * f, 0.45, 3.5);
    if (mode === 'topdown') topHeight = THREE.MathUtils.clamp(topHeight * f, 90, 1600);
    if (mode === 'orbit') {
      orbitOff.subVectors(camera.position, orbit.target);
      orbitOff.setLength(THREE.MathUtils.clamp(orbitOff.length() * f, orbit.minDistance, orbit.maxDistance));
      camera.position.copy(orbit.target).add(orbitOff);
    }
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault();          // also stops the trackpad's two-finger swipe-back
    if (mode !== 'orbit') zoomBy(Math.exp(e.deltaY * 0.0015));   // orbit zooms itself
  }, { passive: false });
  // Safari reports a trackpad pinch as gesture events and zooms the whole page with them
  // (Chrome sends a ctrl+wheel instead, handled above). Take them over everywhere, so the page
  // never zooms, and on the canvas zoom the camera: fingers apart moves in.
  let pinch = 1;
  const gesture = { passive: false };
  document.addEventListener('gesturestart', e => { e.preventDefault(); pinch = e.scale || 1; }, gesture);
  document.addEventListener('gesturechange', e => {
    e.preventDefault();
    if (e.target === canvas && e.scale > 0) zoomBy(pinch / e.scale);
    pinch = e.scale || 1;
  }, gesture);
  document.addEventListener('gestureend', e => e.preventDefault(), gesture);

  camera.fov = FOV[mode];
  camera.updateProjectionMatrix();
  orbit.enabled = mode === 'orbit';

  // boat: the boat view (root, heel); s: its interpolated state; twd: wind direction (deg).
  function update(dt, boat, s, twd) {
    const focus = tmp.copy(boat.root.position);
    focus.y = 0;
    const h = s.hdg * RAD;
    if (chaseYaw === null) chaseYaw = h;
    let dy = h - chaseYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    chaseYaw += dy * Math.min(1, dt / 1.1);
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);

    // Chase sits off the windward quarter (as in style_a_chase), so the sails show their face,
    // and slides across to the new windward side through a tack.
    const windward = s.side < 0 ? 1 : -1;
    chaseSide += (windward - chaseSide) * Math.min(1, dt / 1.6);
    if (mode === 'chase') {
      const fx = Math.sin(chaseYaw), fz = -Math.cos(chaseYaw);
      const rx = -fz, rz = fx;                                   // starboard, in world xz
      // Low enough, and looking low enough, that the hull sits clear above the key strip and the
      // instrument panel, which take the bottom 30% of the window.
      const dist = 44 * K * chaseZoom, height = 16.5 * K * Math.pow(chaseZoom, 0.85), lat = 0.36 * dist * chaseSide;
      camera.position.lerp(up.set(focus.x - fx * dist + rx * lat, height, focus.z - fz * dist + rz * lat), k);
      camera.up.set(0, 1, 0);
      camera.lookAt(look.set(focus.x + fx * 14 * K, 4.2 * K, focus.z + fz * 14 * K));
    } else if (mode === 'topdown') {
      const a = twd * RAD;
      camera.up.set(Math.sin(a), 0, -Math.cos(a));   // upwind is up the screen
      camera.position.lerp(look.set(focus.x, topHeight, focus.z), k);
      camera.lookAt(focus.x, 0, focus.z);
    } else if (mode === 'onboard') {
      const side = s.side < 0 ? 1 : -1;               // windward side, opposite the sails
      boat.heel.updateWorldMatrix(true, false);
      // From the windward quarter, over the helmsman's shoulder: far enough out that the jib luff
      // and its telltales show to windward of the mast instead of hiding behind the main, and
      // leaning out over the rail and up a little, so he sits at the lower inboard corner of the
      // frame rather than square in the middle of it (a2_onboard).
      // A small boat: sitting out beside the helmsman at the tiller, looking up the deck at the jib.
      if (dims.small) camera.position.copy(boat.heel.localToWorld(look.set(side * (dims.B / 2 + 0.35), 1.85, 0.3 * dims.L + 1.3)));
      else camera.position.copy(boat.heel.localToWorld(look.set(side * 1.95, 3.7, 10.8)));
      boat.heel.getWorldQuaternion(q);
      boatUp.set(0, 1, 0).applyQuaternion(q);
      camera.up.copy(up.set(0, 1, 0).lerp(boatUp, 0.25).normalize());   // a hint of heel, not all of it
      if (dims.small) camera.lookAt(boat.heel.localToWorld(look.set(-side * 0.2, 2.6, -1.2 * dims.L)));
      else camera.lookAt(boat.heel.localToWorld(look.set(-side * 0.4, 7.5, -14)));
    } else if (mode === 'orbit') {
      if (!snap) {
        const d = look.set(focus.x - lastFocus.x, 0, focus.z - lastFocus.z);   // follow in xz only
        camera.position.add(d);
        orbit.target.add(d);
      } else {
        // Start from the leeward quarter, whatever the last camera was (onboard would put it
        // inside the hull, and the minimum distance would then push it under the water).
        const fx = Math.sin(h), fz = -Math.cos(h);
        orbit.target.set(focus.x, 9 * K, focus.z);
        camera.position.set(focus.x - (fx * 45 + fz * 30 * -windward) * K, 16 * K, focus.z - (fz * 45 - fx * 30 * -windward) * K);
      }
      orbit.update();
    }
    lastFocus.copy(focus);
    lastFocus.y = 7 * K;
    snap = false;
  }

  // Rivals whose sails stand between the camera and your boat, or loom in the foreground, are
  // thinned (boatMesh.js fade) so they never wall off the view. boats: every boat's mesh, yours
  // first. Only the chase and orbit cameras look past other boats this way.
  const veils = [];
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function clearView(boats, dt) {
    const me = boats[0].root.position, cx = camera.position.x, cz = camera.position.z;
    const sx = me.x - cx, sz = me.z - cz, D2 = sx * sx + sz * sz, D = Math.sqrt(D2) || 1;
    const on = mode === 'chase' || mode === 'orbit';
    for (let i = 1; i < boats.length; i++) {
      const b = boats[i], rx = b.root.position.x - cx, rz = b.root.position.z - cz;
      const R = b.dims.L;                                  // her rig sweeps about a boat length
      let want = 1;
      if (on) {
        const along = (rx * sx + rz * sz) / D2;            // 0 at the camera, 1 at your boat
        const off = Math.abs(rx * sz - rz * sx) / D;       // metres off the line of sight
        const near = Math.hypot(rx, rz) / D;
        const inWay = along > -0.1 && along < 0.9 ? smooth(0.45 * R, 1.1 * R, off) : 1;
        const looming = along > -0.1 ? smooth(0.4, 0.7, near) : 1;
        want = 0.25 + 0.75 * Math.min(inWay, looming);
      }
      const v = veils[i] === undefined ? want : veils[i] + (want - veils[i]) * Math.min(1, dt * 5);
      if (v !== veils[i]) { veils[i] = v; b.fade(v > 0.995 ? 1 : v); }
    }
  }

  return {
    camera, update, setMode, clearView,
    get mode() { return mode; },
    shift(dx, dz) { camera.position.x += dx; camera.position.z += dz; orbit.target.x += dx; orbit.target.z += dz; lastFocus.x += dx; lastFocus.z += dz; },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); },
  };
}
