// From the sim's boat state to what the 3D boat draws. Pure: no three.js, so tests can check it.
//
// Conventions that differ (see the sim's notes and src/render/boatMesh.js):
//   - Heel: the sim counts + as the starboard rail down; the mesh counts + as heeling to port.
//   - Sails: the sim keeps sheets (0 hard in .. 1 eased) and flips a sail's side the moment it
//     starts to cross, then ramps mainCross / jibCross 0 → 1. The mesh wants an angle off the
//     centreline and the side the sail is actually on, so a crossing sail swings through the
//     middle and flogs on the way.

import { MAIN, JIB, sheetToAngle } from '../sim/sails.js';
import { interpBoat } from '../sim/world.js';

const smooth = k => k * k * (3 - 2 * k);

// side: the side the sim has the sail on now; k: how far it has crossed (1 = settled).
function sailPose(sail, sheet, side, cross) {
  const k = smooth(cross ?? 1);
  const swing = 2 * k - 1;                       // -1 still on the old side .. +1 on the new one
  return {
    deg: sheetToAngle(sail, sheet) * Math.abs(swing),
    side: swing < 0 ? -side : side,
    crossing: 1 - Math.abs(swing),               // 1 mid-way across: no shape at all
  };
}

const tellOf = st => ({
  tell: st?.tell ?? 'ok',
  windTT: st?.windTT ?? 0,
  leeTT: st?.leeTT ?? 0,
});

// A sail flogs when it's flapping (luffed head to wind) or crossing; it bubbles at the luff
// when the windward telltale lifts.
const flog = (st, crossing) => Math.max(st?.tell === 'flap' ? 1 : 0, crossing);

export function boatView(b, alpha = 1) {
  const p = interpBoat(b, alpha);
  const main = sailPose(MAIN, p.main, b.mainSide, b.mainCross);
  const jib = sailPose(JIB, p.jib, b.jibSide, b.jibCross);
  return {
    id: b.id,
    x: p.x, y: p.y, hdg: p.hdg,
    heel: -p.heel,
    main: { deg: main.deg, side: main.side, flog: flog(b.ms, main.crossing), luff: b.ms?.windTT ?? 0 },
    jib: { deg: jib.deg, side: jib.side, flog: flog(b.js, jib.crossing), luff: b.js?.windTT ?? 0, ...tellOf(b.js) },
    kite: p.kite ?? 0,
    side: b.mainSide,          // where the sails are settling: crew and cameras go the other side
    bsp: b.bsp,
    rudder: p.rudder,
  };
}
