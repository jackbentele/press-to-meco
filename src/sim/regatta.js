// A whole race on the sim, with no browser: the fleet's starting places, the world (with wind
// shadow on), the race, the rules and the AI crews. fleet.js adds your keyboard and the render
// loop; the tests and tools/sim-run.js drive it directly.

import { createWorld, stepWorld, DT } from './world.js';
import { bestSheets, apparent, wrap360, BOAT } from './boat.js';
import { createRace } from './race.js';
import { createRules } from './rules.js';
import { createAI, setupFor, leadFor } from './ai.js';
import { bestVmg, polarSpeed } from './polar.js';
import { KN } from './wind.js';

// Invented crews, named for the Mediterranean winds. Their colours are boatMesh.js TEAMS, in order.
export const CREWS = ['You', 'Mistral', 'Sirocco', 'Levante', 'Tramontana', 'Bora', 'Libeccio'];

// You begin two minutes before the gun, close-hauled on starboard below the line, on a lane of
// your own to the middle of it, with the line, the committee boat and the fleet ahead of you from
// the first frame. The lanes are parallel, so no two cross, and a lane to the middle has the
// whole line's length to spare when a shift carries her off it. At her best she would be there
// about IN_HAND seconds before the gun: time for you to burn. Do nothing and the crew burns it
// for you (holdForGun below), which is a fair start, and one a sailor can better by trimming her
// himself and coming to the line at full speed. The AI boats begin above you, each on a starboard
// lane to its spot on the line, short of the point where it waits (ai.js setupFor).
// APPROACH: seconds of close-hauled sailing at the crew's best from your first position to the
// line. Measured hands-off without the crew holding her back, 126 s put her across 7–20 s after
// the gun (the Bayliner in a lull, 34 s).
// you.approach 'reach' is the older opening: below the right half of the line on a starboard beam
// reach, a beat's 95 s from the line (capped at 330 m), with the fleet's six spots to itself.
const APPROACH = 108;
// The crew's hold for the gun: they aim to cross AFTER seconds behind it, and never ease her
// below FLOOR of her speed (she must still steer). They sail her at her best until that would
// take easing below ENGAGE of it (about 50 s out, with 11 s in hand), and only then ease: like
// the AI crews she gets up near the line first and waits there. Measured hands-off, easing a
// little all the way up left her among the waiting fleet, bumped by them and late.
const AFTER = 1.5, FLOOR = 0.3, ENGAGE = 0.76;
const YOU = { x: 40, twa: 90 };
// The spread of spots along the line (course x, m). Clear of the ends, and further from the pin:
// boats burn time on starboard by reaching toward it, so the pin-end spot needs room to do that.
const SPOTS = [-65, 95];

// wind, course: the sim's wind and course.js. gun: sim time of the start (s). level: the AI
// fleet's skill ('easy', 'medium', 'hard'). fleet: how many AI boats (0–6). you: { auto (your
// starting auto-trim), pilot (an AI crew sails your boat too: true, or its skill 0–1) }.
// aiFouls: umpire contact between two AI boats too (by default only yours is, rules.js).
// cls: the class the whole fleet sails (classes.js; the Cup boat by default). The course should
// be laid for it (its scale); places below are the Cup boat's, scaled the same way.
export function createRegatta({ wind, course, gun = 120, level = 'medium', fleet = 6, seed = 1, you = {}, aiFouls = false, cls }) {
  const C = cls ?? BOAT, S = course.scale ?? 1;
  const V = bestVmg(12, true, C).bsp / bestVmg(12, true).bsp;   // the class's speed against the Cup boat's
  const n = Math.max(0, Math.min(CREWS.length - 1, fleet));
  const beat = !you.pilot && you.approach !== 'reach';
  const sailed = (you.pilot || beat ? 1 : 0) + n;
  const spots = Array.from({ length: sailed }, (_, k) => sailed === 1 ? 0 : (SPOTS[0] + (SPOTS[1] - SPOTS[0]) * k / (sailed - 1)) * S);
  const up = bestVmg(wind.baseTws, true, C), a = (up.twa + (C.leeway ?? 3)) * Math.PI / 180;
  const setup = setupFor(wind.baseTws, C, S), lead = leadFor(wind.baseTws, C, S);
  const lane = (id, spot) => {
    const sx = spot + setup * Math.tan(a), sy = -setup;
    return { id, x: sx + lead * Math.sin(a), y: sy - lead * Math.cos(a), twa: up.twa, spot, bsp: 6 * V };
  };
  // An AI crew sailing your boat starts on a lane like the rest, in the middle of the line.
  const mid = Math.floor(sailed / 2);
  const youY = -Math.max(160 * S, Math.min(330 * S, up.vmg * KN * 0.96 * 95));
  // Your own lane to the middle spot, from APPROACH seconds down it. No `spot`: no AI sails it.
  const down = Math.max(140 * S, Math.min(520 * S, up.vmg * KN * 0.96 * (you.secs ?? APPROACH)));
  const yours = { id: 0, x: spots[mid] + down * Math.tan(a), y: -down, twa: up.twa, bsp: 6 * V };
  const places = [you.pilot ? lane(0, spots[mid]) : beat ? yours : { ...YOU, x: YOU.x * S, y: youY, id: 0 }];
  for (let k = 1; k <= n; k++) places.push(lane(k, spots[you.pilot || beat ? (k <= mid ? k - 1 : k) : k - 1]));

  const specs = places.map(s => {
    const { x, y } = course.toWorld(s.x, s.y);
    const w = wind.sample(x, y, 0);
    const bsp = s.bsp ?? 8 * V;
    const aw = apparent(s.twa, w.tws, bsp);
    const sheets = bestSheets(aw.awa, aw.aws, C);   // set right for the opening angle: the first thing you feel is speed
    return { id: s.id, cls: C, x, y, hdg: wrap360(w.twd - s.twa), bsp, main: sheets.main, jib: sheets.jib, auto: s.id === 0 && !you.pilot ? you.auto ?? 0 : 3 };
  });
  const world = createWorld({ wind, boats: specs, shadows: true });
  const race = createRace(course, { gun });
  // Boat 0 is yours, umpired even when an AI crew sails it for you.
  const rules = createRules(course, race, { aiFouls, isAI: id => id !== 0 });
  const ai = createAI(course, race, {
    level, seed, tws: wind.baseTws, cls: C,
    boats: places.filter(p => p.spot !== undefined).map(p => ({ id: p.id, spot: p.spot, skill: p.id === 0 && typeof you.pilot === 'number' ? you.pilot : undefined })),
  });

  // Before the gun, a crew that trims both your sails (auto 2) won't sail you over the line
  // early: coming up to it with time in hand, they ease her (the helm's trim ceiling) so that
  // she crosses AFTER seconds behind the gun. b.inHand is that time in hand (s) while they are
  // holding her, for the HUD, and 0 otherwise. Trim a sail yourself and the timing is yours.
  const half = (C.loa ?? 24.5) / 2, RAD = Math.PI / 180;
  let holding = false;
  const holdForGun = () => {
    const b = world.boats[0], h = world.helms[0], toGun = gun - world.t;
    let cap = 1, inHand = 0, on = false;
    if (toGun > 0 && h.auto === 2 && course.legs[race.tracker(0).leg].kind === 'start') {
      const bow = course.toCourse(b.x + Math.sin(b.hdg * RAD) * half, b.y + Math.cos(b.hdg * RAD) * half);
      const dir = (b.cog ?? b.hdg) * RAD, vy = course.toCourse(Math.sin(dir), Math.cos(dir)).y;   // share of her speed that goes up the course
      const full = polarSpeed(b.twa ?? up.twa, wind.sample(b.x, b.y, world.t).tws, C) * KN * 0.96;
      if (bow.y < 0 && vy > 0.25 && full > 0.5) {
        const ttl = -bow.y / (full * vy);          // at the crew's best
        // The speed up the course to ease her to now so that she is at the line AFTER seconds
        // behind the gun, allowing that she sheds her way slowly (tauCoast; a heavy boat carries
        // it for a quarter of a minute): d(T) = v·T − (v − v0)·τ·(1 − e^(−T/τ)), solved for v.
        const T = toGun + AFTER, tau = C.tauCoast ?? 8, k = tau * (1 - Math.exp(-T / tau));
        const v0 = Math.max(0, (b.bsp ?? 0) * KN * vy);
        const v = (-bow.y - v0 * k) / Math.max(0.5, T - k);
        const want = Math.max(FLOOR, Math.min(1, v / (full * vy)));
        on = holding ? want < 0.985 : want < ENGAGE;
        if (on) { cap = want; inHand = Math.max(0, toGun - ttl); }
      }
    }
    holding = on;
    h.cap = (h.cap ?? 1) + (cap - (h.cap ?? 1)) * Math.min(1, DT / 0.8);   // eased and hardened over a second or so
    if (cap === 1 && h.cap > 0.995) h.cap = 1;
    b.inHand = inHand;
  };

  return {
    world, race, rules, ai, crews: CREWS.slice(0, n + 1),
    // The command function for one sim step: yours for boat 0 (unless the AI sails it).
    commands(yourCmd) {
      if (!you.pilot && you.holdBack !== false) holdForGun();
      return (b, i) => (ai.has(b.id) ? ai.command(world, i) : yourCmd || {});
    },
    // After each step: the rules settle any contact (pushing hulls apart), then the race checks
    // lines and marks over the whole of the step, push included, so no crossing goes unseen.
    after() { rules.step(world); race.step(world); },
    // One whole step, for tests and tools.
    step(yourCmd) { stepWorld(world, this.commands(yourCmd)); this.after(); },
  };
}
