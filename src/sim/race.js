// The race on a course (course.js): the start sequence, and each boat's progress round the marks,
// checked after every sim step from where the boat was to where it is now. It only reads the
// world, so the sim's hash and replays don't depend on it.
//
// Start sequence (a 5-4-1-0 squeezed into two minutes), seconds to the gun:
//   −120  warning: class flag up, one horn
//    −90  preparatory: P flag up, one horn
//    −60  one minute: P flag down, one long horn
//      0  start: class flag down, gun. Anyone over the line early is OCS: the X flag goes up with
//         a second horn, and they must dip back below the line and start again.
//
// Rules, simplified:
//   - Lines (start, finish, the gate) are crossed by the bow; marks are rounded by the boat's
//     centre. A boat starts by crossing the line between its ends after the gun, from below.
//   - A rounding is checked the way the rule book's taut string does it: each mark has a ray
//     pointing away from the course, and crossing it anticlockwise counts +1, clockwise −1. The
//     mark is rounded when the count reaches its sense (+1 to port, −1 to starboard).
//   - At the gate the boat must first pass down between the marks, then round either one.
//   - A boat that turns back without rounding (back below the gate from the windward leg, or
//     back up the course from the gate) is flagged MISSED until it goes back and rounds it.
//   - The finish: the bow crosses the line between its ends, from the course side.
//   - Penalties (from rules.js): each is cleared by a 360° turn, turned in one go: the count
//     starts again if the boat stops turning (under 1.5°/s) or turns the other way, so mark
//     roundings and tacks in a lap don't add up to one. Any still owed at the finish add 60 s each.

import { BOAT, wrap180 } from './boat.js';
import { DT } from './world.js';

const RAD = Math.PI / 180;

export const SIGNALS = [
  { at: -120, name: 'warning', horns: 1 },
  { at: -90, name: 'prep', horns: 1 },
  { at: -60, name: 'one minute', horns: 1, long: true },
  { at: 0, name: 'start', horns: 1, gun: true },
];
const RECALL = 90;        // s after the gun the X flag stays up at most
const MISS_ABOVE = 60;    // windward leg: missed once back below the gate after being this far above it
const MISS_BELOW = 60;    // gate leg: missed once back this far above the gate...
const MISS_BACK = 150;    // ...after coming down within MISS_BELOW of it
export const PENALTY_TIME = 60;   // s added at the finish for each penalty not turned off
const TURN_RATE = 1.5;            // °/s: slower than this isn't turning (a boat in irons at full rudder makes 3.4)

// opts: { gun: sim time of the starting signal (s; the sequence runs from gun − 120) }
export function createRace(course, opts = {}) {
  const gun = opts.gun ?? 120;
  const trackers = new Map();
  const S = course.scale ?? 1;   // the course's length scale (course.js)
  let events = [];
  let lastT = -DT / 2;   // signals timed before the race began (a short ?seq) are skipped
  const gateY = course.byId['gate-port'].cy;
  const lineEnds = [course.line.a.cx, course.line.b.cx];
  const gateEnds = [course.gateLine.a.cx, course.gateLine.b.cx];

  const tracker = id => {
    let r = trackers.get(id);
    if (!r) {
      r = {
        id, leg: 0, started: false, ocs: false, over: false, missed: false, wrongSide: false,
        finished: null, startDelay: null, splits: [], through: false, wind: {}, legMax: -Infinity, legMin: Infinity,
        penalties: 0, turn: 0, penaltyTime: 0, progress: 0,
      };
      trackers.set(id, r);
    }
    return r;
  };
  const emit = e => events.push(e);

  function nextLeg(r, t, b) {
    const leg = course.legs[r.leg];
    r.splits.push({ leg: r.leg, name: leg.name, kind: leg.kind, t, rt: t - gun });
    if (leg.kind === 'finish') {
      r.penaltyTime = r.penalties * PENALTY_TIME;
      r.finished = t - gun + r.penaltyTime;
    }
    emit({ type: leg.kind === 'start' ? 'start' : leg.kind === 'finish' ? 'finish' : 'round', id: r.id, leg: r.leg, name: leg.name, t, rt: t - gun, penaltyTime: r.penaltyTime });
    if (leg.kind === 'finish') return;
    r.leg++;
    r.missed = false;
    r.through = false;
    r.wrongSide = false;
    r.wind = {};
    const c = course.toCourse(b.x, b.y);
    r.legMax = r.legMin = c.y;
  }

  // A segment p0→p1 (course frame) crossing the horizontal line y = ly between x ends lo..hi.
  // Returns { f, dir } (fraction along the step, +1 going up the course) or null.
  function crossLine(p0, p1, ly, lo, hi) {
    const d0 = p0.y - ly, d1 = p1.y - ly;
    if ((d0 <= 0) === (d1 <= 0)) return null;
    const f = d0 / (d0 - d1);
    const x = p0.x + (p1.x - p0.x) * f;
    if (x < lo || x > hi) return null;
    return { f, dir: d1 > 0 ? 1 : -1 };
  }

  // Signed crossings of a mark's outward ray by the step w0→w1 (world frame): +1 anticlockwise.
  function crossRay(m, w0, w1) {
    const u = m.out;
    const r0x = w0.x - m.x, r0y = w0.y - m.y, r1x = w1.x - m.x, r1y = w1.y - m.y;
    const s0 = u.x * r0y - u.y * r0x, s1 = u.x * r1y - u.y * r1x;
    if ((s0 <= 0) === (s1 <= 0)) return 0;
    const f = s0 / (s0 - s1);
    const along = (u.x * r0x + u.y * r0y) * (1 - f) + (u.x * r1x + u.y * r1y) * f;
    if (along <= 0) return 0;
    return s1 > s0 ? 1 : -1;
  }

  function stepBoat(b, t) {
    const r = tracker(b.id);
    if (r.finished !== null) return;
    const p = b.prev, half = (b.C ?? BOAT).loa / 2;
    const bowOf = (x, y, hdg) => course.toCourse(x + Math.sin(hdg * RAD) * half, y + Math.cos(hdg * RAD) * half);
    const bow0 = bowOf(p.x, p.y, p.hdg), bow1 = bowOf(b.x, b.y, b.hdg);
    const stern1 = course.toCourse(b.x - Math.sin(b.hdg * RAD) * half, b.y - Math.cos(b.hdg * RAD) * half);
    const c0 = course.toCourse(p.x, p.y), c1 = course.toCourse(b.x, b.y);
    const tAt = f => t - DT + f * DT;
    const leg = course.legs[r.leg];
    r.over = bow1.y > 0;   // on the course side of the line (or its extensions)
    r.progress = progressOf(r, c1, bow1);

    // A penalty turn: 360° turned continuously one way clears one.
    if (r.penalties > 0) {
      const dh = wrap180(b.hdg - p.hdg);
      if (Math.abs(dh) < TURN_RATE * DT || dh * r.turn < 0) r.turn = 0;
      if (Math.abs(dh) >= TURN_RATE * DT) r.turn += dh;
      if (Math.abs(r.turn) >= 360) { r.penalties--; r.turn = 0; emit({ type: 'penaltyDone', id: r.id, t }); }
    }

    if (leg.kind === 'start') {
      if (t - DT < gun && t >= gun && r.over) { r.ocs = true; emit({ type: 'ocs', id: r.id, t }); }
      if (r.ocs && bow1.y < 0 && stern1.y < 0) { r.ocs = false; emit({ type: 'cleared', id: r.id, t }); }
      if (t >= gun && !r.ocs) {
        const x = crossLine(bow0, bow1, 0, lineEnds[0], lineEnds[1]);
        if (x && x.dir > 0) {
          const ts = Math.max(gun, tAt(x.f));
          r.started = true;
          r.startDelay = ts - gun;
          nextLeg(r, ts, b);
        }
      }
      return;
    }

    r.legMax = Math.max(r.legMax, c1.y);
    r.legMin = Math.min(r.legMin, c1.y);

    if (leg.kind === 'finish') {
      const x = crossLine(bow0, bow1, 0, lineEnds[0], lineEnds[1]);
      if (x && x.dir < 0) nextLeg(r, tAt(x.f), b);
      return;
    }

    if (leg.kind === 'gate') {
      const g = crossLine(c0, c1, gateY, gateEnds[0], gateEnds[1]);
      if (g) { r.through = g.dir < 0; r.wind = {}; }   // down through it, or back up (start over)
    }
    let done = false;
    for (const id of leg.marks) {
      const m = course.byId[id];
      const n = crossRay(m, p, b);
      if (!n) continue;
      r.wind[id] = (r.wind[id] || 0) + n;
      if (r.wind[id] === m.round && (leg.kind !== 'gate' || r.through)) done = true;
    }
    if (done) { nextLeg(r, t, b); return; }
    // Going round the wrong way: a hint for the HUD, not a penalty (the boat can unwind).
    r.wrongSide = leg.marks.some(id => Math.sign(r.wind[id] || 0) === -course.byId[id].round);

    if (!r.missed) {
      const back = leg.kind === 'windward'
        ? c1.y < gateY && r.legMax > gateY + MISS_ABOVE * S
        : c1.y > gateY + MISS_BACK * S && r.legMin < gateY + MISS_BELOW * S;
      if (back) { r.missed = true; emit({ type: 'missed', id: r.id, leg: r.leg, name: leg.name, t }); }
    }
  }

  // How far round the course a boat is, in metres sailed along the course axis: legs done plus
  // the distance made on this one. For ranking, not timing.
  const top = course.byId.windward.cy;
  function progressOf(r, c, bow) {
    let done = 0;
    for (let k = 1; k < r.leg; k++) done += legLength(course.legs[k]);
    const leg = course.legs[r.leg];
    if (leg.kind === 'start') return Math.min(0, bow.y) - 10000;   // behind everyone who has started
    if (leg.kind === 'windward') return done + legLength(leg) - Math.max(0, top - c.y);
    const end = leg.kind === 'gate' ? gateY : 0;
    return done + legLength(leg) - Math.max(0, c.y - end);
  }
  function legLength(leg) {
    if (leg.kind === 'windward') return leg.lap === 1 ? top : top - gateY;
    if (leg.kind === 'gate') return top - gateY;
    if (leg.kind === 'finish') return top;
    return 0;
  }

  return {
    course, gun, trackers,
    tracker,
    emit,
    // A penalty for boat id (from rules.js): { reason: 'foul' | 'mark', rule, other, mark }.
    penalize(id, why, t) {
      const r = tracker(id);
      if (r.finished !== null) return;
      if (r.penalties === 0) r.turn = 0;
      r.penalties++;
      emit({ type: 'penalty', id, t, ...why });
    },
    // Boat ids in race order: finishers by time, then by how far round the course.
    standings() {
      return [...trackers.values()].sort((a, b) => {
        if ((a.finished !== null) !== (b.finished !== null)) return a.finished !== null ? -1 : 1;
        if (a.finished !== null) return a.finished - b.finished || a.id - b.id;
        return b.progress - a.progress || a.id - b.id;
      }).map(r => r.id);
    },
    // After every sim step. Fires the sequence's signals as their times pass.
    step(world) {
      const t = world.t;
      for (const s of SIGNALS) if (lastT < gun + s.at && t >= gun + s.at) emit({ type: 'signal', ...s, t });
      lastT = t;
      for (const b of world.boats) stepBoat(b, t);
      if (t - DT < gun && t >= gun && [...trackers.values()].some(r => r.ocs)) emit({ type: 'recall', t });
    },
    takeEvents() { const e = events; events = []; return e; },
    // Seconds to the gun (negative after it).
    toGun(t) { return gun - t; },
    // Flags on the committee boat at time t.
    flags(t) {
      const s = t - gun;
      const anyOcs = [...trackers.values()].some(r => r.ocs);
      return {
        class: s >= -120 && s < 0,
        P: s >= -90 && s < -60,
        X: s >= 0 && s < RECALL && anyOcs,
      };
    },
    // Where a boat is headed next, in world coordinates: the line's middle, a mark or the gate.
    target(id) {
      const r = tracker(id), leg = course.legs[r.leg];
      if (leg.kind === 'windward') return course.byId.windward;
      if (leg.kind === 'gate') return mid(course.gateLine);
      return mid(course.line);
    },
  };
}

const mid = l => ({ x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 });
