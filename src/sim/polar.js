// The IACC seed polar: boat speed (kn) by true wind angle and true wind speed, with perfect
// trim and a fully crewed boat. Downwind rows assume the auto spinnaker is up.
//
// The 38/45/90/135/165 rows are the plan's numbers, unchanged. The 32/60/110/150/180 rows were
// filled so that (a) every row rises with wind speed, (b) every column is a smooth curve in TWA
// with the fastest point on a reach, and (c) with bilinear interpolation the best upwind VMG
// angle stays within 38–45° and the best downwind VMG angle within 148–168° at every wind
// speed from 6 to 20 kn (tests/polar.test.js checks all three).

export const NO_GO = 25;   // TWA (deg) at and inside which the boat makes no speed

export const TWS_COLS = [6, 8, 10, 12, 14, 16, 20];
export const TWA_ROWS = [32, 38, 45, 60, 90, 110, 135, 150, 165, 180];
export const POLAR = [
  /*  32 */ [4.2, 5.3, 6.2, 6.9, 7.3, 7.5, 7.7],
  /*  38 */ [5.6, 6.9, 7.9, 8.6, 9.0, 9.2, 9.3],
  /*  45 */ [6.6, 7.8, 8.7, 9.2, 9.5, 9.7, 9.9],
  /*  60 */ [7.3, 8.5, 9.35, 9.85, 10.15, 10.4, 10.75],
  /*  90 */ [7.9, 9.1, 9.9, 10.4, 10.7, 11.0, 11.4],
  /* 110 */ [8.0, 9.3, 10.1, 10.7, 11.1, 11.4, 12.0],
  /* 135 */ [7.2, 8.7, 9.8, 10.5, 11.0, 11.5, 12.4],
  /* 150 */ [6.4, 7.8, 8.9, 9.8, 10.5, 11.1, 12.2],
  /* 165 */ [5.2, 6.6, 7.8, 8.9, 9.8, 10.5, 11.7],
  /* 180 */ [4.6, 5.9, 7.0, 8.0, 8.8, 9.5, 10.6],
];

// Index and fraction of v in a sorted axis, clamped to its ends.
function locate(axis, v) {
  if (v <= axis[0]) return [0, 0];
  const last = axis.length - 1;
  if (v >= axis[last]) return [last - 1, 1];
  let i = 0;
  while (v > axis[i + 1]) i++;
  return [i, (v - axis[i]) / (axis[i + 1] - axis[i])];
}

// One TWA row interpolated across wind speed. Below 6 kn the speed scales down linearly to 0 at
// 0 kn; above 20 kn it holds the 20 kn value (the boat is depowered and sea-state limited).
function rowAt(r, tws, table = POLAR) {
  const row = table[r];
  if (tws < TWS_COLS[0]) return row[0] * Math.max(0, tws) / TWS_COLS[0];
  const [j, f] = locate(TWS_COLS, tws);
  return row[j] + (row[j + 1] - row[j]) * f;
}

// Bilinear polar lookup. twa is in degrees, either sign (port and starboard are the same).
// Between the no-go edge (25°) and the first row (32°) the speed ramps linearly from 0.
// cls: a boat class (src/sim/classes.js) whose polar to read; the Cup boat's by default.
export function polarSpeed(twa, tws, cls) {
  const table = cls?.polar ?? POLAR;
  const a = Math.min(180, Math.abs(twa));
  if (a <= NO_GO) return 0;
  if (a < TWA_ROWS[0]) return rowAt(0, tws, table) * (a - NO_GO) / (TWA_ROWS[0] - NO_GO);
  const [i, f] = locate(TWA_ROWS, a);
  const lo = rowAt(i, tws, table), hi = rowAt(i + 1, tws, table);
  return lo + (hi - lo) * f;
}

const RAD = Math.PI / 180;

// VMG (kn) toward (+) or away from (−) the wind at this angle: the speed's component along the
// wind axis.
export const vmgAt = (twa, tws, cls) => polarSpeed(twa, tws, cls) * Math.cos(Math.abs(twa) * RAD);

// Best VMG angle by a coarse sweep plus a fine one. Returns { twa, bsp, vmg } with vmg as a
// positive number. Upwind searches 26–90°, downwind 90–180°. The AI asks many times a step, so
// answers are kept per 0.05 kn of wind (and worked out at that wind, so they stay consistent),
// one table per polar.
const vmgCaches = new Map();
export function bestVmg(tws, upwind = true, cls) {
  const table = cls?.polar ?? POLAR;
  let cache = vmgCaches.get(table);
  if (!cache) vmgCaches.set(table, (cache = new Map()));
  const q = Math.round(tws * 20) / 20, key = upwind ? q : -q - 1;
  let r = cache.get(key);
  if (!r) { r = solveVmg(q, upwind, cls); cache.set(key, r); }
  return r;
}

function solveVmg(tws, upwind, cls) {
  const sgn = upwind ? 1 : -1;
  const [lo, hi] = upwind ? [NO_GO + 1, 90] : [90, 180];
  let best = lo, bestV = -Infinity;
  for (let a = lo; a <= hi; a += 0.5) {
    const v = sgn * vmgAt(a, tws, cls);
    if (v > bestV) { bestV = v; best = a; }
  }
  for (let a = Math.max(lo, best - 0.5); a <= Math.min(hi, best + 0.5); a += 0.01) {
    const v = sgn * vmgAt(a, tws, cls);
    if (v > bestV) { bestV = v; best = a; }
  }
  return { twa: best, bsp: polarSpeed(best, tws, cls), vmg: bestV };
}
