// Sail trim. The sheet sets the sail's angle off the centreline; the angle of attack is the
// apparent wind angle minus that. Each sail's lift follows a lopsided bell: it falls off sharply
// on the luff side (eased too far: the windward telltale lifts, then the sail flaps) and gently
// on the stall side (over-trimmed: the leeward telltale stalls). Pure maths, no state.
//
// The jib entry is the headsail. Past a broad reach it stands in for the auto spinnaker (the
// boat's `kite` flag says which one is up); the trim maths is the same.

const RAD = Math.PI / 180;

export const MAIN = {
  name: 'main',
  min: 0, max: 85,   // sail angle (deg off the centreline) at sheet 0 (hard in) and 1 (fully eased)
  best: 16,          // angle of attack for peak lift
  luffW: 7,          // luff-side width of the bell (deg): narrow, so easing too far costs fast
  stallW: 25,        // stall-side width (deg): wide, so over-trimming costs slowly
  weight: 0.55,      // share of the boat's drive
};
export const JIB = {
  name: 'jib',
  min: 7, max: 95,
  best: 14,
  luffW: 6,
  stallW: 22,
  weight: 0.45,
};
export const SAILS = [MAIN, JIB];

export const TRIM = {
  dragLift: 0.65,    // a fully stalled sail pushes like a flat plate: dragLift × sin(AoA) × sin(angle)
  heelStallKeep: 0.65,   // how much heeling force survives deep stall (over-trimming heels the boat)
  autoCap: 0.96,     // auto-trim never gets better than this share of the polar
  flapAoA: 4,        // below this angle of attack the sail is flapping
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sheetToAngle = (sail, s) => sail.min + clamp(s, 0, 1) * (sail.max - sail.min);
export const angleToSheet = (sail, a) => clamp((a - sail.min) / (sail.max - sail.min), 0, 1);

// The sail angle that puts this sail at its best angle of attack, within its sheeting range.
// wa is the apparent wind angle measured from the bow on the sail's windward side (see boat.js).
export const idealAngle = (sail, wa) => clamp(wa - sail.best, sail.min, sail.max);

// Drive coefficient at an angle of attack, 1 at the peak. Deep in the stall a sail is a flat
// plate: its push is normal to the sail, so only the share pointing forward drives the boat,
// sin(sail angle). Sheeted to the centreline on a reach it just heels the boat; squared away on
// a run it drives fully. angle defaults to 90° (all of it forward).
export function lift(sail, aoa, angle = 90) {
  const d = aoa - sail.best;
  if (d <= 0) return Math.exp(-((d / sail.luffW) ** 2));
  const plate = aoa < 180 ? TRIM.dragLift * Math.sin(aoa * RAD) * Math.sin(clamp(angle, 0, 90) * RAD) : 0;
  return Math.max(Math.exp(-((d / sail.stallW) ** 2)), plate);
}

// Heeling coefficient. Same as drive on the luff side; on the stall side most of the side force
// stays, so sheeting in hard in a puff lays the boat over instead of depowering it.
export function heelLift(sail, aoa) {
  const d = aoa - sail.best;
  if (d <= 0) return Math.exp(-((d / sail.luffW) ** 2));
  return 1 - (1 - TRIM.heelStallKeep) * clamp(d / 75, 0, 1);
}

// Everything about one sail at one moment. wa: apparent wind angle on the sail's windward side
// (deg, about −90…270; negative means backwinded, over 180 means by the lee).
export function sailState(sail, sheet, wa) {
  const angle = sheetToAngle(sail, sheet);
  const aoa = wa - angle;
  const ideal = idealAngle(sail, wa);
  // Drive relative to the best this sail can do at this wind angle. On a run the sail can't be
  // eased far enough to stop stalling, so fully eased counts as 100%. The 0.3 floor keeps a
  // flapping sail head-to-wind from reading as perfect.
  const raw = lift(sail, aoa, angle);
  const drive = clamp(raw / Math.max(0.3, lift(sail, wa - ideal, ideal)), 0, 1);
  // Telltales: the windward one lifts within a few degrees of easing past best (the luff side
  // costs fast), the leeward one stalls a little later (over-trim costs slowly). 0..1 each.
  const windTT = clamp((sail.best - 1 - aoa) / 4, 0, 1);
  const leeTT = clamp((aoa - sail.best - 3) / 6, 0, 1);
  const tell = aoa < TRIM.flapAoA ? 'flap' : windTT > 0.5 ? 'luff' : leeTT > 0.5 ? 'stall' : 'ok';
  return {
    angle, aoa, ideal, drive, raw,
    heel: heelLift(sail, aoa),
    windTT, leeTT, tell,
    atLimit: ideal >= sail.max - 1e-9,   // fully eased and still stalled: nothing more to give
    sheetIdeal: angleToSheet(sail, ideal),
  };
}
