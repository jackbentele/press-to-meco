// The helm turns commands into rudder and sheet positions. Commands come from the keyboard
// (src/input/controls.js), from tests and tools, and later from the AI, all in the same shape:
//
//   { steer: -1..1, fine: bool, main: -1|0|1, jib: -1|0|1,   // held inputs (+1 eases a sheet)
//     tack: bool, autoCycle: bool, hold: bool,               // one-shot presses
//     steady: bool,                                          // one-shot: steady helm on / off
//     auto: 0..3 }                                           // optional: set the auto-trim mode
//
// Assisted tacks and gybes, holding a wind angle and auto-trim live here too, so the AI and the
// player share one implementation.
//
// The steady helm (h.steady, the game's default for you) is the hold made automatic: steer with
// the keys as usual, and once you let go and the boat has settled, the helm holds the wind angle
// you left her on, following the shifts. Any steering key takes her straight back. Let go while
// pinching (above the best upwind angle, or head to wind) and she is held on that best angle
// instead, so letting go never leaves her stalled in irons. With Shift the steering keys nudge
// the held angle a little at a time, as they do in a plain hold.

import { MAIN, JIB, TRIM, clamp } from './sails.js';
import { bestSheets, wrap180 } from './boat.js';
import { bestVmg } from './polar.js';

export const HELM = {
  rudderRate: 1.6,    // rudder travel per second while a steering key is held (full scale = 1)
  centreRate: 2.5,    // and back to centre once it's released
  fineLimit: 0.5,     // Shift: half the rudder and half the rate, for fine steering upwind
  sheetRate: 0.2,     // sheet travel per second (0..1), so 5 s from hard in to fully eased
  autoRate: 0.15,     // auto-trim moves the sheets a little slower than a human can
  tackRudder: 1.0,    // rudder used by the assisted tack: hard over, to get through the no-go fast
  gybeRudder: 0.6,    // and the assisted gybe: smoother, the boat keeps its speed
  assistRate: 1.4,    // rudder slew for the assists
  holdNudge: 5,       // deg/s the held TWA moves while a steering key is down (Shift: holdNudgeFine)
  holdNudgeFine: 1.5,
  holdMaxYaw: 4,      // deg/s: hold mode corrects gently
  holdRudder: 0.5,
  steadyRudder: 0.05, // steady helm: the hold takes over once the rudder is back within this of centre
  steadyYaw: 2,       // and the boat is turning slower than this (deg/s)
  tackMin: 38, tackMax: 89,      // the assisted tack exits at the mirrored TWA, clamped to this range
  gybeMin: 91, gybeMax: 175,
};

// Auto-trim modes: 0 off, 1 jib, 2 jib and main, 3 perfect (tests and tools only; no cap, no lag).
export const AUTO_NAMES = ['off', 'jib', 'both', 'perfect'];

// opts.cap: the best share of the polar this crew's trim reaches, whatever the mode (the AI's
// skill; 1 for you). An AI also sets holdYaw and holdRudder: it steers to its held angle more
// briskly than your gentle autopilot.
export function createHelm(opts = {}) {
  return { mode: 'manual', auto: opts.auto ?? 0, cap: opts.cap ?? 1, holdTwa: 0, target: 0, dir: 0, kind: '', after: 'manual', steady: !!opts.steady };
}

// Rudder that turns the boat toward heading `hdg` without overshooting: a feed-forward on the
// yaw rate the rudder can make at this speed, plus damping. dir forces the turn direction.
function steerTo(b, hdg, maxYaw, rmax, dir = 0) {
  let e = wrap180(hdg - b.hdg);
  if (dir && Math.sign(e) === -dir && Math.abs(e) > 90) e += 360 * dir;
  const per = b.perRudder || 1;
  const want = clamp(e * 1.2, -maxYaw, maxYaw);
  return { r: clamp(want / per + 0.25 * (want - b.yawRate) / per, -rmax, rmax), e };
}

const slew = (v, to, rate) => (to > v ? Math.min(to, v + rate) : Math.max(to, v - rate));

export function stepHelm(h, b, cmd = {}, dt, w) {
  const C = HELM;
  const twa = wrap180(w.twd - b.hdg);
  const steer = clamp(cmd.steer || 0, -1, 1);
  const fine = !!cmd.fine;

  if (cmd.auto !== undefined) h.auto = cmd.auto;
  if (cmd.autoCycle) h.auto = (h.auto + 1) % 3;

  if (cmd.hold) {
    if (h.mode === 'hold') h.mode = 'manual';
    else if (h.mode === 'manual') { h.mode = 'hold'; h.holdTwa = twa; }
    else h.after = h.after === 'hold' ? 'manual' : 'hold';   // pressed mid-tack: applies after
  }

  if (cmd.steady) {
    h.steady = !h.steady;
    if (!h.steady) { if (h.mode === 'hold') h.mode = 'manual'; else if (h.mode === 'tack') h.after = 'manual'; }
  }
  // Steady helm: a steering key takes the boat back from the hold (with Shift it nudges instead).
  if (h.steady && h.mode === 'hold' && steer && !fine) h.mode = 'manual';

  if (cmd.tack && h.mode !== 'tack') {
    const ref = h.mode === 'hold' ? h.holdTwa : twa;
    const a = Math.abs(ref), s = ref >= 0 ? -1 : 1;
    const isTack = a < 90;
    h.after = h.mode === 'hold' ? 'hold' : 'manual';
    h.kind = isTack ? 'tack' : 'gybe';
    h.target = s * (isTack ? clamp(a, C.tackMin, C.tackMax) : clamp(a, C.gybeMin, C.gybeMax));
    // A tack turns toward the wind (heading up), a gybe away from it.
    h.dir = isTack ? Math.sign(twa || 1) : -Math.sign(twa || 1);
    h.mode = 'tack';
  }

  // Rudder.
  if (h.mode === 'tack') {
    if (steer) { h.mode = 'manual'; }   // any steering input takes the helm back
    else {
      const amount = h.kind === 'tack' ? C.tackRudder : C.gybeRudder;
      const { r, e } = steerTo(b, w.twd - h.target, amount * (b.perRudder || 1), Math.min(1, amount + 0.2), h.dir);
      b.rudder = slew(b.rudder, r, C.assistRate * dt);
      if (Math.abs(e) < 2 && Math.abs(b.yawRate) < 1.5) {
        h.mode = h.after;
        if (h.mode === 'hold') h.holdTwa = h.target;
      }
    }
  }
  if (h.mode === 'hold') {
    if (steer) {
      // Steering keys nudge the held angle, like an autopilot's ±1° buttons: the target heading
      // moves the way the key points (TWA = TWD − heading, so right lowers TWA).
      const nudge = steer * (fine ? C.holdNudgeFine : C.holdNudge) * dt;
      h.holdTwa = wrap180(h.holdTwa - nudge);
    }
    const { r } = steerTo(b, w.twd - h.holdTwa, h.holdYaw ?? C.holdMaxYaw, h.holdRudder ?? C.holdRudder);
    b.rudder = slew(b.rudder, r, C.assistRate * dt);
  } else if (h.mode === 'manual') {
    const limit = fine ? C.fineLimit : 1;
    const rate = (steer ? C.rudderRate : C.centreRate) * (fine ? 0.5 : 1);
    b.rudder = slew(b.rudder, steer * limit, rate * dt);
    // Steady helm: hands off and settled, so hold this wind angle (never one that pinches).
    if (h.steady && !steer && Math.abs(b.rudder) <= C.steadyRudder && Math.abs(b.yawRate || 0) <= C.steadyYaw) {
      const up = bestVmg(w.tws, true, b.C).twa;
      h.mode = 'hold';
      h.holdTwa = Math.abs(twa) < up ? (twa >= 0 ? up : -up) : twa;
    }
  }

  // Sheets: manual keys on manual sails, auto-trim on the rest.
  const rate = C.sheetRate * (fine ? 0.5 : 1) * dt;
  const autoJib = h.auto >= 1, autoMain = h.auto >= 2;
  if (!autoMain && cmd.main) b.main = clamp(b.main + cmd.main * rate, 0, 1);
  if (!autoJib && cmd.jib) b.jib = clamp(b.jib + cmd.jib * rate, 0, 1);
  if (h.auto) {
    const awa = b.awa ?? twa;
    const best = bestSheets(awa, b.aws ?? w.tws, b.C);
    if (h.auto === 3) { b.main = best.main; b.jib = best.jib; }
    else {
      // The auto-trimmer chases the same target at a human pace; its ceiling is autoCap below.
      b.jib = slew(b.jib, best.jib, C.autoRate * dt);
      if (autoMain) b.main = slew(b.main, best.main, C.autoRate * dt);
    }
  }
  const capped = h.auto === 3 ? 0 : (autoJib ? JIB.weight : 0) + (autoMain ? MAIN.weight : 0);
  b.autoCap = Math.min(1 - (1 - TRIM.autoCap) * capped, h.cap ?? 1);
  return h;
}
