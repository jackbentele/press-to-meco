// The UI's inks come from the palette. style/ui.css declares them as CSS variables (so the
// start screen is printed right before any script runs); this sets the same variables again from
// style/palette.json's roles, so the palette file stays the one place a colour is chosen.

const INKS = {
  navy: 'navy', cream: 'sail_cream', paper: 'paper', wall: 'paper_shade', sand: 'sky_high',
  vermilion: 'vermilion', mustard: 'mustard', orange: 'buoy_orange', green: 'telltale_green',
};

// P: the palette (THREE.Color by role).
export function applyPalette(P) {
  const root = document.documentElement.style;
  for (const [ink, role] of Object.entries(INKS)) {
    if (P[role]) root.setProperty(`--${ink}`, '#' + P[role].getHexString());
  }
}
