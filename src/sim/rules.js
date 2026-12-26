// The racing rules, simplified and umpired on the water as the Cup was: contact decides. When two
// hulls touch, the boat that was required to keep clear gets a penalty; touching a mark of the leg
// you're on (or the committee boat at the start and finish) is a penalty too. A penalty is cleared
// with a 360° turn, or costs 60 s at the finish (race.js keeps the count).
//
// Who keeps clear (the rule book's part 2, in order):
//   13  a boat tacking (past head to wind, not yet close-hauled on the new tack) keeps clear;
//   10  on opposite tacks, port keeps clear of starboard;
//   12  on the same tack and not overlapped, the boat clear astern keeps clear;
//   11  on the same tack and overlapped, the windward boat keeps clear;
//   16  but a right-of-way boat that turns into the other (more than 20° toward her in the last
//       3 s, and more than she turned back) gives no room to keep clear: the penalty is hers.
// Mark-room (rule 18) isn't modelled: at a mark the rules above still decide. Rule 31 counts only
// the marks that begin, bound or end your current leg; others are just pushed off.
//
// In the game the umpires watch you: contact between two AI boats pushes them apart and slows
// them like any other, but isn't penalized (opts.aiFouls turns that back on). Otherwise the
// AI-against-AI penalties (eight or so a race) decide too many results, and every crew's skill
// gets lost in them.
//
// Hulls are capsules (a segment along the centreline with the beam as its width). Contact pushes
// the boats apart and costs them speed. Everything here runs inside the fixed step, before the
// race checks (so a push across a mark's line is still seen), and it's as deterministic as the sim.

import { BOAT, wrap180 } from './boat.js';
import { NO_GO } from './polar.js';

const RAD = Math.PI / 180;
// Each hull's capsule from its class (b.C, src/sim/classes.js; the Cup boat's by default).
const dims = b => b.C ?? BOAT;
export const hullRadius = b => dims(b).beam / 2;                   // capsule radius
export const hullHalf = b => dims(b).loa / 2 - dims(b).beam / 2;   // half the centreline segment
const COOLDOWN = 10;                     // s before the same pair (or boat and mark) can foul again
const SLOW = 0.6;                        // speed kept on first contact

const fwd = h => [Math.sin(h * RAD), Math.cos(h * RAD)];
export function hullSegment(b, half = hullHalf(b)) {
  const [fx, fy] = fwd(b.hdg);
  return [[b.x - fx * half, b.y - fy * half], [b.x + fx * half, b.y + fy * half]];
}

// Closest points between segments p1–q1 and p2–q2: { d, a, b }.
export function segmentDistance(p1, q1, p2, q2) {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1]], d2 = [q2[0] - p2[0], q2[1] - p2[1]], r = [p1[0] - p2[0], p1[1] - p2[1]];
  const a = d1[0] * d1[0] + d1[1] * d1[1], e = d2[0] * d2[0] + d2[1] * d2[1], f = d2[0] * r[0] + d2[1] * r[1];
  const c = d1[0] * r[0] + d1[1] * r[1], b = d1[0] * d2[0] + d1[1] * d2[1], den = a * e - b * b;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  let s = 0, t = 0;
  if (a < 1e-9 && e < 1e-9) { /* two points */ }
  else if (a < 1e-9) t = clamp01(f / e);              // the first is a point
  else if (e < 1e-9) s = clamp01(-c / a);             // the second is a point (a mark)
  else {
    s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
  }
  const pa = [p1[0] + d1[0] * s, p1[1] + d1[1] * s], pb = [p2[0] + d2[0] * t, p2[1] + d2[1] * t];
  return { d: Math.hypot(pa[0] - pb[0], pa[1] - pb[1]), a: pa, b: pb };
}

const tackOf = b => (wrap180(b.twd - b.hdg) >= 0 ? 1 : -1);          // +1 starboard, −1 port
const tacking = b => !!b.tacking;   // set each step by createRules: a luffing boat isn't tacking

// a is clear astern of b: a's whole hull is behind a line abeam of b's stern.
function clearAstern(a, b) {
  const [fx, fy] = fwd(b.hdg), lb = dims(b).loa / 2, la = dims(a).loa / 2;
  const sx = b.x - fx * lb, sy = b.y - fy * lb;
  const [ax, ay] = fwd(a.hdg);
  const ends = [[a.x + ax * la, a.y + ay * la], [a.x - ax * la, a.y - ay * la]];
  return ends.every(([x, y]) => (x - sx) * fx + (y - sy) * fy < 0);
}

// Which of two boats must keep clear (the boat object), and the rule that says so.
export function giveWay(a, b) {
  const ta = tacking(a), tb = tacking(b);
  if (ta !== tb) return { boat: ta ? a : b, rule: 13 };
  const sa = tackOf(a), sb = tackOf(b);
  if (!ta && sa !== sb) return { boat: sa < 0 ? a : b, rule: 10 };
  // Clear astern only counts one way round: at very different headings each hull can be behind
  // the other's stern line, and then they're treated as overlapped.
  const aAstern = clearAstern(a, b), bAstern = clearAstern(b, a);
  if (aAstern && !bAstern) return { boat: a, rule: 12 };
  if (bAstern && !aAstern) return { boat: b, rule: 12 };
  // Overlapped on the same tack (or both tacking): the windward one keeps clear. On starboard the
  // wind comes over the right side, so b is to windward of a when it's on the right of their
  // shared heading; both boats get the same answer. Heading opposite ways (one beating, one
  // running), the windward one is simply the one further up the wind.
  const [ax, ay] = fwd(a.hdg), [bx, by] = fwd(b.hdg);
  const fx = ax + bx, fy = ay + by;
  let bWindward;
  if (Math.hypot(fx, fy) > 0.5) {
    const left = fx * (b.y - a.y) - fy * (b.x - a.x) > 0;
    bWindward = sa > 0 ? !left : left;
  } else {
    const [ux, uy] = fwd(a.twd);
    bWindward = (b.x - a.x) * ux + (b.y - a.y) * uy > 0;
  }
  return { boat: bWindward ? b : a, rule: ta ? 13 : 11 };
}

// Rule 16: did right-of-way boat r turn into boat g lately? then (3 s ago) and now are samples
// of each boat's { x, y, hdg }; true when r turned more than 20° toward the side g was on, and
// further than g turned toward her.
function turnedInto(rThen, rNow, gThen, gNow) {
  const into = (meThen, meNow, other) => {
    const side = Math.sign(wrap180(Math.atan2(other.x - meThen.x, other.y - meThen.y) / RAD - meThen.hdg));
    return side * wrap180(meNow.hdg - meThen.hdg);
  };
  const r = into(rThen, rNow, gThen), g = into(gThen, gNow, rThen);
  return r > 20 && r > g;
}

// course: the marks to keep off. race: where penalties are recorded (race.penalize). opts:
// { isAI: id → true for an AI crew's boat, aiFouls: penalize contact between two AI boats too }.
// Without isAI every contact is umpired.
export function createRules(course, race, opts = {}) {
  const umpired = (a, b) => opts.aiFouls || !opts.isAI || !(opts.isAI(a.id) && opts.isAI(b.id));
  const last = new Map();   // pair key → time of the last foul
  const past = new Map();   // boat id → { x, y, hdg } samples, every 0.5 s for the last 3 s
  const HISTORY = 6;

  // The marks that begin, bound or end a boat's current leg (rule 31).
  const ends = kind => (kind === 'start' || kind === 'finish' ? ['pin', 'committee'] : kind === 'windward' ? ['windward'] : kind === 'gate' ? ['gate-port', 'gate-stbd'] : []);
  const inPlay = (b, m) => {
    const r = race.tracker(b.id);
    if (r.finished !== null) return false;
    return ends(course.legs[r.leg].kind).includes(m.id) || (r.leg > 0 && ends(course.legs[r.leg - 1].kind).includes(m.id));
  };
  const obstacles = course.marks.map(m => m.kind === 'committee'
    ? { m, half: 5, r: 2.3, hdg: course.twd }                   // a 14 m launch lying head to wind
    : { m, half: 0, r: m.kind === 'pin' ? 1.25 : 1.7, hdg: 0 });

  const foul = (key, t) => {
    const at = last.get(key);
    last.set(key, t);
    return at === undefined || t - at > COOLDOWN;
  };

  function push(b, nx, ny, depth) {
    b.x += nx * depth;
    b.y += ny * depth;
  }

  return {
    step(world) {
      const t = world.t, boats = world.boats;
      // Tacking (rule 13) runs from the moment the wind crosses the bow until close-hauled.
      for (const b of boats) {
        const twa = wrap180(b.twd - b.hdg), side = twa >= 0 ? 1 : -1;
        if (b.tackSide !== undefined && side !== b.tackSide && Math.abs(twa) < 90) b.tackFlip = t;
        b.tackSide = side;
        b.tacking = b.tackFlip !== undefined && t - b.tackFlip < 10 && Math.abs(twa) < NO_GO + 13;
        let h = past.get(b.id);
        if (!h) past.set(b.id, (h = []));
        if (!h.length || t - h[h.length - 1].t >= 0.5) { h.push({ t, x: b.x, y: b.y, hdg: b.hdg }); if (h.length > HISTORY) h.shift(); }
      }
      const segs = boats.map(b => hullSegment(b));
      for (let i = 0; i < boats.length; i++) {
        for (let j = i + 1; j < boats.length; j++) {
          const A = boats[i], B = boats[j];
          const reach = (dims(A).loa + dims(B).loa) / 2 + 1, rr = hullRadius(A) + hullRadius(B);
          if (Math.abs(A.x - B.x) > reach || Math.abs(A.y - B.y) > reach) continue;
          const c = segmentDistance(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
          if (c.d >= rr) continue;
          // Push apart along the line between the closest points, half each.
          let nx = c.b[0] - c.a[0], ny = c.b[1] - c.a[1], n = Math.hypot(nx, ny);
          if (n < 1e-6) { nx = B.x - A.x; ny = B.y - A.y; n = Math.hypot(nx, ny) || 1; }
          nx /= n; ny /= n;
          const depth = (rr - c.d) / 2 + 0.01;
          push(A, -nx, -ny, depth);
          push(B, nx, ny, depth);
          const key = `${A.id}:${B.id}`;
          if (foul(key, t)) {
            A.bsp *= SLOW; B.bsp *= SLOW;
            if (!umpired(A, B)) continue;
            let g = giveWay(A, B);
            let other = g.boat === A ? B : A;
            const hr = past.get(other.id), hg = past.get(g.boat.id);
            if (g.rule !== 13 && hr?.length > 1 && hg?.length > 1 && turnedInto(hr[0], other, hg[0], g.boat)) {
              [g, other] = [{ boat: other, rule: 16 }, g.boat];
            }
            race.penalize(g.boat.id, { reason: 'foul', rule: g.rule, other: other.id }, t);
          } else {
            A.bsp *= 0.99; B.bsp *= 0.99;
          }
        }
        // Marks and the committee boat.
        const b = boats[i], loa = dims(b).loa, R = hullRadius(b);
        for (const o of obstacles) {
          const dx = b.x - o.m.x, dy = b.y - o.m.y;
          if (Math.abs(dx) > loa + o.half || Math.abs(dy) > loa + o.half) continue;
          if (dx * dx + dy * dy > (loa / 2 + o.half + o.r + R) ** 2) continue;
          const os = hullSegment({ x: o.m.x, y: o.m.y, hdg: o.hdg }, o.half);
          const c = segmentDistance(segs[i][0], segs[i][1], os[0], os[1]);
          if (c.d >= R + o.r) continue;
          let nx = c.a[0] - c.b[0], ny = c.a[1] - c.b[1], n = Math.hypot(nx, ny);
          if (n < 1e-6) { nx = dx; ny = dy; n = Math.hypot(nx, ny) || 1; }
          push(b, nx / n, ny / n, R + o.r - c.d + 0.01);   // the mark doesn't move
          if (foul(`${b.id}:${o.m.id}`, t)) {
            b.bsp *= SLOW;
            if (inPlay(b, o.m)) race.penalize(b.id, { reason: 'mark', mark: o.m.id }, t);
          } else b.bsp *= 0.99;
        }
      }
    },
  };
}
