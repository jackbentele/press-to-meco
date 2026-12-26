// Gerstner waves, shared by the water shader (as uniforms) and the boats' bob (in JS), so a hull
// rides the same swell that is drawn. Coordinates are three.js world metres: x east, z south.
// The shader fades the waves out with distance; boats near the camera use them at full height.

const RAD = Math.PI / 180;
const G = 9.81;

// Relative to downwind: heading offset (deg), wavelength (m), steepness.
const SPECTRUM = [
  { off: 0, len: 38, steep: 0.55 },
  { off: 28, len: 23, steep: 0.5 },
  { off: -35, len: 14, steep: 0.45 },
  { off: 62, len: 8.5, steep: 0.35 },
];

// twd: compass direction the wind blows from; tws in knots; count drops the shortest waves on Low.
// sea: the venue's water (venues.js), { len, steep } scaling every wave's length and steepness;
// a shallow bay kicks up a shorter, steeper chop than open water.
export function makeWaves(twd, tws, count = 4, sea = {}) {
  const strength = Math.min(1, Math.max(0.12, (tws - 2) / 16));
  const lenK = sea.len ?? 1, steepK = sea.steep ?? 1;
  return SPECTRUM.map((w, i) => {
    const a = (twd + 180 + w.off) * RAD;          // compass heading the wave travels toward
    const k = (2 * Math.PI) / (w.len * lenK);
    const amp = i < count ? ((w.steep * steepK) / k) * 0.18 * strength : 0;
    return {
      dir: [Math.sin(a), -Math.cos(a)],           // compass to three.js xz (north is -z)
      k,
      amp,                                         // vertical amplitude (m)
      h: Math.min(amp * 1.1, 0.8 / (k * SPECTRUM.length)), // horizontal (Gerstner) amplitude
      w: Math.sqrt(G * k),                         // angular frequency
    };
  });
}

export function heightAt(waves, x, z, t) {
  let y = 0;
  for (const v of waves) y += v.amp * Math.sin(v.k * (v.dir[0] * x + v.dir[1] * z) - v.w * t);
  return y;
}

// Surface slope (dh/dx, dh/dz), for pitching and rolling a hull.
export function slopeAt(waves, x, z, t) {
  let sx = 0, sz = 0;
  for (const v of waves) {
    const c = v.amp * v.k * Math.cos(v.k * (v.dir[0] * x + v.dir[1] * z) - v.w * t);
    sx += v.dir[0] * c;
    sz += v.dir[1] * c;
  }
  return [sx, sz];
}
