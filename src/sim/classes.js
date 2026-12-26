// The boat classes. Every race is one-design: the whole fleet sails the class you pick. Each class
// carries what the sim needs (its polar, size, weight, how it steers, heels and makes leeway, how
// long its sails take to cross), what the course and the AI need (a length scale and the leg), and
// what the renderer needs (hull, rig, deck, crew, and your boat's colours and name).
//
// The Cup boat is the original: its numbers are boat.js BOAT and polar.js POLAR, unchanged. The
// other three are boats from Dad's own sailing:
//   Wave         a J/24 (Rod Johnstone, 1977): the one-design keelboat. Light, lively, planes
//                downwind in a breeze, tacks in a few seconds. Five crew.
//   Gold Fever   a Santana 22 (Gary Mull, 1966): a masthead sloop with half its weight in the
//                keel. Steady and forgiving, slower than the J. In 1970s harvest gold.
//   The Bayliner a Bayliner Buccaneer 240 (1975–79): a family cruiser with a shoal swing keel.
//                The heaviest of the three for its size; it carries its way, makes more leeway
//                and points lower.
//
// Polars share polar.js's axes (TWA rows 32…180, TWS columns 6…20 kn) and its rules: each row
// rises with the wind, each column peaks on a reach, and the best VMG angles fall where real boats
// sail them (tests/classes.test.js). Small-boat numbers follow their PHRF ratings (J/24 about 171
// s/mile, Santana 22 about 246, Buccaneer 240 about 270) and hull speeds (about 6 kn for all three).
//
// scale: lengths on the course (start line, gate) and in the AI's traffic and rounding rules, as a
// share of the Cup boat's. About √(LOA ratio): a Froude scale, so the small boats meet the same
// situations in about the same time. leg: the default gate-to-windward-mark distance, chosen so a
// race lasts about 11–12 minutes after the gun in 12 kn.

import { BOAT } from './boat.js';
import { POLAR, bestVmg } from './polar.js';

const FT = 0.3048;

const IACC = {
  id: 'iacc', name: 'Cup boat', type: "America's Cup class", year: '2000s',
  blurb: 'The 24-tonne Cup yacht: huge sails, a big crew, and she carries her way for ages.',
  ...BOAT, polar: POLAR, leeway: 3,
  scale: 1, leg: 400, tackCost: 9,
  render: {
    model: true,                       // the Blender hull, deck and crew (models.js)
    L: 24.5, B: 4.1, mastS: 0.42, mastH: 32, boomY: 2.3, boomLen: 8.6, forestay: 0.83,
    camera: 1,
    you: { hull: 'navy', panel: 'mustard', crew: 'mustard' },
  },
};

// The small boats: tiller-steered, quick, and a crew sitting out on the windward rail.
const small = {
  turnFloor: 1.5, tauYaw: 0.3, tauHeel: 0.9, heelMax: 45, roundUpGain: 4, roundUpMax: 30, leewayMax: 10,
  tauLeeway: 0.7, kiteMissing: 0.15, kiteUp: 105, kiteDown: 95,
};

const J24 = {
  ...BOAT, ...small,
  id: 'j24', name: 'Wave', type: 'J/24', year: '1977',
  blurb: 'The one-design keelboat. Light and lively, quick through a tack, and she planes downwind when it blows.',
  loa: 24 * FT, beam: 8.9 * FT, mass: 1406, sailArea: 24, mast: 9.2,
  tauAccel: 3, tauCoast: 6, turnCircle: 12, rudderDrag: 0.0035,
  awsRef: 17, heelRef: 20, heelDepower: 22, heelRoundUp: 30,
  crossMainTack: 0.4, crossJibTack: 1.4, crossMainGybe: 0.8, crossJibGybe: 1.5,
  kiteHoist: 4, kiteDrop: 3,
  leeway: 3.5,
  polar: [
    /*  32 */ [3.3, 4.0, 4.4, 4.6, 4.7, 4.75, 4.8],
    /*  38 */ [4.1, 4.8, 5.15, 5.35, 5.45, 5.5, 5.55],
    /*  45 */ [4.8, 5.45, 5.8, 6.0, 6.1, 6.15, 6.2],
    /*  60 */ [5.3, 5.95, 6.3, 6.55, 6.7, 6.8, 6.95],
    /*  90 */ [5.6, 6.3, 6.7, 7.0, 7.25, 7.5, 8.1],
    /* 110 */ [5.6, 6.35, 6.85, 7.25, 7.6, 7.95, 8.7],
    /* 135 */ [5.0, 5.95, 6.6, 7.15, 7.65, 8.2, 9.4],
    /* 150 */ [4.3, 5.3, 6.05, 6.65, 7.2, 7.8, 9.1],
    /* 165 */ [3.6, 4.6, 5.4, 6.1, 6.7, 7.3, 8.6],
    /* 180 */ [3.3, 4.2, 5.0, 5.7, 6.3, 6.9, 8.1],
  ],
  scale: 0.55, leg: 290, tackCost: 4,
  render: {
    L: 24 * FT, B: 8.9 * FT, mastS: 0.4, mastH: 9.2, boomY: 0.95, boomLen: 3.1, forestay: 0.96,
    freeboard: [0.78, 0.62], depth: 0.42, beamAt: 0.6, transom: 0.8,
    cabin: { from: 0.22, to: 0.52, h: 0.28, w: 0.58, windows: false },
    cockpit: [0.6, 0.97], crew: [0.42, 0.5, 0.58, 0.66], helm: 0.8, rails: true,
    camera: 0.52,
    // White with a broad green stripe, like a wave (Jack, until there's a photo of her).
    you: { hull: 'hull_white', panel: 'wave_green', crew: 'wave_green', stripe: 'wave_green', stripeW: 0.13, kite: ['wave_green', 'hull_white'] },
  },
};

const SANTANA22 = {
  ...BOAT, ...small,
  id: 'santana22', name: 'Gold Fever', type: 'Santana 22', year: '1966',
  blurb: 'A Gary Mull masthead sloop with half her weight in the keel. Steady, forgiving, and proudly gold.',
  loa: 22.3 * FT, beam: 7.8 * FT, mass: 1179, sailArea: 20.3, mast: 8.2,
  tauAccel: 3.5, tauCoast: 7, turnCircle: 11, rudderDrag: 0.0035,
  awsRef: 15, heelRef: 23, heelDepower: 22, heelRoundUp: 30,
  crossMainTack: 0.4, crossJibTack: 1.5, crossMainGybe: 0.9, crossJibGybe: 1.6,
  kiteHoist: 4.5, kiteDrop: 3,
  leeway: 4,
  polar: [
    /*  32 */ [3.0, 3.6, 4.0, 4.25, 4.33, 4.38, 4.42],
    /*  38 */ [3.8, 4.42, 4.75, 4.93, 5.02, 5.07, 5.12],
    /*  45 */ [4.4, 5.0, 5.35, 5.55, 5.65, 5.7, 5.75],
    /*  60 */ [4.9, 5.5, 5.85, 6.05, 6.15, 6.2, 6.3],
    /*  90 */ [5.2, 5.8, 6.15, 6.35, 6.5, 6.6, 6.75],
    /* 110 */ [5.2, 5.85, 6.25, 6.5, 6.7, 6.85, 7.05],
    /* 135 */ [4.6, 5.4, 5.95, 6.3, 6.6, 6.85, 7.2],
    /* 150 */ [4.0, 4.8, 5.4, 5.9, 6.25, 6.55, 7.0],
    /* 165 */ [3.4, 4.2, 4.9, 5.4, 5.85, 6.2, 6.7],
    /* 180 */ [3.1, 3.9, 4.55, 5.1, 5.55, 5.9, 6.4],
  ],
  scale: 0.53, leg: 250, tackCost: 4.5,
  render: {
    L: 22.3 * FT, B: 7.8 * FT, mastS: 0.38, mastH: 8.2, boomY: 0.9, boomLen: 2.8, forestay: 0.97,
    freeboard: [0.8, 0.6], depth: 0.4, beamAt: 0.55, transom: 0.7,
    cabin: { from: 0.2, to: 0.56, h: 0.38, w: 0.62, windows: true },
    cockpit: [0.62, 0.97], crew: [0.5, 0.6], helm: 0.8, rails: false,
    camera: 0.5,
    you: { hull: 'harvest_gold', panel: 'shadow_warm', crew: 'shadow_warm', stripe: 'shadow_warm' },
  },
};

const BUCCANEER240 = {
  ...BOAT, ...small,
  id: 'buccaneer240', name: 'The Bayliner', type: 'Bayliner Buccaneer 240', year: '1975',
  blurb: 'A 1970s family cruiser with a shoal swing keel. She carries her way, slides a little to leeward, and never minds a puff.',
  loa: 23.67 * FT, beam: 8 * FT, mass: 1814, sailArea: 20.4, mast: 8.4,
  tauAccel: 4.5, tauCoast: 8.5, turnCircle: 13, rudderDrag: 0.0035,
  awsRef: 15, heelRef: 23, heelDepower: 22, heelRoundUp: 31,
  crossMainTack: 0.5, crossJibTack: 1.8, crossMainGybe: 1.0, crossJibGybe: 1.8,
  kiteHoist: 6, kiteDrop: 4,
  leeway: 5,
  polar: [
    /*  32 */ [2.6, 3.2, 3.6, 3.9, 4.0, 4.1, 4.15],
    /*  38 */ [3.4, 4.05, 4.42, 4.7, 4.83, 4.88, 4.92],
    /*  45 */ [4.0, 4.7, 5.1, 5.4, 5.55, 5.6, 5.65],
    /*  60 */ [4.5, 5.2, 5.65, 5.95, 6.1, 6.2, 6.25],
    /*  90 */ [4.8, 5.55, 6.0, 6.3, 6.5, 6.6, 6.75],
    /* 110 */ [4.8, 5.6, 6.1, 6.45, 6.65, 6.8, 7.0],
    /* 135 */ [4.2, 5.1, 5.7, 6.15, 6.5, 6.75, 7.05],
    /* 150 */ [3.6, 4.5, 5.15, 5.7, 6.1, 6.4, 6.85],
    /* 165 */ [3.0, 3.9, 4.6, 5.2, 5.65, 6.0, 6.55],
    /* 180 */ [2.7, 3.6, 4.3, 4.9, 5.35, 5.75, 6.3],
  ],
  scale: 0.54, leg: 220, tackCost: 5.5,
  render: {
    L: 23.67 * FT, B: 8 * FT, mastS: 0.39, mastH: 8.4, boomY: 1.0, boomLen: 2.75, forestay: 0.97,
    freeboard: [0.98, 0.78], depth: 0.38, beamAt: 0.55, transom: 0.72,
    cabin: { from: 0.18, to: 0.6, h: 0.5, w: 0.66, windows: true },
    cockpit: [0.64, 0.97], crew: [0.55, 0.65], helm: 0.82, rails: true,
    camera: 0.52,
    // A cream 1970s hull with a chocolate cove stripe and an orange one under it.
    you: { hull: 'sail_cream', panel: 'shadow_warm', crew: 'vermilion', stripe: 'shadow_warm', stripe2: 'buoy_orange' },
  },
};

// The order on the start screen: Dad's three, then the Cup boat.
export const CLASSES = [J24, SANTANA22, BUCCANEER240, IACC];
export const CLASS_IDS = CLASSES.map(c => c.id);
const byId = Object.fromEntries(CLASSES.map(c => [c.id, c]));
// The small boats' derived numbers (the Cup boat keeps boat.js's): the heeling force coefficient
// from heelRef, as boat.js works it out, and the leeway coefficient that gives c.leeway degrees
// close-hauled and fully powered at the boat's 12 kn upwind speed (the Cup boat's 736 gives about
// 3.5° at 9 kn).
const RAD = Math.PI / 180;
for (const c of CLASSES) {
  if (c === IACC) continue;
  c.heelK = Math.sin(c.heelRef * RAD) / (c.awsRef ** 2 * 0.5 * (1 + Math.cos(25 * RAD)));
  c.leewayK = c.leeway * bestVmg(12, true, c).bsp ** 2 / Math.sin(c.heelRef * RAD);
}

export const classOf = id => byId[id] ?? IACC;
export { IACC };
