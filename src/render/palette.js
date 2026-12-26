// The shared palette (style/palette.json, "roles") as three.js colours, by role name.
// Colour management is off for this game (main.js), so a palette hex is the colour on screen
// before the final grade.

import * as THREE from 'three';

export async function loadPalette(url = './style/palette.json') {
  const data = await (await fetch(url)).json();
  const P = {};
  for (const [k, v] of Object.entries(data.roles)) {
    if (!k.startsWith('_')) P[k] = new THREE.Color(v);
  }
  return P;
}

export const mixColor = (a, b, t) => a.clone().lerp(b, t);
