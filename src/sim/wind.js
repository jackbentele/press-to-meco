// The wind: one source of truth. sample(x, y, t) is a pure function of position, time and seed,
// so the sim, the water shader's baked texture and the AI all read exactly the same breeze.
//
// World axes: x east, y north, metres. Directions are compass degrees, and TWD is where the wind
// comes FROM (0 = a northerly). Speeds are knots.
//
// Layers, in order:
//   1. base TWD and TWS;
//   2. shifts: layered noise in a frame that travels downwind, so a shift is visible upwind
//      before it arrives (big slow oscillations plus smaller, quicker wobbles);
//   3. pressure noise on the speed, travelling the same way;
//   4. puffs and lulls: soft elliptical blobs that grow, drift downwind and fade;
//   5. wind shadow from other boats (setCasters([...]), fed by the world every step).

import { seedOf, hash, fbm3, noise3 } from './rng.js';

const RAD = Math.PI / 180;
export const KN = 0.514444;            // m/s per knot

export const WIND = {
  shiftDeg: 11,         // amplitude of the big oscillating shifts (± deg)
  shiftLen: 1600,       // their wavelength along the wind (m); across the wind they are 1.5× wider
  shiftEvolve: 1800,    // seconds for the pattern itself to change; slow next to its travel, so
                        // what you see upwind is what arrives
  wobbleDeg: 2.5,       // small, quick shifts on top (± deg)
  wobbleLen: 420,
  wobbleEvolve: 300,
  pressure: 0.1,        // speed noise (± fraction of TWS)
  pressureLen: 900,
  advect: 0.8,          // the shift pattern travels downwind at this fraction of TWS
  puffCount: 40,        // puffs and lulls per tile
  puffTile: 3000,       // the puff field repeats every 3 km (it wraps, so it never runs out)
  puffSpeed: 0.95,      // puffs drift downwind at this fraction of TWS
  puffLife: [150, 320], // seconds from appearing to gone
  puffRadius: [120, 320],// cross-wind radius (m); along the wind they are 1.4× longer
  puffGain: [0.18, 0.35],   // a puff adds this fraction of TWS at its core
  lullGain: [0.14, 0.28],   // a lull takes this fraction away
  lullShare: 0.4,       // share of blobs that are lulls
  puffVeer: 4,          // a puff can carry up to ± this many degrees of shift
  shadowLen: 230,       // wind shadow reaches about 7 mast heights downwind (m)
  shadowSpread: 12,     // half-angle of the shadow cone (deg)
  shadowDepth: 0.3,     // speed lost right behind a boat (fraction)
  shadowMax: 0.25,      // overlapping shadows stack up to this much (a convoy downwind)
};

const wrap180 = a => ((a + 180) % 360 + 360) % 360 - 180;
const wrapTile = (d, L) => d - L * Math.round(d / L);

// opts: { seed, twd, tws, shifts (0..1+ scale on shift amplitudes), puffs (0..1+ scale on puff
// strength), trend, steady (true turns every variation off) }. Overrides for any WIND constant
// can be passed in opts.tune.
//
// trend: { tws, twd, over }: the whole breeze builds by tws (a fraction of TWS) and veers by twd
// degrees (clockwise; negative backs) steadily over `over` seconds from t = 0, then holds. A sea
// breeze filling in through the afternoon (src/venues.js). Without it the base wind never changes.
export function createWind(opts = {}) {
  const seed = seedOf(opts.seed ?? 1);
  const P = { ...WIND, ...(opts.tune || {}) };
  const baseTwd = opts.twd ?? 0, baseTws = opts.tws ?? 12;
  const shiftK = opts.steady ? 0 : (opts.shifts ?? 1);
  const puffK = opts.steady ? 0 : (opts.puffs ?? 1);
  const pressK = opts.steady ? 0 : 1;
  const trend = opts.steady || !opts.trend ? null : { tws: 0, twd: 0, over: 900, ...opts.trend };
  const trendK = t => Math.min(1, Math.max(0, t / trend.over));

  // Downwind and cross-wind unit vectors of the base wind (blowing toward TWD + 180).
  const dwx = -Math.sin(baseTwd * RAD), dwy = -Math.cos(baseTwd * RAD);
  const cwx = -dwy, cwy = dwx;
  const mps = baseTws * KN;

  // Fixed per-blob properties; position comes from (seed, blob, cycle) so sample() stays pure.
  const blobs = [];
  for (let i = 0; i < P.puffCount; i++) {
    const r = k => hash(seed, 7001, i, k);
    const lull = r(0) < P.lullShare;
    const life = P.puffLife[0] + (P.puffLife[1] - P.puffLife[0]) * r(1);
    blobs.push({
      life,
      offset: life * r(2),
      radius: P.puffRadius[0] + (P.puffRadius[1] - P.puffRadius[0]) * r(3),
      gain: lull ? -(P.lullGain[0] + (P.lullGain[1] - P.lullGain[0]) * r(4))
                 : P.puffGain[0] + (P.puffGain[1] - P.puffGain[0]) * r(4),
      veer: (2 * r(5) - 1) * P.puffVeer,
    });
  }

  let casters = [];

  // Puff field at (along, across) in base-wind coordinates. Returns [speed factor, shift deg].
  function puffAt(along, across, t) {
    let gain = 0, veer = 0;
    const L = P.puffTile, drift = mps * P.puffSpeed;
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const age = t + b.offset;
      const cycle = Math.floor(age / b.life), phase = age / b.life - cycle;
      const env = Math.sin(Math.PI * phase) ** 2;
      if (env < 1e-3) continue;
      const pa = hash(seed, 9001 + i, cycle, 1) * L + drift * phase * b.life;
      const pc = hash(seed, 9001 + i, cycle, 2) * L;
      const da = wrapTile(along - pa, L) / (1.4 * b.radius);
      const dc = wrapTile(across - pc, L) / b.radius;
      const d2 = da * da + dc * dc;
      if (d2 > 9) continue;
      const k = env * Math.exp(-d2);
      gain += b.gain * k;
      veer += b.veer * k;
    }
    return [gain, veer];
  }

  // Unshadowed wind at a point.
  function raw(x, y, t) {
    const along = x * dwx + y * dwy, across = x * cwx + y * cwy;
    const a = along - mps * P.advect * t;     // the pattern moves downwind
    let twd = baseTwd, f = 1, base = baseTws;
    if (trend) {
      const k = trendK(t);
      twd += trend.twd * k;
      base *= 1 + trend.tws * k;
    }
    if (shiftK) {
      twd += shiftK * P.shiftDeg * fbm3(seed + 11, a / P.shiftLen, across / (1.5 * P.shiftLen), t / P.shiftEvolve, 2);
      twd += shiftK * P.wobbleDeg * noise3(seed + 23, a / P.wobbleLen, across / P.wobbleLen, t / P.wobbleEvolve);
    }
    if (pressK) f += P.pressure * fbm3(seed + 37, a / P.pressureLen, across / P.pressureLen, t / P.shiftEvolve, 2);
    if (puffK) {
      const [g, v] = puffAt(along, across, t);
      f += puffK * g;
      twd += puffK * v;
    }
    return { twd: wrap180(twd), tws: Math.max(0, base * f) };
  }

  // Wind shadow: each caster blankets a cone downwind of itself. exclude is the sampling boat's
  // own id, so a boat never sits in its own shadow.
  function shadow(w, x, y, exclude) {
    if (!casters.length) return w;
    const dx = -Math.sin(w.twd * RAD), dy = -Math.cos(w.twd * RAD);
    let loss = 0;
    for (const c of casters) {
      if (c.id === exclude) continue;
      const rx = x - c.x, ry = y - c.y;
      const along = rx * dx + ry * dy;
      if (along <= 0 || along > P.shadowLen) continue;
      const lat = rx * dy - ry * dx;
      const half = 10 + along * Math.tan(P.shadowSpread * RAD);
      const k = (c.strength ?? 1) * P.shadowDepth * (1 - along / P.shadowLen) * Math.exp(-((lat / half) ** 2));
      loss = 1 - (1 - loss) * (1 - k);   // overlapping shadows stack, never past 100%
    }
    return loss ? { twd: w.twd, tws: w.tws * (1 - Math.min(P.shadowMax, loss)) } : w;
  }

  return {
    seed, baseTwd, baseTws, params: P, trend,
    // The base wind at time t, before any local variation: what the trend has made of it so far.
    // Degrees as baseTwd gives them (not wrapped).
    baseAt(t) {
      if (!trend) return { twd: baseTwd, tws: baseTws };
      const k = trendK(t);
      return { twd: baseTwd + trend.twd * k, tws: baseTws * (1 + trend.tws * k) };
    },
    sample: (x, y, t, exclude) => shadow(raw(x, y, t), x, y, exclude),
    // The wind with no boats about: what a sample() loses to dirty air is the difference.
    clear: (x, y, t) => raw(x, y, t),
    // casters: [{ id, x, y, strength? }]. The world feeds the fleet in here every step.
    setCasters(list) { casters = list || []; },
  };
}
