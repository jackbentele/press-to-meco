// Bakes the sim's wind field into a small texture the water shader reads, so the gusts painted on
// the water are exactly the gusts the boats feel. The sim's wind.sample(x, y, t) is the only
// source; nothing about puffs or shifts is re-implemented here.
//
// Texel: R = TWS / 30 kn, G/B = downwind unit vector in three.js xz (x east, z south), 0..1.
// The texture covers `extent` metres square around a centre that is snapped to whole texels.

import * as THREE from 'three';

const RAD = Math.PI / 180;
export const MAX_TWS = 30;

// 3.2 km square (50 m texels, still four or more across the smallest puff), so the chase camera
// sees patches well out toward the horizon, as the frames paint them.
export function createWindTexture(wind, { size = 64, extent = 3200 } = {}) {
  const data = new Uint8Array(size * size * 4);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  const texel = extent / size;
  const base = (wind.baseTwd + 180) * RAD;
  const uniforms = {
    uWindTex: { value: tex },
    uWindOrigin: { value: new THREE.Vector2() },
    uWindExtent: { value: extent },
    uBaseTws: { value: wind.baseTws },
    uBaseDir: { value: new THREE.Vector2(Math.sin(base), -Math.cos(base)) },
  };

  // A whole bake is 4096 wind samples, several milliseconds of main thread, so the frame loop
  // spreads it over frames: begin() fixes the centre and the moment, advance(rows) samples that
  // many more rows into a staging copy, and the finished field replaces the texture in one go,
  // so the water never shows half of one bake and half of the next.
  const staged = new Uint8Array(size * size * 4);
  let job = null;   // { ox, oz, t, row }

  // cx, cz: three.js world position to centre on (the camera's focus). t: sim time (s).
  function begin(cx, cz, t) {
    // A building breeze (a venue's trend) moves the base the water paints its gusts against, so
    // puffs stay puffs while the whole sea darkens with the stronger wind.
    if (wind.baseAt) uniforms.uBaseTws.value = wind.baseAt(t).tws;
    job = {
      ox: Math.round(cx / texel) * texel - extent / 2,
      oz: Math.round(cz / texel) * texel - extent / 2,
      t, row: 0,
    };
  }

  // Bakes up to `rows` more rows; true once the new field is on the texture.
  function advance(rows) {
    if (!job) return true;
    const { ox, oz, t } = job;
    for (const end = Math.min(size, job.row + rows); job.row < end; job.row++) {
      const j = job.row, z = oz + (j + 0.5) * texel;
      for (let i = 0; i < size; i++) {
        const x = ox + (i + 0.5) * texel;
        const s = wind.sample(x, -z, t);            // sim axes: y is north = -z
        const a = (s.twd + 180) * RAD;
        const o = (j * size + i) * 4;
        staged[o] = Math.min(255, (s.tws / MAX_TWS) * 255);
        staged[o + 1] = (Math.sin(a) * 0.5 + 0.5) * 255;
        staged[o + 2] = (-Math.cos(a) * 0.5 + 0.5) * 255;
        staged[o + 3] = 255;
      }
    }
    if (job.row < size) return false;
    data.set(staged);
    uniforms.uWindOrigin.value.set(ox, oz);
    tex.needsUpdate = true;
    job = null;
    return true;
  }

  // The whole field at once, for boot.
  function bake(cx, cz, t) {
    begin(cx, cz, t);
    advance(size);
  }

  // ?debug=1: draw the speed channel into a 2D canvas, relative to the base TWS.
  function drawDebug(canvas) {
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let k = 0; k < size * size; k++) {
      const tws = (data[k * 4] / 255) * MAX_TWS;
      const g = Math.max(-1, Math.min(1, (tws - wind.baseTws) / (wind.baseTws * 0.35)));
      img.data[k * 4] = 128 - g * 110;
      img.data[k * 4 + 1] = 140 - g * 60;
      img.data[k * 4 + 2] = 160 + g * 70;
      img.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  return { tex, uniforms, bake, begin, advance, drawDebug, size, extent, get busy() { return job !== null; } };
}
