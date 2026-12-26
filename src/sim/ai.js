// The AI fleet's helmsmen. Each boat gets a crew skill between easy (0) and hard (1), drawn
// around the fleet's level, so no two sail quite alike. Skill sets how well they trim (a ceiling
// on their share of the polar), how far ahead and how truly they read the breeze, how much speed
// their crew work loses in each tack and gybe, how fast they react, how often they'll tack, how
// steadily they hold an angle, how well they time the start, and how far ahead they look for
// traffic. Every boat also leans to one side of the course, so the fleet splits.
//
// The start: each boat owns a spot on the line. It sets up well below and to the right of it,
// luffs head to wind to wait, and goes when the time it needs to reach the line (with the boat
// still to accelerate) matches the time to the gun plus how late its crew tends to be. On the
// way in it reaches along the line to burn any time left over. OCS boats run back below it.
//
// Upwind and down: sail the best VMG angle and change tack when the breeze coming down the course
// will pay the other tack by more than the tack costs (read from the water, as far ahead and as
// truly as the crew can: easy crews can't; another boat's wind shadow counts as part of the
// breeze), or at a band either side of the rhumb line that narrows to the laylines. Roundings
// go by waypoints the race's string test will count (up past the windward mark's right side and
// across above it; down through the gate and under a mark). Traffic: the boat the rules say keeps clear looks for the
// smallest change of course (or a tack) that keeps 18 m between hulls; a right-of-way boat only
// acts at the last moment. Tacks wait for clear water. Penalties are turned off once it's clear.
//
// Commands go through the helm's hold mode (src/sim/helm.js), as yours do with Z.

import { bestVmg, polarSpeed, NO_GO } from './polar.js';
import { wrap180, BOAT } from './boat.js';
import { KN } from './wind.js';
import { makeRng } from './rng.js';
import { giveWay, hullSegment, hullRadius, segmentDistance } from './rules.js';

const RAD = Math.PI / 180;

// cap: trim ceiling. read: seconds of breeze ahead the crew can read (0: none), readErr: their
// error reading its direction (deg), readGain: metres the other tack must gain to be worth it.
// crew: share of speed lost just after a tack or gybe while the crew sorts the boat out (it
// fades over about 12 s). The rest: reaction time (s), least time between tacks (s), helming
// wander (deg), start lateness and its spread (s), traffic look-ahead (s).
// Tacking out of dirty air on a timer was tried and cost good crews ~25 s a race in a fleet
// (dirty air is everywhere there): it's left to the breeze reading, which sees the shadow.
const LEVELS = {
  easy:   { cap: 0.88, read: 0,  readErr: 6, readGain: 40, crew: 0.25, react: 8,   minTack: 60, noise: 3.5, late: 5,   jitter: 3,   look: 7 },
  medium: { cap: 0.94, read: 30, readErr: 3, readGain: 20, crew: 0.12, react: 4,   minTack: 40, noise: 1.8, late: 2,   jitter: 1.8, look: 9 },
  hard:   { cap: 0.99, read: 60, readErr: 1, readGain: 8,  crew: 0.03, react: 1.5, minTack: 25, noise: 0.6, late: 1.2, jitter: 0.8, look: 11 },
};
const TACK_COST = 9;       // s of full speed a tack or gybe costs the Cup boat (a class's tackCost)
const CREW_FADE = 12;      // s, in the Cup boat (shorter in a quicker class)
export const LEVEL_NAMES = Object.keys(LEVELS);
export const CENTRE = { easy: 0.15, medium: 0.5, hard: 0.85 };   // each fleet's middle skill (the handbook quotes it)

// A crew's numbers at skill s (0 easy, 0.5 medium, 1 hard).
export function skillParams(s) {
  const [a, b, k] = s < 0.5 ? [LEVELS.easy, LEVELS.medium, s / 0.5] : [LEVELS.medium, LEVELS.hard, (s - 0.5) / 0.5];
  const o = { skill: s };
  for (const key in a) o[key] = a[key] + (b[key] - a[key]) * k;
  return o;
}

// Distances below are the Cup boat's. A smaller class scales them by the course's length scale
// (course.scale, from classes.js), and its speeds and times come from its class (b.C).
export const SETUP = 150;  // m below the line where a boat waits before its run at the start (at most)
const SEP = 18;            // m between hulls a give-way boat keeps
const SEP_MARK = 4;        // m from hull to a mark's centre (6 to the committee boat's)
const TOO_CLOSE = 6;       // m between hulls: a right-of-way boat acts too (rule 14, avoid contact)

// How far below the line a boat waits in this wind: about 45 s of close-hauled sailing, 110 to
// SETUP m (scaled by S). Closer than that, a boat luffing to wait drifts up onto the line.
export function setupFor(tws, cls, S = 1) {
  return Math.max(110 * S, Math.min(SETUP * S, bestVmg(tws, true, cls).vmg * KN * 45));
}

// How far short of that point the boats begin, two minutes before the gun: about 20 s of
// close-hauled sailing, 20–70 m (scaled by S), so a light-air fleet isn't left too far back to
// make the gun.
export function leadFor(tws, cls, S = 1) {
  return Math.max(20 * S, Math.min(70 * S, bestVmg(tws, true, cls).vmg * KN * 20));
}

// course, race: the race being sailed. opts: { level: 'easy'|'medium'|'hard', seed, tws (the
// day's breeze), boats: [{ id, spot, skill? }] } where spot is the boat's place on the start line
// (course x, m) and skill (0–1) overrides the draw around the level. opts.cls: the fleet's class
// (classes.js; the Cup boat by default).
export function createAI(course, race, opts = {}) {
  const C = opts.cls ?? BOAT;
  // The class's scales: S for distances (the course's), V for speeds and turnK for how fast it
  // turns when slow, both against the Cup boat's. All three are exactly 1 for the Cup boat.
  const S = course.scale ?? 1, M = m => m * S;
  const V = bestVmg(12, true, C).bsp / bestVmg(12, true).bsp;
  const turnK = (C.turnFloor / C.turnCircle) / (BOAT.turnFloor / BOAT.turnCircle);
  const ACCEL = C.tauAccel, COAST = C.tauCoast;   // the sim's time constants (boat.js)
  const TACK = C.tackCost ?? TACK_COST, FADE = CREW_FADE * Math.sqrt(C.tauAccel / BOAT.tauAccel);
  const LW = C.leeway ?? 3;                        // deg a close-hauled track sags to leeward
  const level = LEVELS[opts.level] ? opts.level : 'medium';
  const rng = makeRng((opts.seed ?? 1) * 7919 + 17).next;
  const states = new Map();
  for (const { id, spot, skill } of opts.boats || []) {
    const drawn = Math.max(0, Math.min(1, CENTRE[level] + (rng() - 0.5) * 0.36));
    const s = skill ?? drawn;
    states.set(id, {
      p: skillParams(s), rng: makeRng((opts.seed ?? 1) * 104729 + id * 31).next,
      spot, setup: setupFor(opts.tws ?? 12, C, S), bias: rng() * 2 - 1, startJitter: (rng() * 2 - 1),
      phase: 'approach', lastTack: -Infinity, wantSince: null, meanTwd: null, noise: 0,
      avoid: null, turning: false, leg: -1, rounding: false, back: false, gate: 0,
    });
  }

  const gw = course.byId['gate-port'].cx, gateY = course.byId['gate-port'].cy;
  const top = course.byId.windward.cy;

  const bowOf = b => course.toCourse(b.x + Math.sin(b.hdg * RAD) * C.loa / 2, b.y + Math.cos(b.hdg * RAD) * C.loa / 2);

  // Seconds to cover d metres up the course from vUp (m/s, up the course) toward vMax, as the
  // sim accelerates: d(T) = vMax·T − (vMax − v0)·τ·(1 − e^(−T/τ)).
  function timeToCover(d, v0, vMax) {
    if (d <= 0) return 0;
    let lo = 0, hi = 600;
    for (let k = 0; k < 40; k++) {
      const T = (lo + hi) / 2;
      const x = vMax * T - (vMax - v0) * ACCEL * (1 - Math.exp(-T / ACCEL));
      if (x < d) lo = T; else hi = T;
    }
    return hi;
  }

  // Beat or run toward a course-frame point with the fleet's tactics (a beat if it lies upwind,
  // whatever the leg). Returns an intent: { twa } to hold, or { tack: true }.
  function tactics(world, b, st, w, cx, cy) {
    const t = world.t, p = st.p;
    const tgt = course.toWorld(cx, cy);
    const dx = tgt.x - b.x, dy = tgt.y - b.y, D = Math.hypot(dx, dy);
    const brg = Math.atan2(dx, dy) / RAD;
    const twaTo = wrap180(w.twd - brg);
    const up = Math.abs(twaTo) < 90;
    const best = bestVmg(w.tws, up, C).twa;
    const cone = up ? Math.abs(twaTo) < best : Math.abs(twaTo) > best;
    st.wantSince = cone ? st.wantSince : null;
    if (!cone) return { twa: twaTo };
    const side = Math.sign(b.twa || 1);

    // Past the layline: the mark is fetchable on the other tack (a little overstood upwind).
    const lay = up ? -side * twaTo >= best + 4 : -side * twaTo <= best + 2;
    let want = lay && Math.sign(twaTo) !== side;
    // Out of the band around the rhumb line (narrowing to the laylines), heading further out.
    const ax = Math.sin(st.meanTwd * RAD), ay = Math.cos(st.meanTwd * RAD);    // up the wind
    const lat = ax * (b.y - tgt.y) - ay * (b.x - tgt.x);                       // + left of the axis
    const h = b.hdg * RAD, vlat = ax * Math.cos(h) - ay * Math.sin(h);
    const half = Math.min(D * Math.sin(best * RAD), Math.max(M(70), 0.4 * D));
    const centre = st.bias * half * 0.75;   // each crew's favourite side: the fleet splits
    if (Math.sign(vlat) === Math.sign(lat - centre) && Math.abs(lat - centre) > half) want = true;
    // The breeze coming down the course pays the other tack (read once a second).
    if (p.read > 0 && t >= (st.readAt ?? 0)) { st.readAt = t + 1; st.readGain = readBreeze(world, b, st, up, best); }
    if (p.read > 0 && st.readGain > p.readGain) want = true;

    if (want) {
      st.wantSince ??= t;
      const urgent = lay;
      if (t - st.wantSince >= p.react && (urgent || t - st.lastTack >= p.minTack)) {
        st.wantSince = null;
        return { tack: true };
      }
    } else st.wantSince = null;
    return { twa: side * best };
  }

  // Reading the breeze: metres more the other tack (or gybe) would make up the wind (or down it)
  // than this one over the next p.read seconds, less what the tack costs. Progress is measured
  // along the recent mean wind, not toward the mark, so it's the shifts that count and not which
  // tack happens to point at the mark (the band and the laylines look after that). Each tack is
  // sailed ahead in four steps at the best angle to the wind it would meet there and then; the
  // wind's pattern is a pure function of place and time, so reading the water is sampling it
  // ahead, blurred by the crew's error.
  function readBreeze(world, b, st, up, best) {
    const p = st.p, n = 4, dt = p.read / n;
    const ax = Math.sin(st.meanTwd * RAD) * (up ? 1 : -1), ay = Math.cos(st.meanTwd * RAD) * (up ? 1 : -1);
    const made = side => {
      let x = b.x, y = b.y, m = 0;
      for (let k = 0; k < n; k++) {
        const w = world.wind.sample(x, y, world.t + (k + 0.5) * dt, b.id);
        const hdg = (w.twd + (st.rng() - 0.5) * 2 * p.readErr - side * best) * RAD;
        const v = polarSpeed(best, w.tws, C) * p.cap * KN * dt;
        x += Math.sin(hdg) * v; y += Math.cos(hdg) * v;
        m += (Math.sin(hdg) * ax + Math.cos(hdg) * ay) * v;
      }
      return m;
    };
    const side = Math.sign(b.twa || 1);
    const cost = (TACK + p.crew * FADE) * b.bsp * KN * Math.abs(Math.cos(best * RAD));
    return made(-side) - made(side) - cost;
  }

  function startIntent(world, b, st, r, w) {
    const toGun = race.toGun(world.t), p = st.p;
    const bow = bowOf(b), side = Math.sign(b.twa || 1);
    const best = bestVmg(w.tws, true, C).twa;
    // OCS: back down below the line inside its ends (running straight back on starboard takes the
    // pin-end boats outside the pin, and into it).
    if (r.ocs) {
      const c = course.toCourse(b.x, b.y), lo = course.line.a.cx + M(45), hi = course.line.b.cx - M(45);
      return tactics(world, b, st, w, Math.max(lo, Math.min(hi, c.x)), M(-45));
    }
    const line = () => lineIntent(world, b, st, w, best, bow);
    if (toGun <= 0) return line();
    const vMax = polarSpeed(best, w.tws, C) * p.cap * KN * Math.cos((best + LW) * RAD);
    const v0 = Math.max(0, b.bsp * KN * Math.cos((Math.abs(b.twa) + LW) * RAD));
    // Plus the time to bear away from a luff to close-hauled: slow, as a stopped boat steers as
    // if it made 2 kn (boat.js turnFloor), about 3.4°/s at full rudder in the Cup boat.
    const bearAway = Math.max(0, best - Math.abs(b.twa)) / ((b.bsp < 4 * V ? 3 : 6) * turnK);
    const need = timeToCover(-bow.y, v0, vMax) + bearAway;
    const late = p.late + st.startJitter * p.jitter;

    if (bow.y > M(-5)) {                                        // at the line (or over) before the gun
      if (toGun > 15) st.phase = 'loop';
      else return { twa: side * (NO_GO - 10) };              // luff hard and hope to hang on
    }
    if (st.phase === 'loop') {
      if (bow.y < -st.setup + M(30)) st.phase = 'approach';
      return { twa: side * 140 };
    }
    if (st.phase === 'approach') {
      // Up a starboard lane through the setup point (the boats begin on theirs), or there by
      // whatever route if it's off its lane.
      const a = (best + LW) * RAD, sx = st.spot + st.setup * Math.tan(a), sy = -st.setup;
      const c = course.toCourse(b.x, b.y);
      if (need + late + 5 >= toGun) st.phase = 'go';          // no time to wait: straight in
      else if (c.y >= sy - M(10)) st.phase = 'hold';
      else {
        const off = -Math.sin(a) * (c.y - sy) - Math.cos(a) * (c.x - sx);
        if (Math.abs(off) < M(20) && side > 0) return { twa: best };
        return tactics(world, b, st, w, sx, sy);
      }
    }
    if (st.phase === 'hold') {
      if (need + late >= toGun) st.phase = 'go';
      // Too close with too long to wait: go round again, but only if she'd coast over the line
      // (in light air she just stops, and a loop among the fleet is slow and crowded).
      else if (b.bsp * KN * COAST > -bow.y - M(10) && toGun - need > 25) { st.phase = 'loop'; return { twa: side * 140 }; }
      else return { twa: side * 24 };                       // luffing, sails flapping, waiting
    }
    // Go: for the spot on the line. Early, bear away onto a close reach to burn the time: in a
    // 24 t boat a luff hardly slows the approach (she carries her way for about 14 s, pointing
    // straight at the line), but a reach runs along the line instead of at it. If she'd still
    // coast over at the gun, bear off parallel to the line.
    const it = line();
    const vUp = Math.max(0, b.bsp * KN * Math.cos((Math.abs(b.twa) + LW) * RAD));
    const coast = bow.y + vUp * COAST * (1 - Math.exp(-toGun / COAST));
    // Room to reach: on starboard the reach runs toward the pin, on port toward the committee boat.
    const c = course.toCourse(b.x, b.y);
    const room = side > 0 ? c.x - course.line.a.cx : course.line.b.cx - c.x;
    const reach = room > M(70) ? side * 75 : side * (NO_GO - 5);
    if (coast > M(-2)) return { twa: room > M(40) ? side * 95 : side * (NO_GO - 8) };
    if (it.tack || Math.abs(it.twa) >= 90 || need + 0.5 >= toGun + late) return it;
    return { twa: reach };
  }

  // The run at the line: close-hauled on the tack we're on if that crosses it between the ends
  // (starboard by choice); if only the other tack does, tack; if neither does (we're off past an
  // end), reach along below the line until one will. A beat that ignored the ends would cross the
  // line's extension outside the pin, which isn't a start.
  // Above the line without having started (round an end, say): back down below it first.
  function lineIntent(world, b, st, w, best, bow) {
    const c = course.toCourse(b.x, b.y), side = Math.sign(b.twa || 1);
    const lo = course.line.a.cx + M(15), hi = course.line.b.cx - M(15);
    const inside = x => x > lo && x < hi;
    if (bow.y > M(6) && race.toGun(world.t) <= 0) st.dip = true;
    if (st.dip) {
      if (c.y > M(-45)) return tactics(world, b, st, w, Math.max(lo + M(15), Math.min(hi - M(15), c.x)), M(-60));
      st.dip = false;
    }
    // Where each tack's track meets the line, in the wind as it is here (not the course's).
    const cross = s => c.x + Math.tan((wrap180(w.twd - course.twd) - s * (best + LW)) * RAD) * Math.max(0, -c.y);
    if (inside(cross(side))) return { twa: side * best };
    // The other tack: a tack when close-hauled; off a run (back from OCS), just head up onto it.
    if (inside(cross(-side)) && c.y < M(-15)) return Math.abs(b.twa) < 90 ? { tack: true } : { twa: -side * best };
    if (c.x < lo + M(10) || c.x > hi - M(10)) return tactics(world, b, st, w, Math.max(lo + M(25), Math.min(hi - M(25), c.x)), Math.min(M(-30), c.y));
    return tactics(world, b, st, w, Math.max(lo + M(15), Math.min(hi - M(15), st.spot)), M(30));
  }

  function legIntent(world, b, st, r, w) {
    const leg = course.legs[r.leg], c = course.toCourse(b.x, b.y);
    if (st.leg !== r.leg) { st.leg = r.leg; st.rounding = false; st.back = false; st.below = false; st.gate = 0; }
    if (leg.kind === 'windward') {
      // To a point right of the mark, then starboard close-hauled on past it.
      const d = course.toCourse(Math.sin(b.cog * RAD), Math.cos(b.cog * RAD));
      const passX = d.y > 0.1 ? c.x + (top - c.y) * d.x / d.y : -Infinity;
      // Up level with the mark on its left (overstood on port, or not yet round after crossing
      // above it the wrong way): crossing above it going right winds the string the wrong way.
      // Down the left side and round below it instead, then up its right side as usual.
      if (!st.rounding && !st.back && c.y > top - M(10) && c.x < M(5)) st.back = true;
      if (!st.rounding && !st.back && c.y > top - M(30) && c.x > M(18) && (b.twa < 0 ? c.x > M(40) : passX > M(13))) st.rounding = true;
      if (st.rounding && c.y < top - M(80)) st.rounding = false;
      if (st.rounding && c.x < M(-10)) { st.rounding = false; st.back = true; }
      if (st.back) {
        if (c.y > top - M(40)) return tactics(world, b, st, w, M(-40), top - M(70));
        st.back = false;
      }
      if (st.rounding) {
        // Above the mark: across to the left of it, whichever tack (that's the rounding).
        if (c.y > top + M(5)) return tactics(world, b, st, w, M(-40), top + M(25));
        return b.twa < 0 ? { tack: true } : { twa: bestVmg(w.tws, true, C).twa };
      }
      return tactics(world, b, st, w, M(50), top - M(15));
    }
    if (leg.kind === 'gate') {
      // Pick the gate mark on this side of the course once it's close, and keep it.
      if (!st.gate) { if (c.y < gateY + M(260)) st.gate = c.x >= 0 ? 1 : -1; }
      const g = st.gate || (c.x >= 0 ? 1 : -1);
      const mx = g * gw;
      // Below the gate without having come down through it (pushed off a mark, say): back up
      // inside it first, then down through and round as normal.
      if (!r.through && c.y < gateY - M(10)) st.below = true;
      if (st.below) {
        if (c.y < gateY + M(45)) return tactics(world, b, st, w, mx - g * M(30), gateY + M(60));
        st.below = false;
      }
      if (!r.through && Math.hypot(c.x - (mx - g * M(25)), c.y - (gateY + M(5))) > M(15)) return tactics(world, b, st, w, mx - g * M(25), gateY + M(5));
      return tactics(world, b, st, w, mx + g * M(35), gateY - M(40));   // down through, then under it
    }
    // The finish. Below the line without having crossed it (carried past an end by a penalty turn
    // or a push): back up above it inside the ends, then down through it.
    if (c.y < M(-8)) st.below = true;
    if (st.below) {
      if (c.y < M(35)) return tactics(world, b, st, w, Math.max(M(-70), Math.min(M(70), c.x)), M(50));
      st.below = false;
    }
    return tactics(world, b, st, w, Math.max(M(-90), Math.min(M(90), c.x * 0.6)), M(-30));
  }

  // Closest approach between boat b sailing heading hdg at its speed and o as it goes (a mark
  // stands still): the time the centres are closest, and the gap between the hulls then, now,
  // and 3 s on (soon: whether this heading opens a gap or closes it, even when they're touching).
  function cpa(b, hdg, o, horizon) {
    const v = Math.max(b.bsp, 3 * V) * KN, vo = (o.bsp ?? 0) * KN, oh = (o.cog ?? o.hdg ?? 0) * RAD;
    const bx = Math.sin(hdg * RAD) * v, by = Math.cos(hdg * RAD) * v, ox = Math.sin(oh) * vo, oy = Math.cos(oh) * vo;
    const rx = o.x - b.x, ry = o.y - b.y, vx = ox - bx, vy = oy - by;
    const vv = vx * vx + vy * vy;
    const tc = vv > 1e-6 ? Math.max(0, Math.min(horizon, -(rx * vx + ry * vy) / vv)) : 0;
    // The gap between the hulls (a mark is a point): centrelines apart less the half-beams.
    const width = hullRadius(b) + (o.hdg === undefined ? 0 : hullRadius(o));
    const gap = (t, bh) => {
      const sb = hullSegment({ x: b.x + bx * t, y: b.y + by * t, hdg: bh, C: b.C });
      const so = o.hdg === undefined ? [[o.x, o.y], [o.x, o.y]] : hullSegment({ x: o.x + ox * t, y: o.y + oy * t, hdg: o.hdg, C: o.C });
      return segmentDistance(sb[0], sb[1], so[0], so[1]).d - width;
    };
    // At time 0 the hull still points where it does now; the new heading only shows later.
    const now = gap(0, b.hdg), soon = gap(3, hdg);
    return { d: tc > 0.5 ? gap(tc, hdg) : now, now, soon, t: tc };
  }

  // Clear to tack. Boats on the side she turns toward (a tack from starboard turns her right):
  // none within 35 m, and none she'd come within 14 m of on the new heading. Boats on the side
  // she turns away from only matter if the new heading would cross within 8 m. A boat tacking
  // keeps clear of everyone (rule 13), and she's slow half-way round. In a pack the windward boat
  // can always go and the rest follow once she's clear; two boats abreast never block each other.
  // relaxed (a tack kept waiting 25 s): 15 m to the turning side will do.
  function clearToTack(world, b, st, w, relaxed = false) {
    const side = Math.sign(b.twa || 1), best = bestVmg(w.tws, Math.abs(b.twa) < 90, C).twa;
    const hdg = w.twd + side * best;   // close-hauled (or the best run) on the other side
    const fx = Math.sin(b.hdg * RAD), fy = Math.cos(b.hdg * RAD);
    const turnRight = Math.abs(b.twa) < 90 ? side > 0 : side < 0;
    return world.boats.every(o => {
      if (o === b || Math.abs(o.x - b.x) > M(200) || Math.abs(o.y - b.y) > M(200)) return true;
      const c = cpa(b, hdg, o, st.p.look);
      const onRight = fx * (o.y - b.y) - fy * (o.x - b.x) < 0;
      if (onRight === turnRight) return c.now >= M(relaxed ? 15 : 35) && c.d >= M(relaxed ? 8 : 14);
      // Turning away: her stern swings toward it, so a little room now and more on the new
      // heading; and if the new heading closes on it after all (a crossing), 14 m at the closest.
      return c.now >= M(6) && c.soon >= M(8) && (c.t <= 0.5 || c.d >= M(14));
    });
  }

  // Keep clear of traffic and marks: returns the intent to sail (maybe changed).
  function avoid(world, b, st, intent, w) {
    const t = world.t;
    if (st.avoid && t < st.avoid.until) return st.avoid.intent;
    st.avoid = null;
    const side = Math.sign(b.twa || 1);
    const best = bestVmg(w.tws, Math.abs(b.twa) < 90, C).twa;
    const hdgOf = it => (it.tack ? w.twd + side * best : w.twd - it.twa);
    const near = o => Math.abs(o.x - b.x) < M(220) && Math.abs(o.y - b.y) < M(220);
    // Hazards: boats (each with the separation to keep) and marks, which never move.
    const hazards = [
      ...world.boats.filter(o => o !== b && near(o)).map(o => ({ o, sep: M(SEP), boat: true })),
      // Marks are the same size whatever the class, so the room to give them isn't scaled.
      ...course.marks.filter(near).map(m => ({ o: m, sep: m.kind === 'committee' ? 6 : SEP_MARK, boat: false })),
    ];
    if (!hazards.length) return intent;
    // A hazard matters when we're closing on it to inside its separation, or nearly touching.
    // Boats sailing side by side in parallel lanes (a crowded start) aren't closing.
    const check = (z, hdg) => {
      const c = cpa(b, hdg, z.o, st.p.look);
      const closing = c.now - c.d > M(3) && c.t > 0.3;
      return { ...c, bad: Math.min(c.d, c.now) < (z.boat ? M(TOO_CLOSE) : z.sep) || (closing && c.d < z.sep) };
    };
    // A candidate's margin: the gap it leaves to the nearest hazard it's in trouble with, at the
    // closest approach or 3 s on, whichever is less (touching already, the one that opens the gap
    // scores best).
    const margin = it => Math.min(...hazards.map(z => { const c = check(z, hdgOf(it)); return c.bad ? Math.min(c.t > 0.5 ? c.d : c.soon, c.soon) - z.sep : 1; }));
    let worst = null;
    for (const z of hazards) {
      const c = check(z, hdgOf(intent));
      if (!c.bad) continue;
      // A right-of-way boat acts only at the last moment (rule 14: avoid contact if you can).
      // Acting sooner was tried for your boat: it turned crews into you, and rule 16 then
      // penalized them five times as often. Holding a steady course is what the rules want.
      if (z.boat && giveWay(b, z.o).boat !== b && !(Math.min(c.d, c.now) < M(TOO_CLOSE) && c.t < 3)) continue;
      if (!worst || c.t < worst.t) worst = c;
    }
    if (!worst) return intent;
    // Candidates: bear away or head up in 5° steps (a pinch, briefly, right up to the edge of
    // the no-go), or tack.
    const base = intent.tack ? side * best : intent.twa;
    const cands = [];
    for (let k = 1; k <= 9; k++) for (const s of [1, -1]) {
      const a = Math.abs(base) + s * k * 5;
      if (a < NO_GO + 2 || a > 178) continue;
      cands.push({ twa: Math.sign(base || 1) * a, cost: k * 0.6 });
    }
    if (t - st.lastTack > 8 && b.bsp > 4 * V && world.boats.every(o => o === b || Math.hypot(o.x - b.x, o.y - b.y) >= M(40))) cands.push({ tack: true, cost: 2.5 });
    cands.sort((a, c) => a.cost - c.cost);
    let pick = null, bestSep = -Infinity;
    for (const it of cands) {
      const m = margin(it);
      if (m >= 0) { pick = it; break; }
      if (m > bestSep) { bestSep = m; pick = it; }
    }
    st.avoid = { until: t + (pick.tack ? 6 : 2.5), intent: pick.tack ? { twa: -side * best } : { twa: pick.twa } };
    return pick.tack ? { tack: true } : st.avoid.intent;
  }

  return {
    has: id => states.has(id),
    paramsOf: id => states.get(id)?.p,
    stateOf: id => states.get(id),   // for tools and tests
    // The helm command for AI boat i this step.
    command(world, i) {
      const b = world.boats[i], h = world.helms[i], st = states.get(b.id), r = race.tracker(b.id);
      const t = world.t;
      h.holdYaw = 10 * Math.sqrt(turnK); h.holdRudder = 0.8; h.auto = 3;
      // Crew work: just out of a tack or gybe the boat is slower, by how much the crew's skill says.
      if (st.prevMode === 'tack' && h.mode !== 'tack') st.tackEnd = t;
      st.prevMode = h.mode;
      h.cap = st.p.cap - (st.tackEnd !== undefined ? st.p.crew * Math.exp(-(t - st.tackEnd) / FADE) : 0);
      const w = world.wind.sample(b.x, b.y, t, b.id);
      if (st.meanTwd === null) st.meanTwd = w.twd;
      st.meanTwd += wrap180(w.twd - st.meanTwd) * Math.min(1, (1 / 60) / 90);
      // Helming error: a slow wander about the held angle.
      st.noise += (-st.noise / 8 + (st.rng() - 0.5) * 0.9) * (1 / 60) * 6;

      if (r.finished !== null) {
        if (h.mode !== 'tack') { h.mode = 'hold'; h.holdTwa = Math.sign(b.twa || 1) * 100; }
        return {};
      }
      // A penalty: turn it off in clear water (no boat within 80 m, no mark within 60), bearing
      // away first so the boat carries its speed round; break off if a boat closes within 25 m,
      // then race on for 20 s before trying again (two boats owing turns side by side would
      // otherwise start and stop together, drifting off downwind and fouling each other). Turning
      // in a crowd only fouls someone else, but a boat that's shadowed for 45 s (a rival sitting
      // on her) settles for 45 m.
      if (r.penalties > 0) {
        const within = (list, d) => list.some(o => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < d);
        st.owedSince ??= t;
        const room = M(t - st.owedSince > 45 ? 45 : 80);
        if (!st.turning && t >= (st.turnRetry ?? 0) && !within(world.boats, room) && !within(course.marks, M(60))) {
          st.turning = true; st.turnDir = -Math.sign(b.twa || 1);
        } else if (st.turning && within(world.boats, M(25))) {
          st.turning = false; st.turnRetry = t + 20; h.mode = 'hold'; h.holdTwa = b.twa;
        }
        if (st.turning) { h.mode = 'manual'; return { steer: st.turnDir * 0.75 }; }
      } else {
        st.owedSince = null;
        if (st.turning) { st.turning = false; h.mode = 'hold'; h.holdTwa = b.twa; }
      }
      if (h.mode === 'tack') return {};

      const leg = course.legs[r.leg];
      let intent = leg.kind === 'start' ? startIntent(world, b, st, r, w) : legIntent(world, b, st, r, w);
      // A planned tack waits for clear water (the want stays, so it goes as soon as it's clear).
      // Holding an angle on the other side of the wind is a tack too.
      const flips = !intent.tack && Math.abs(intent.twa) < 90 && Math.abs(b.twa) < 90 && Math.sign(intent.twa) !== Math.sign(b.twa) && Math.abs(b.twa) > NO_GO;
      // Blocked, she stays at her best angle on this tack, and after 10 s bears off a little to
      // drop in behind the boats in the way.
      if ((intent.tack || flips) && !clearToTack(world, b, st, w, st.blockedSince != null && t - st.blockedSince > 25)) {
        st.blockedSince ??= t;
        const up = Math.abs(b.twa) < 90, best = bestVmg(w.tws, up, C).twa;
        const duck = up && t - st.blockedSince > 10 ? 12 : 0;
        intent = { twa: Math.sign(b.twa || 1) * (best + duck) };
      } else st.blockedSince = null;
      intent = avoid(world, b, st, intent, w);
      if (intent.tack) { st.lastTack = t; st.avoid = null; return { tack: true }; }
      let twa = intent.twa + st.noise * st.p.noise;
      if (Math.abs(intent.twa) > NO_GO && Math.abs(twa) < NO_GO + 2) twa = Math.sign(twa) * (NO_GO + 2);
      if (h.mode !== 'hold') h.mode = 'hold';
      h.holdTwa = twa;
      return {};
    },
  };
}
