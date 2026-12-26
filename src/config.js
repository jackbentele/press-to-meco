// Query-string flags, read once at boot.
//   ?q=low|med|high   quality level (default med)
//   ?seed=N ?tws=K ?twd=D   wind conditions (seed, true wind speed in knots, direction it blows from).
//                           Without ?seed each race you set sail on has the next seed (main.js).
//   ?cam=chase|orbit|topdown|onboard   starting camera
//   ?stats=1   frame-time overlay     ?debug=1   wind-texture overlay
//   ?autostart=1   skip the Set sail screen     ?t0=S   fast-forward the boats S seconds at boot
//   ?auto=0|1|2   starting crew help (you trim both, you trim the main, crew trims)     ?hold=1   start holding the wind angle
//   ?leg=M ?laps=N   course size     ?seq=S   seconds from Set sail to the gun (default 120)
//   ?pilot=1   an AI crew sails your boat     ?ai=easy|medium|hard   the fleet's skill
//   ?fleet=N   how many AI boats (0–6, default 6)     ?aifouls=1   umpire AI-against-AI contact too
//   ?steady=0|1   the steady helm (let go and she holds her wind angle): off or on (else as you left it; Z toggles)
//   ?boat=j24|santana22|buccaneer240|iacc   the class (else the start screen's pick)
//   ?venue=bay|nantucket|galveston|sf|auckland   race at this venue whatever the boat (else the boat's own, src/venues.js)
//
// The start screen (src/hud/title.js) picks the boat, breeze, fleet and crew help; a flag given
// here wins over it (given.* says which were), and ?autostart=1 skips the screen altogether.

import { CLASS_IDS } from './sim/classes.js';
import { VENUE_IDS } from './venues.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : d);

export const CONFIG = {
  quality: q.get('q') || 'med',
  seed: num('seed', 1),
  tws: num('tws', 12),
  twd: num('twd', 0),
  cam: q.get('cam') || 'chase',
  stats: q.get('stats') === '1',
  debug: q.get('debug') === '1',
  autostart: q.get('autostart') === '1',
  t0: Math.max(0, Math.min(1200, num('t0', 0))),
  hud: q.get('hud') !== '0',      // ?hud=0 hides the key strip and panels, for clean screenshots
  topHeight: Math.max(90, Math.min(1600, num('toph', 380))),   // ?toph=M: top-down camera height
  auto: Math.round(Math.max(0, Math.min(2, num('auto', 0)))),   // ?auto=0|1|2: your starting crew help (T cycles it)
  // ?hold=1: start holding the wind angle (Z toggles it); ?hold=150: bear away and hold 150° TWA
  hold: !q.has('hold') ? false : q.get('hold') === '1' ? true : num('hold', true),
  leg: q.has('leg') ? Math.max(100, Math.min(1500, num('leg', 400))) : null,   // gate to windward mark (m); null: the class's
  laps: Math.round(Math.max(1, Math.min(4, num('laps', 2)))),
  seq: Math.max(0, Math.min(600, num('seq', 120))),      // Set sail to the gun (s)
  pilot: q.get('pilot') === '1',
  approach: q.get('approach') === 'reach' ? 'reach' : 'beat',   // ?approach=reach: the older opening, reaching below the line (regatta.js)
  ai: ['easy', 'medium', 'hard'].includes(q.get('ai')) ? q.get('ai') : 'medium',
  fleet: Math.round(Math.max(0, Math.min(6, num('fleet', 6)))),
  aiFouls: q.get('aifouls') === '1',
  boat: CLASS_IDS.includes(q.get('boat')) ? q.get('boat') : null,
  venue: VENUE_IDS.includes(q.get('venue')) ? q.get('venue') : null,
  steady: q.has('steady') ? q.get('steady') !== '0' : null,   // null: as you left it (on, the first time)
  guide: q.get('guide'),   // ?guide=penalties: open the handbook at that chapter (src/hud/handbook.js; any other value: where it was last read)
  given: { seed: q.has('seed'), tws: q.has('tws'), twd: q.has('twd'), ai: q.has('ai'), auto: q.has('auto'), laps: q.has('laps') },
};

// pixelRatio caps the device ratio; dyn is the dynamic-resolution range applied on top of it;
// paint turns on the painted finish (post.js).
export const QUALITY = {
  low:  { name: 'low',  pixelRatio: 1.0,  grid: 160, msaa: 0, grain: 0.0,   detail: 0, waves: 3, paint: 0, dyn: [0.6, 1.0] },
  med:  { name: 'med',  pixelRatio: 1.25, grid: 256, msaa: 4, grain: 0.022, detail: 1, waves: 4, paint: 1, dyn: [0.7, 1.0] },
  high: { name: 'high', pixelRatio: 1.5,  grid: 320, msaa: 4, grain: 0.026, detail: 1, waves: 4, paint: 1, dyn: [0.8, 1.0] },
};

export const quality = QUALITY[CONFIG.quality] || QUALITY.med;
