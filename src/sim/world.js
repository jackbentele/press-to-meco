// The world: wind, boats and their helms, stepped at a fixed 60 Hz no matter how fast the screen
// refreshes. Rendering interpolates between the last two steps (createLoop's alpha), so a 120 Hz
// MacBook and a 60 Hz monitor see the same race.

import { createWind } from './wind.js';
import { createBoat, stepBoat, STATE_KEYS, wrap180, wrap360 } from './boat.js';
import { createHelm, stepHelm } from './helm.js';

export const HZ = 60;
export const DT = 1 / HZ;

// opts: { seed, twd, tws, wind: { ...createWind opts } | a wind object, shadows: bool,
//         boats: [{ id, x, y, hdg, bsp, main, jib, auto, steady }] }
export function createWorld(opts = {}) {
  const wind = opts.wind && opts.wind.sample ? opts.wind
    : createWind({ seed: opts.seed ?? 1, twd: opts.twd ?? 0, tws: opts.tws ?? 12, ...(opts.wind || {}) });
  const world = { t: 0, tick: 0, wind, boats: [], helms: [], shadows: !!opts.shadows };
  for (const spec of opts.boats || [{}]) addBoat(world, spec);
  return world;
}

export function addBoat(world, spec = {}) {
  const id = spec.id ?? world.boats.length;
  const b = createBoat({ twd: world.wind.sample(spec.x ?? 0, spec.y ?? 0, world.t).twd, ...spec, id });
  b.prev = pick(b);
  world.boats.push(b);
  world.helms.push(createHelm({ auto: spec.auto, cap: spec.cap, steady: spec.steady }));
  return b;
}

const pick = b => { const o = {}; for (const k of STATE_KEYS) o[k] = b[k]; return o; };

// One fixed step. cmds: an array (by boat index) or a function (boat, index, world) → command.
export function stepWorld(world, cmds) {
  if (world.shadows) world.wind.setCasters(world.boats.map(b => ({ id: b.id, x: b.x, y: b.y })));
  for (let i = 0; i < world.boats.length; i++) {
    const b = world.boats[i];
    b.prev = pick(b);
    const w = world.wind.sample(b.x, b.y, world.t, b.id);
    const cmd = typeof cmds === 'function' ? cmds(b, i, world) : cmds ? cmds[i] : undefined;
    stepHelm(world.helms[i], b, cmd || {}, DT, w);
    stepBoat(b, DT, w);
  }
  world.tick++;
  world.t = world.tick / HZ;   // from the tick count, so time never drifts
}

// Fixed-step driver for a render loop. advance(frameSeconds) runs as many 60 Hz steps as the
// frame covers and returns alpha (0..1) for interpolating between the last two. beforeStep
// (world) runs before every step: read input there, so input is sampled at sim rate. afterStep
// (world) runs after it: the race checks lines and marks there.
export function createLoop(world, { beforeStep, afterStep, maxFrame = 0.1 } = {}) {
  let acc = 0;
  return {
    advance(frame) {
      acc += Math.min(maxFrame, Math.max(0, frame));
      while (acc >= DT - 1e-9) {
        const cmds = beforeStep ? beforeStep(world) : undefined;
        stepWorld(world, cmds);
        if (afterStep) afterStep(world);
        acc -= DT;
      }
      return Math.max(0, Math.min(1, acc / DT));
    },
    get alpha() { return Math.max(0, Math.min(1, acc / DT)); },
  };
}

// Boat pose between the previous and current step, for drawing.
export function interpBoat(b, alpha) {
  const p = b.prev, l = (a, c) => a + (c - a) * alpha;
  return {
    x: l(p.x, b.x), y: l(p.y, b.y),
    hdg: wrap360(p.hdg + wrap180(b.hdg - p.hdg) * alpha),
    heel: l(p.heel, b.heel), rudder: l(p.rudder, b.rudder),
    main: l(p.main, b.main), jib: l(p.jib, b.jib), kite: l(p.kite, b.kite),
  };
}

// Plain-data copy of the race, for replays, the HUD and tests.
export function snapshot(world) {
  return {
    t: world.t, tick: world.tick,
    boats: world.boats.map((b, i) => ({
      ...pick(b), id: b.id,
      tws: b.tws, twd: b.twd, twa: b.twa, awa: b.awa, aws: b.aws, polar: b.polar, target: b.target,
      trim: b.trim, heelEff: b.heelEff, vmg: b.vmg, cog: b.cog, pct: b.pct,
      helm: world.helms[i].mode, auto: world.helms[i].auto,
    })),
  };
}

// FNV-1a over the exact bits of every boat's integrated state. Same seed and inputs → same hash.
export function hashWorld(world) {
  const f = new Float64Array(1), u = new Uint8Array(f.buffer);
  let h = 2166136261;
  const mix = v => { f[0] = v; for (let i = 0; i < 8; i++) h = Math.imul(h ^ u[i], 16777619); };
  mix(world.tick);
  for (const b of world.boats) for (const k of STATE_KEYS) mix(b[k]);
  return (h >>> 0).toString(16).padStart(8, '0');
}
