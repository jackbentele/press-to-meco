// Keyboard → helm commands (the shape src/sim/helm.js documents). Read once per sim step, inside
// the fixed 60 Hz loop, so input timing doesn't depend on the screen's refresh rate.
//
//   ← →     steer (the rudder ramps while held and recentres on release)
//   ↑ ↓     main sheet: ↑ trims in, ↓ eases
//   W S     jib sheet:  W trims in, S eases
//   Shift   halves the rate (and the rudder throw, for fine steering)
//   Space   assisted tack or gybe
//   T       crew help: you trim both → you trim the main → crew trims
//   Z       steady helm on / off: let go and the helm holds your wind angle (Shift + ← → nudge it)
//
// Keys the sim doesn't use (cameras, map, pause...) come back in `presses` for the HUD and
// renderer to handle.

export const KEYS = {
  left: 'ArrowLeft', right: 'ArrowRight',
  mainIn: 'ArrowUp', mainOut: 'ArrowDown',
  jibIn: 'KeyW', jibOut: 'KeyS',
  tack: 'Space', auto: 'KeyT', hold: 'KeyZ',
};

// The controls card, for the HUD and the debug view.
export const HELP = [
  ['← →', 'steer'], ['↑ ↓', 'main sheet (in / ease)'], ['W S', 'jib sheet (in / ease)'],
  ['Shift', 'fine: half rate, or nudge the held angle'], ['Space', 'tack / gybe'], ['T', 'crew help: you trim both / main / crew trims'],
  ['Z', 'steady helm on / off (let go and she holds her wind angle)'],
];

export function createControls(kb) {
  return {
    // One helm command for this step. presses holds every key tapped since the last read.
    read() {
      const presses = kb.takePresses();
      const d = code => (kb.isDown(code) ? 1 : 0);
      return {
        steer: d(KEYS.right) - d(KEYS.left),
        fine: kb.shift,
        main: d(KEYS.mainOut) - d(KEYS.mainIn),
        jib: d(KEYS.jibOut) - d(KEYS.jibIn),
        tack: presses.has(KEYS.tack),
        autoCycle: presses.has(KEYS.auto),
        hold: presses.has(KEYS.hold),
        presses,
      };
    },
  };
}
