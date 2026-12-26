// One IACC-style boat. Speed doesn't come from summing raw forces: it lags toward a target,
//   target = polar(TWA, local TWS) × trim × heel efficiency × spinnaker state,
// which keeps the boat on its polar when sailed well and makes every mistake cost a readable
// share of it. Heel, leeway and yaw are lagged states on top of that.
//
// Conventions: heading and course are compass degrees. TWA and AWA are signed, + when the wind
// is on the starboard side (starboard tack). Heel is signed, + when the starboard rail is down,
// so on starboard tack the boat heels negative (to port). Rudder +1 turns to starboard.
// Speeds are knots; positions are metres.

import { polarSpeed } from './polar.js';
import { MAIN, JIB, TRIM, sailState, idealAngle, angleToSheet, clamp } from './sails.js';
import { KN } from './wind.js';

const RAD = Math.PI / 180;
export const wrap180 = a => ((a + 180) % 360 + 360) % 360 - 180;
export const wrap360 = a => ((a % 360) + 360) % 360;
const smooth = t => t * t * (3 - 2 * t);

// Heeling force falls away as the wind goes aft: 1 head to wind, 0.5 abeam, 0 dead downwind.
const sideFactor = absAwa => 0.5 * (1 + Math.cos(absAwa * RAD));

export const BOAT = {
  // The real thing, for rendering and (later) collisions.
  loa: 24.5, beam: 4.0, mass: 24000, sailArea: 320, mast: 32.5,

  tauAccel: 8,        // s: time constant speeding up toward the target
  tauCoast: 14,       // s: time constant slowing down (a 24 t boat carries way)
  turnCircle: 35,     // m: diameter at full rudder
  turnFloor: 2,       // kn: steering works as if the boat makes at least this, so it can leave irons
  tauYaw: 0.5,        // s: yaw rate lag behind the rudder
  rudderDrag: 0.002,  // kn/s lost per kn² of speed at full rudder (scales with rudder²)

  awsRef: 20,         // kn of apparent wind at which the boat is fully powered; above it, part of
                      // the sail's power is surplus, and surplus only adds heel
  heelRef: 22,        // deg of heel when fully powered close-hauled at awsRef
  tauHeel: 1.6,       // s
  heelDepower: 25,    // past this the boat slows
  heelRoundUp: 32,    // past this the rudder loses grip and the boat rounds up into the wind
  heelMax: 45,
  roundUpGain: 4,     // deg/s of round-up yaw per degree past heelRoundUp
  roundUpMax: 25,     // deg/s

  leewayK: 736,       // leeway (deg) = leewayK × side force / bsp²: about 3.5° close-hauled at speed
  leewayMax: 10,      // deg
  tauLeeway: 1.0,     // s

  // Seconds for a sail to cross and be sheeted on the new side.
  crossMainTack: 0.6, crossJibTack: 2.5, crossMainGybe: 1.4, crossJibGybe: 2.5,

  kiteUp: 105, kiteDown: 95,      // TWA (deg) where the auto spinnaker goes up and comes down
  kiteHoist: 6, kiteDrop: 4,      // s
  kiteMissing: 0.15,              // speed lost while the wrong headsail is up
};
// Heeling force coefficient, solved from heelRef: F = heelK × AWS² × sail heel coefficient × side.
BOAT.heelK = Math.sin(BOAT.heelRef * RAD) / (BOAT.awsRef ** 2 * sideFactor(25));

// C: the boat's class constants (src/sim/classes.js); the Cup boat's by default.
export const heelEfficiency = (absHeel, C = BOAT) =>
  absHeel <= C.heelDepower ? 1 : Math.max(0.5, 1 - ((absHeel - C.heelDepower) / 18) ** 2);

// Share of full power needed to reach polar speed at this apparent wind speed.
export const powerNeeded = (aws, C = BOAT) => (aws <= C.awsRef ? 1 : (C.awsRef / aws) ** 2);

// Apparent wind from true wind and boat speed. twa signed deg, speeds kn.
export function apparent(twa, tws, bsp) {
  const ax = tws * Math.cos(twa * RAD) + bsp, ay = tws * Math.sin(twa * RAD);
  return { awa: Math.atan2(ay, ax) / RAD, aws: Math.hypot(ax, ay) };
}

// The trim model on its own, shared by the step and the perfect-trim solver. sides and crossing
// progress default to "both sails settled on the leeward side"; s.C is the boat's class.
export function trimModel(main, jib, awa, aws, s = {}) {
  const C = s.C ?? BOAT;
  const absAwa = Math.abs(awa);
  const lee = awa >= 0 ? -1 : 1;
  const wa = side => {
    let a = side === -1 ? awa : -awa;   // wind angle on the sail's windward side
    if (a < -90) a += 360;              // by the lee
    return a;
  };
  const ms = sailState(MAIN, main, wa(s.mainSide ?? lee));
  const js = sailState(JIB, jib, wa(s.jibSide ?? lee));
  const kM = smooth(s.mainCross ?? 1), kJ = smooth(s.jibCross ?? 1);
  const drive = MAIN.weight * ms.drive * kM + JIB.weight * js.drive * kJ;
  const heelC = MAIN.weight * ms.heel * kM + JIB.weight * js.heel * kJ;
  const need = powerNeeded(aws, C);
  const trim = Math.min(1, drive / need, s.autoCap ?? 1);
  const force = C.heelK * aws * aws * heelC * sideFactor(absAwa);
  const heelT = Math.min(C.heelMax, Math.asin(Math.min(1, force)) / RAD);
  return { ms, js, drive, heelC, need, trim, force, heelT, lee };
}

// The sheets a perfect trimmer would set right now: both sails at their best angle of attack,
// and when that's too much power, the main eased (then the jib) until the boat stands up.
// Inside the band where nothing is lost, it picks the middle so a small puff doesn't tip it over.
// C: the boat's class.
export function bestSheets(awa, aws, C = BOAT) {
  const wa = Math.abs(awa);
  const m0 = angleToSheet(MAIN, idealAngle(MAIN, wa)), j0 = angleToSheet(JIB, idealAngle(JIB, wa));
  const s = { C };
  const score = (m, j) => { const r = trimModel(m, j, awa, aws, s); return r.trim * heelEfficiency(r.heelT, C); };
  const full = trimModel(m0, j0, awa, aws, s);
  if (full.heelT <= C.heelDepower) return { main: m0, jib: j0 };
  const sweep = (from, f) => {
    const N = 120, vals = [];
    let best = -1;
    for (let i = 0; i <= N; i++) {
      const s = from + (1 - from) * i / N, v = f(s);
      vals.push([s, v]);
      if (v > best) best = v;
    }
    const top = vals.filter(([, v]) => v >= best - 1e-6);
    if (!top.length) return { s: from, best: 0 };   // NaN wind: leave the sheets at the ideal
    return { s: (top[0][0] + top[top.length - 1][0]) / 2, best };
  };
  const m = sweep(m0, s => score(s, j0));
  if (m.best >= 0.999) return { main: m.s, jib: j0 };
  const j = sweep(j0, s => score(m.s, s));
  return { main: m.s, jib: j.s };
}

// Integrated state: what a snapshot, a hash or an interpolation needs.
export const STATE_KEYS = ['x', 'y', 'hdg', 'bsp', 'heel', 'yawRate', 'leeway', 'rudder', 'main', 'jib',
  'mainSide', 'jibSide', 'mainCross', 'jibCross', 'kite', 'kiteTarget'];

// spec.cls: the boat's class (src/sim/classes.js), the Cup boat by default. It's kept on the
// boat as b.C, so everything downstream (helm, rules, race, AI) sails the same boat.
export function createBoat(spec = {}) {
  const b = {
    id: spec.id ?? 0,
    C: spec.cls ?? BOAT,
    x: spec.x ?? 0, y: spec.y ?? 0, hdg: spec.hdg ?? 0, bsp: spec.bsp ?? 0,
    heel: 0, yawRate: 0, leeway: 0, rudder: 0,
    main: spec.main ?? 0.15, jib: spec.jib ?? 0.1,
    mainSide: -1, jibSide: -1, mainCross: 1, jibCross: 1,
    kite: 0, kiteTarget: 0,
    autoCap: 1,
  };
  // Start with sails on the correct side and the spinnaker matching the angle, if a wind is given.
  if (spec.twd !== undefined) {
    const twa = wrap180(spec.twd - b.hdg);
    b.mainSide = b.jibSide = twa >= 0 ? -1 : 1;
    b.kite = b.kiteTarget = Math.abs(twa) > b.C.kiteUp ? 1 : 0;
  }
  return b;
}

// Advance one boat by dt in the local wind w = { twd, tws }. The helm has already set rudder,
// sheets and autoCap for this step.
export function stepBoat(b, dt, w) {
  const C = b.C ?? BOAT;
  const twa = wrap180(w.twd - b.hdg);
  const { awa, aws } = apparent(twa, w.tws, b.bsp);
  const absAwa = Math.abs(awa);

  // Sails cross when the apparent wind changes side: over the bow on a tack, over the stern on a
  // gybe. The few degrees of dead band stop them flickering head to wind or dead downwind.
  const want = awa >= 0 ? -1 : 1;
  if (absAwa > 3 && absAwa < 177) {
    const tack = absAwa < 90;
    if (b.mainSide !== want) { b.mainSide = want; b.mainCross = 0; b.mainCrossT = tack ? C.crossMainTack : C.crossMainGybe; }
    if (b.jibSide !== want) { b.jibSide = want; b.jibCross = 0; b.jibCrossT = tack ? C.crossJibTack : C.crossJibGybe; }
  }
  if (b.mainCross < 1) b.mainCross = Math.min(1, b.mainCross + dt / (b.mainCrossT || 1));
  if (b.jibCross < 1) b.jibCross = Math.min(1, b.jibCross + dt / (b.jibCrossT || 1));

  // Auto spinnaker, with hysteresis so it doesn't dither on a broad reach.
  const absTwa = Math.abs(twa);
  if (absTwa > C.kiteUp) b.kiteTarget = 1;
  else if (absTwa < C.kiteDown) b.kiteTarget = 0;
  if (b.kite < b.kiteTarget) b.kite = Math.min(1, b.kite + dt / C.kiteHoist);
  else if (b.kite > b.kiteTarget) b.kite = Math.max(0, b.kite - dt / C.kiteDrop);
  const kiteK = 1 - C.kiteMissing * Math.abs(b.kiteTarget - b.kite);

  const tm = trimModel(b.main, b.jib, awa, aws, b);

  // Heel lags toward the heeling force, to leeward.
  b.heel += (tm.heelT * tm.lee - b.heel) * dt / C.tauHeel;
  const absHeel = Math.abs(b.heel);
  const heelEff = heelEfficiency(absHeel, C);

  const polar = polarSpeed(twa, w.tws, C);
  const target = polar * tm.trim * heelEff * kiteK;

  b.bsp += (target - b.bsp) * dt / (target > b.bsp ? C.tauAccel : C.tauCoast);
  b.bsp -= C.rudderDrag * b.bsp * b.bsp * b.rudder * b.rudder * dt;
  if (b.bsp < 0) b.bsp = 0;

  // Leeway grows as the keel loses speed: the slide sideways after a tack or when pinching.
  const lwT = Math.min(C.leewayMax, C.leewayK * tm.force / Math.max(1, b.bsp) ** 2);
  b.leeway += (lwT - b.leeway) * dt / C.tauLeeway;

  // Turn rate scales with speed (constant turning circle), with a floor so it can leave irons.
  // Past the round-up heel the rudder stalls and the boat luffs into the wind on its own.
  const v = Math.max(b.bsp, C.turnFloor) * KN;
  const perRudder = v / (C.turnCircle / 2) / RAD;   // deg/s at full rudder
  let grip = 1, roundUp = 0;
  if (absHeel > C.heelRoundUp) {
    const over = absHeel - C.heelRoundUp;
    grip = Math.max(0.25, 1 - over / 10);
    roundUp = Math.min(C.roundUpMax, over * C.roundUpGain) * Math.sign(twa);
  }
  const yawT = b.rudder * perRudder * grip + roundUp;
  b.yawRate += (yawT - b.yawRate) * dt / C.tauYaw;
  b.hdg = wrap360(b.hdg + b.yawRate * dt);

  // Track over the ground: through-water speed along the heading, set off to leeward by leeway.
  const cog = wrap360(b.hdg + tm.lee * b.leeway);
  const mps = b.bsp * KN;
  b.x += Math.sin(cog * RAD) * mps * dt;
  b.y += Math.cos(cog * RAD) * mps * dt;

  // Instruments and the inputs to the next step's helm.
  b.tws = w.tws; b.twd = w.twd; b.twa = twa; b.awa = awa; b.aws = aws;
  b.polar = polar; b.target = target; b.trim = tm.trim; b.heelEff = heelEff; b.need = tm.need;
  b.drive = tm.drive; b.heelTarget = tm.heelT * tm.lee; b.kiteK = kiteK;
  b.ms = tm.ms; b.js = tm.js;
  b.cog = cog; b.sog = b.bsp;
  b.vmg = b.bsp * Math.cos((cog - w.twd) * RAD);
  b.pct = polar > 0.05 ? b.bsp / polar : 0;
  b.perRudder = perRudder;
  b.roundingUp = roundUp !== 0;
  return b;
}
