// The race in the browser: the regatta (src/sim/regatta.js: the fleet, race, rules and AI crews)
// with your boat on the keyboard (src/input/). One fixed 60 Hz loop steps everyone, then checks
// the race and the rules, and its clock is the game's clock.

import { createLoop, DT } from './sim/world.js';
import { createRegatta } from './sim/regatta.js';
import { createKeyboard } from './input/keyboard.js';
import { createControls } from './input/controls.js';

// wind: the sim's wind (shared with the water). course: src/sim/course.js. gun: sim time of the
// start (s). level: the AI fleet's skill. fleet: how many AI boats. auto: your starting
// auto-trim (0 off, 1 jib, 2 both). hold: true starts your helm holding the wind angle; a number
// holds that TWA instead (+ starboard), e.g. 150 to run downwind. steady: your helm holds the
// wind angle whenever you let go of the steering keys (helm.js; Z turns it on and off). Without
// it Z is the plain hold. pilot: an AI crew sails your boat too (a demo, and for screenshots).
// aiFouls: umpire contact between two AI boats too. cls: the class the fleet sails (classes.js).
// approach: where you begin ('beat', or 'reach' for the older opening; regatta.js).
export function createFleet({ wind, course, gun = 120, level = 'medium', fleet = 6, seed = 1, auto = 0, hold = false, steady = false, pilot = false, aiFouls = false, cls, approach = 'beat' }) {
  const regatta = createRegatta({ wind, course, gun, level, fleet, seed, aiFouls, cls, you: { auto, pilot: pilot ? 0.85 : false, approach } });
  const { world, race } = regatta;

  const kb = createKeyboard();
  const controls = createControls(kb);
  let presses = new Set();
  const steadyHelm = (steady || !!hold) && !pilot;   // ?hold starts on the hold, which the steady helm is
  if (steadyHelm) world.helms[0].steady = true;
  let holdFirst = !!hold && !steadyHelm;
  let holdAngle = typeof hold === 'number' ? hold : null;

  const loop = createLoop(world, {
    beforeStep() {
      const you = controls.read();                     // read once per step, at sim rate
      for (const c of you.presses) presses.add(c);
      if (steadyHelm) { you.steady = you.hold; you.hold = false; }   // Z turns the steady helm on and off
      if (holdFirst) { you.hold = true; holdFirst = false; }
      else if (holdAngle !== null && world.helms[0].mode === 'hold') { world.helms[0].holdTwa = holdAngle; holdAngle = null; }
      return regatta.commands(you);
    },
    afterStep: () => regatta.after(),
  });

  return {
    world, loop, race, crews: regatta.crews,
    get steady() { return !!world.helms[0].steady; },    // is your helm holding the angle when you let go?
    get time() { return world.t + loop.alpha * DT; },    // the shared clock: wind, water, wakes
    // keys the sim doesn't use (C, 1-4, H, I, L, M, R, Tab...), for the cameras and the HUD
    takePresses() { const p = presses; presses = new Set(); return p; },
    // Drop every key tapped so far, before the sim has read it (taps on the title screen).
    discardInput() { kb.takePresses(); presses = new Set(); },
  };
}
