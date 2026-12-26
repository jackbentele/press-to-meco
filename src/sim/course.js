// The course: windward-leeward, as the 2000s Cup sailed it. A start line between the committee
// boat (starboard end) and a pin, a windward mark rounded to port, a leeward gate a little above
// the line, and the finish back across the start line, sailing downwind.
//
//   start → windward → gate → windward → ... → windward → finish
//
// Everything is laid out in a course frame (x across, + to the right looking upwind; y up the
// course, toward the wind) with the middle of the start line at the origin, then turned to the
// day's mean wind. World axes are the sim's: x east, y north, metres.

const RAD = Math.PI / 180;

// Sized for the Cup boat. A smaller class's course is scaled by its length scale (classes.js
// scale): the start line, the gate and the distances the race and the AI judge things by.
export const COURSE = {
  line: 260,        // start line length (m): about 1.5 boat lengths per boat for a fleet of seven
  gate: 200,        // the leeward gate sits this far above the start line
  gateWidth: 110,   // between the gate marks
  leg: 600,         // gate to windward mark (the plan's 0.6–1.2 km); each class has its own default
  laps: 2,
};

// opts: { twd: the mean wind direction (deg), leg (m), laps, scale (the class's length scale) }
export function createCourse(opts = {}) {
  const twd = opts.twd ?? 0;
  const scale = opts.scale ?? 1;
  const leg = Math.max(100, Math.min(1500, opts.leg ?? COURSE.leg));
  const laps = Math.max(1, Math.min(4, Math.round(opts.laps ?? COURSE.laps)));
  const a = twd * RAD, ca = Math.cos(a), sa = Math.sin(a);
  const toWorld = (x, y) => ({ x: x * ca + y * sa, y: -x * sa + y * ca });
  const toCourse = (x, y) => ({ x: x * ca - y * sa, y: x * sa + y * ca });
  const dirWorld = (x, y) => toWorld(x, y);   // a rotation, so directions turn the same way

  const C = { line: COURSE.line * scale, gate: COURSE.gate * scale, gateWidth: COURSE.gateWidth * scale };
  const half = C.line / 2, gw = C.gateWidth / 2, top = C.gate + leg;
  // round: +1 is left to port (the boat goes round it anticlockwise, seen from above), −1 to
  // starboard. out: the side of the mark away from the course, where the rounding is checked.
  const mark = (id, kind, x, y, extra = {}) => ({ id, kind, ...toWorld(x, y), cx: x, cy: y, ...extra });
  const marks = [
    mark('committee', 'committee', half, 0),
    mark('pin', 'pin', -half, 0),
    mark('windward', 'windward', 0, top, { round: 1, out: dirWorld(0, 1) }),
    // Sailing down through the gate, the port-hand mark is on the right looking upwind.
    mark('gate-port', 'gate', gw, C.gate, { round: 1, out: dirWorld(0, -1) }),
    mark('gate-stbd', 'gate', -gw, C.gate, { round: -1, out: dirWorld(0, -1) }),
  ];
  const byId = Object.fromEntries(marks.map(m => [m.id, m]));

  const legs = [{ kind: 'start', name: 'Start' }];
  for (let lap = 1; lap <= laps; lap++) {
    legs.push({ kind: 'windward', name: 'Windward mark', lap, marks: ['windward'] });
    legs.push(lap < laps
      ? { kind: 'gate', name: 'Leeward gate', lap, marks: ['gate-port', 'gate-stbd'] }
      : { kind: 'finish', name: 'Finish', lap });
  }

  return {
    twd, leg, laps, scale, marks, byId, legs,
    toWorld, toCourse,
    // The line both ends, pin first: the start and the finish.
    line: { a: byId.pin, b: byId.committee },
    gateLine: { a: byId['gate-stbd'], b: byId['gate-port'] },
    up: dirWorld(0, 1),   // unit vector up the course
  };
}

// Laylines for a leg, from the mark(s) a boat is sailing to. twd and twa: the wind direction now
// and the best VMG angle (upwind or down). Each is a ray from the mark outward along the track
// a boat would sail to fetch it: { x, y, dx, dy, tack: 'stbd'|'port' }.
export function laylines(course, leg, twd, twa) {
  const ray = (m, hdg, tack) => {
    const h = hdg * RAD;   // the boat sails along hdg to the mark, so the layline runs back from it
    return { x: m.x, y: m.y, dx: -Math.sin(h), dy: -Math.cos(h), tack };
  };
  const stbd = twd - twa, port = twd + twa;   // headings on each tack (TWA + on starboard)
  if (leg.kind === 'windward') {
    const m = course.byId.windward;
    return [ray(m, stbd, 'stbd'), ray(m, port, 'port')];
  }
  if (leg.kind === 'gate' || leg.kind === 'finish') {
    // Downwind: the outside pair only, the envelope a boat must stay inside to fetch the gate
    // or the line. On starboard gybe the boat runs down the right-hand side looking upwind.
    const [left, right] = leg.kind === 'gate'
      ? [course.byId['gate-stbd'], course.byId['gate-port']]
      : [course.byId.pin, course.byId.committee];
    return [ray(right, stbd, 'stbd'), ray(left, port, 'port')];
  }
  return [];
}
