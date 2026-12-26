// The sea: the main surface, and gameplay too. Gusts in the sim's wind texture become darker,
// denser patches of wind-aligned brush dashes; lulls go lighter and sparse. Lighting is banded
// (three flat tones on the wave facets), glints are painted dashes, and the far water hazes
// to sea_haze, which the sky also uses below the horizon.
//
// One grid follows the camera. Its vertices are spaced finely near the middle and coarsely
// toward the 12 km edge (a cubic remap), and the waves fade out before the spacing gets coarse.

import * as THREE from 'three';

const GRID_RADIUS = 12000;

const vert = /* glsl */ `
uniform vec2 uGridCenter;
uniform float uGridRadius;
uniform float uTime;
uniform vec2 uWaveDir[4];
uniform float uWaveK[4];
uniform float uWaveA[4];
uniform float uWaveH[4];
uniform float uWaveW[4];
varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  vec2 g = vec2(position.x, -position.y);   // plane xy onto world xz, keeping the triangles facing up
  vec2 a = abs(g);
  vec2 p = uGridCenter + sign(g) * (0.0213 * a + 0.9787 * a * a * a) * uGridRadius;
  float fade = 1.0 - smoothstep(450.0, 2000.0, length(p - cameraPosition.xz));
  vec3 disp = vec3(0.0);
  vec2 dh = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    float f = uWaveK[i] * dot(uWaveDir[i], p) - uWaveW[i] * uTime;
    float c = cos(f);
    disp.xz += uWaveDir[i] * (uWaveH[i] * c);
    disp.y += uWaveA[i] * sin(f);
    dh += uWaveDir[i] * (uWaveA[i] * uWaveK[i] * c);
  }
  disp *= fade;
  dh *= fade;
  vWorld = vec3(p.x + disp.x, disp.y, p.y + disp.z);
  vNormal = normalize(vec3(-dh.x, 1.0, -dh.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const frag = /* glsl */ `
uniform sampler2D uWindTex;
uniform vec2 uWindOrigin;
uniform float uWindExtent;
uniform float uBaseTws;
uniform vec2 uBaseDir;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uDetail;
uniform float uDebug;
uniform vec3 uLatA;                 // the stroke lattices in use: cos, sin of their angle to the wind, seed
uniform vec3 uLatB;
uniform float uLatW;                // B's share (0..1); A has the rest
uniform float uTop;                 // 0..1: how far the camera looks straight down (the top-down lattice's share)
uniform vec3 cGust;
uniform vec3 cDark;
uniform vec3 cMid;
uniform vec3 cLight;
uniform vec3 cGlint;
uniform vec3 cFoam;
uniform vec3 cHaze;
uniform float uFogNear;
uniform float uFogFar;
uniform vec4 uSeg[MAX_SEGS];       // course lines painted on the water: a.xz, b.xz
uniform vec4 uSegStyle[MAX_SEGS];  // colour, and w: 0 solid, 1 dashed
uniform int uSegN;
varying vec3 vWorld;
varying vec3 vNormal;

${NOISE_GLSL}

// The course lines (laylines, the start and finish line) as painted strokes: dashes along the
// segment, a little wider far off so they stay a few pixels thick, solid once the dashes would
// shimmer, and fading out over the last part of their length.
vec3 courseLines(vec3 col, vec2 p, float fp) {
  for (int i = 0; i < MAX_SEGS; i++) {
    if (i >= uSegN) break;
    vec2 a = uSeg[i].xy, ab = uSeg[i].zw - a;
    float L = length(ab);
    vec2 d = ab / L;
    vec2 ap = p - a;
    float u = dot(ap, d), v = abs(d.x * ap.y - d.y * ap.x);
    if (u < 0.0 || u > L) continue;
    float halfW = max(0.55, fp * 1.4);
    float edge = (vnoise(vec2(u * 0.25, float(i) * 7.0)) - 0.5) * halfW * 0.5;   // a brush's ragged edge
    float ink = 1.0 - smoothstep(halfW * 0.6 + edge, halfW + fp + edge, v);
    float ph = fract(u / 13.0);
    float aa = fp / 13.0 + 0.01;
    float dash = smoothstep(0.0, aa, ph) * (1.0 - smoothstep(0.58 - aa, 0.58, ph));
    dash = mix(dash, 0.62, smoothstep(1.2, 3.5, fp));
    ink *= mix(1.0, dash, uSegStyle[i].w) * (1.0 - smoothstep(L * 0.55, L, u));
    col = mix(col, uSegStyle[i].rgb, ink * 0.85);
  }
  return col;
}

// Wind at a point: x = TWS (kn), yz = downwind unit vector. Fades to the base wind at the
// texture's edge, so nothing pops where the baked area ends.
vec3 windAt(vec2 p) {
  vec2 uv = (p - uWindOrigin) / uWindExtent;
  vec4 w = texture2D(uWindTex, uv);
  vec2 e = min(uv, 1.0 - uv);
  float edge = smoothstep(0.0, 0.12, min(e.x, e.y));
  float tws = mix(uBaseTws, w.r * 30.0, edge);
  vec2 dir = normalize(mix(uBaseDir, w.gb * 2.0 - 1.0, edge));
  return vec3(tws, dir);
}

// One layer of brush dashes. q = (along, across) metres in a lattice aligned to the BASE wind, so
// the pattern never swims as the wind texture updates; each dash is then turned by s (the sine of
// the local shift) about its own cell. Returns (dark coverage, light coverage). fp = metres per
// pixel: once a layer's dashes shrink below a pixel it fades to its average coverage. nearK > 0
// also hides a coarse layer close to the camera, where its dashes would be huge; the finer layers
// carry the texture there.
vec2 dashLayer(vec2 q, float s, vec2 cell, float dDark, float dLight, float seed, float fp, float nearK, float brick) {
  float row = floor(q.y / cell.y);
  float ax = q.x + hash12(vec2(row, seed)) * cell.x;
  vec2 id = vec2(floor(ax / cell.x), row);
  vec2 lc = (vec2(fract(ax / cell.x), fract(q.y / cell.y)) - 0.5) * cell;
  lc = vec2(lc.x + lc.y * s, lc.y - lc.x * s);
  vec2 r = hash22(id + seed * 17.0);
  float len = mix(0.3, 0.48, r.x) * cell.x;
  float wid = mix(0.24, 0.42, r.y) * cell.y;
  float yo = (r.y - 0.5) * 0.35 * cell.y;
  float tx = clamp(abs(lc.x) / len, 0.0, 1.0);
  // blunt ends, as a loaded brush leaves them, and a torn edge: the width wobbles along the
  // stroke, so dabs overlap into ragged clusters instead of rows of pills. brick = 1 squares
  // the ends off and calms the edge, for the top-down dabs (a2_topdown's packed bricks).
  float k = lc.x / cell.x;
  float t4 = tx * tx * tx * tx;
  float wob = mix(1.0, 0.45, brick) * (0.28 * sin(k * 19.0 + r.x * 40.0) + 0.14 * sin(k * 43.0 + r.y * 30.0));
  float w = wid * (1.0 - mix(t4, t4 * t4 * t4, brick)) * (1.0 + wob);
  float aa = fp * 0.7;
  float ink = (1.0 - smoothstep(w - aa, w + aa, abs(lc.y - yo))) * step(abs(lc.x), len);
  float pick = hash12(id * 1.37 + seed);
  float dark = ink * step(pick, dDark);
  float light = ink * step(1.0 - dLight, pick) * step(dDark, pick);
  float vis = 1.0 - smoothstep(cell.y * 0.18, cell.y * 0.6, fp);
  float near = nearK > 0.0 ? smoothstep(cell.y * nearK, cell.y * nearK * 2.5, fp) : 1.0;
  return mix(vec2(dDark, dLight) * 0.22, vec2(dark, light), vis) * near;
}

void main() {
  vec2 p = vWorld.xz;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormal);
  float dist = length(cameraPosition.xz - p);
  float fp = max(length(dFdx(p)), length(dFdy(p)));

  vec3 w = windAt(p);
  float tws = w.x;
  vec2 ldir = w.yz;
  // Gust (+) or lull (-), with the contrast pushed so even mild pressure differences read as
  // patches. Still monotonic: darker always means more wind.
  float g = clamp(2.0 * (tws - uBaseTws) / max(uBaseTws, 4.0), -0.8, 0.9);
  float lvl = smoothstep(3.0, 20.0, tws);                            // light air .. fresh breeze

  // Banded light on the wave facets: three flat tones, broken a little by brush noise. Kept weak,
  // so the brushwork (not the swell) carries the surface, as in the style frames.
  float facet = dot(N, uSunDir) - uSunDir.y;
  float tone = facet * 7.0 + (vnoise(p * 0.35) - 0.5) * 0.5;
  // The day's breeze sets the base: light air is paler, glassier water (a2_light).
  vec3 col = mix(mix(cLight, cGlint, 0.25), cMid, smoothstep(4.0, 11.0, uBaseTws));
  col = mix(col, cDark, step(tone, -0.55) * 0.7);
  col = mix(col, cLight, step(0.6, tone) * 0.55);

  vec2 perp = vec2(-uBaseDir.y, uBaseDir.x);
  vec2 q = vec2(dot(p, uBaseDir), dot(p, perp));       // metres along / across the base wind

  // Gusts as the poster paints them: flat patches in four bands (lull, open water, gust, strong
  // gust) instead of a soft gradient. The band edges wobble with brush noise stretched along the
  // wind, so they read as painted streaks. Thresholds sit on the sim's own gust value, so a
  // darker band always means more wind.
  float edgeN = (vnoise(vec2(q.x * 0.012, q.y * 0.05)) - 0.5) * 0.18 + (vnoise(vec2(q.x * 0.05, q.y * 0.2)) - 0.5) * 0.07;
  float ge = g + edgeN;
  float aaG = fwidth(ge) * 1.2 + 0.012;
  float gust1 = smoothstep(0.12 - aaG, 0.12 + aaG, ge);
  float gust2 = smoothstep(0.45 - aaG, 0.45 + aaG, ge);
  float lull1 = 1.0 - smoothstep(-0.18 - aaG, -0.18 + aaG, ge);

  // Brush dashes along the wind: denser and darker in gusts, sparse and faint in light air.
  q.x -= uTime * (0.4 + 0.08 * tws);
  float s = uBaseDir.x * ldir.y - uBaseDir.y * ldir.x;
  float dDark = clamp(0.14 + 0.22 * lvl + gust1 * 0.24 + gust2 * 0.18 + g * 0.2 - lull1 * 0.14, 0.0, 0.92);
  float dLight = clamp(0.18 + 0.25 * (1.0 - lvl) - gust1 * 0.06 + lull1 * 0.16, 0.04, 0.6);
  float contrast = min(1.0, mix(0.4, 1.0, lvl) * mix(1.0, 1.25, uTop));
  // Short strokes (about 5:1), so they read as brushwork from above as well as from the chase
  // camera, where the low angle squashes them into horizontal dabs.
  // On Low the fine layer is skipped and the middle one carries the texture near the camera.
  // The 16 m layer stays out until a pixel covers about 0.2 m, so the near water (and the whole
  // top-down view) is painted in the small dabs of the frames rather than long leaves.
  // The coarse layer only carries the far water; from the top-down camera its 15 m strokes
  // would read as leaves, so it stays out until a pixel covers a few decimetres.
  //
  // The frames paint flat, horizontal strokes from every low angle, and strokes along the wind
  // from above. Strokes kept along the wind would foreshorten into round spots whenever the
  // camera looks up or down it, so the strokes come from one of four lattices, laid at 0, 45, 90
  // and 135 degrees to the wind; the two nearest the screen's horizontal are blended (uLatA,
  // uLatB, from the camera's heading in update()). Each lattice is fixed to the base wind, so
  // none of them swims; as the camera turns, single dabs come and go, like a sea repainted.
  vec2 ink = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec3 lat = k == 0 ? uLatA : uLatB;
    float wk = (k == 0 ? 1.0 - uLatW : uLatW) * (1.0 - uTop);
    if (wk < 0.001) continue;
    vec2 ql = vec2(lat.x * q.x + lat.y * q.y, -lat.y * q.x + lat.x * q.y);
    float dk = dDark * wk, lk = dLight * wk, sd = lat.z;
    vec2 a = dashLayer(ql, s, vec2(16.0, 3.2), dk, lk, 1.0 + sd, fp, uDetail > 0.5 ? 0.0625 : 0.0, 0.0);
    if (uDetail > 0.5) {
      a = max(a, dashLayer(ql, s, vec2(6.0, 1.2), dk, lk, 2.0 + sd, fp, 0.012, 0.0));
      a = max(a, dashLayer(ql, s, vec2(2.4, 0.48), dk, lk, 5.0 + sd, fp, 0.008, 0.0));   // close to the camera
      // Right under the onboard camera those would be dabs a metre long, so smaller ones take
      // over there; the chase camera never gets close enough to see them.
      if (fp < 0.016) a = max(a, dashLayer(ql, s, vec2(0.9, 0.18), dk, lk, 6.0 + sd, fp, 0.0, 0.0) * (1.0 - smoothstep(0.008, 0.016, fp)));
    }
    a = max(a, dashLayer(ql, s, vec2(40.0, 9.0), dk * 0.8, lk * 0.6, 3.0 + sd, fp, 0.022, 0.0));
    ink += a;
  }
  // Seen from above, the frames paint fat dabs, about 5:2, packed into ragged clusters and
  // denser and darker in the gusts: a lattice of their own along the wind, dissolved in as the
  // camera tips down (uTop). The biggest dabs make way for smaller ones when zoomed right in,
  // and the coarsest carry the water when zoomed far out.
  if (uTop > 0.001) {
    float dT = clamp(dDark * 0.9 + gust1 * 0.3 + gust2 * 0.12, 0.0, 0.95) * uTop;
    float lT = clamp(dLight * 1.25 - gust1 * 0.12, 0.0, 0.7) * uTop;
    vec2 a = dashLayer(q, s, vec2(9.0, 3.6), dT, lT, 51.0, fp, 0.02, 1.0);
    a = max(a, dashLayer(q, s, vec2(4.2, 1.7), dT, lT, 52.0, fp, 0.0, 1.0));
    a = max(a, dashLayer(q, s, vec2(1.9, 0.76), dT * 0.9, lT * 0.9, 54.0, fp, 0.0, 1.0));
    a = max(a, dashLayer(q, s, vec2(16.0, 6.0), dT * 0.8, lT * 0.6, 53.0, fp, 0.045, 1.0));
    ink += a;
  }
  ink = min(ink, vec2(1.0));

  // The patches themselves, painted with the same brush: at a patch's edge the dark dabs carry
  // its colour out into the open water and the light dabs cut back into it, so it frays into
  // strokes (style_a_chase) instead of ending on a contour. The bands above only set how many
  // dabs there are; these, shifted by the dabs, are what is painted.
  float gt = ge + (ink.x - ink.y) * 0.2;
  gust1 = smoothstep(0.12 - aaG, 0.12 + aaG, gt);
  gust2 = smoothstep(0.45 - aaG, 0.45 + aaG, gt);
  lull1 = 1.0 - smoothstep(-0.18 - aaG, -0.18 + aaG, gt);
  // Bold, as the frames paint them: a gust is a solid sea_gust patch, a strong gust a band
  // darker still, and a lull a clear pale one.
  // From above (a2_topdown) the gusts are painted partly by denser, darker dabs, so the flat
  // fills ease back a little there and the top-down strokes carry the rest.
  col = mix(col, cGust, gust1 * mix(0.92, 0.72, uTop));
  col = mix(col, cGust * 0.7, gust2 * mix(0.78, 0.62, uTop));
  col = mix(col, mix(cLight, cGlint, 0.3), lull1 * mix(0.62, 0.38, uTop));

  // In open water the dark dabs are only a tone down, so the sea's texture never passes for
  // a gust; inside a patch they are darker than its fill.
  col = mix(col, mix(cDark * 0.97, cGust * 0.8, gust1), ink.x * contrast * mix(0.75, 1.0, gust1));
  // Inside a gust the light dabs turn mid-blue, so they texture the patch without breaking it up.
  vec3 lightInk = mix(mix(cLight, cGlint, 0.2) * 1.12, cMid, gust1 * 0.7);
  col = mix(col, lightInk, ink.y * contrast * 0.85);

  // Painted glints toward the sun: the light dashes there turn to glint and foam.
  float sunR = dot(reflect(-V, N), uSunDir);
  float glint = smoothstep(0.9, 0.985, sunR);
  col = mix(col, mix(cGlint, cFoam, step(0.97, sunR)), ink.y * glint);

  // Whitecaps: cream dashes, only in a fresh breeze, more in the gusts.
  float caps = smoothstep(13.0, 21.0, tws) * clamp(0.5 + g * 1.5, 0.0, 1.0);
  if (caps > 0.0) col = mix(col, cFoam, dashLayer(q, s, vec2(3.2, 0.55), 0.0, caps * 0.12, 4.0, fp, 0.0, 0.0).y * 0.9);

  // Dry-brush grain inside the colour fields.
  col *= 0.975 + 0.05 * vnoise(p * 1.7 + 13.0);
  if (uSegN > 0) col = courseLines(col, p, fp);

  // Haze toward the horizon.
  float fog = pow(smoothstep(uFogNear, uFogFar, dist), 0.8);
  col = mix(col, cHaze, fog);
  // ?debug=1: gusts tinted yellow and lulls red, straight from the wind texture.
  if (uDebug > 0.5) col = mix(col, g > 0.0 ? vec3(1.0, 0.85, 0.1) : vec3(0.9, 0.2, 0.1), min(abs(g), 1.0) * 0.7);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const MAX_SEGS = 8;

export function createWater({ P, windTex, waves, sunDir, quality, fog, debug = false }) {
  const geo = new THREE.PlaneGeometry(2, 2, quality.grid, quality.grid);
  const uniforms = {
    ...windTex.uniforms,
    uGridCenter: { value: new THREE.Vector2() },
    uGridRadius: { value: GRID_RADIUS },
    uTime: { value: 0 },
    uDetail: { value: quality.detail },
    uDebug: { value: debug ? 1 : 0 },
    uLatA: { value: new THREE.Vector3(1, 0, 0) },
    uLatB: { value: new THREE.Vector3(1, 0, 0) },
    uLatW: { value: 0 },
    uTop: { value: 0 },
    uSunDir: { value: sunDir },
    uWaveDir: { value: waves.map(v => new THREE.Vector2(v.dir[0], v.dir[1])) },
    uWaveK: { value: waves.map(v => v.k) },
    uWaveA: { value: waves.map(v => v.amp) },
    uWaveH: { value: waves.map(v => v.h) },
    uWaveW: { value: waves.map(v => v.w) },
    cGust: { value: P.sea_gust },
    cDark: { value: P.sea_dark },
    cMid: { value: P.sea_mid },
    cLight: { value: P.sea_light },
    cGlint: { value: P.sea_glint },
    cFoam: { value: P.foam },
    cHaze: { value: P.sea_haze },
    uFogNear: { value: fog.near },
    uFogFar: { value: fog.far },
    uSeg: { value: Array.from({ length: MAX_SEGS }, () => new THREE.Vector4()) },
    uSegStyle: { value: Array.from({ length: MAX_SEGS }, () => new THREE.Vector4()) },
    uSegN: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines: { MAX_SEGS } });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const snap = 4; // metres: the grid moves in whole steps, so near vertices never swim
  const fwd = new THREE.Vector3();
  const smooth01 = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  return {
    mesh,
    update(camera, t) {
      // Which stroke lattices to use: the ground direction that looks horizontal on screen,
      // as an angle to the base wind, folded to -90..90 degrees (a stroke has no head), and
      // eased back to along the wind as the camera looks down (the top-down frame).
      camera.getWorldDirection(fwd);
      const horiz = Math.hypot(fwd.x, fwd.z);
      const b = uniforms.uBaseDir.value;
      let ang = 0;
      if (horiz > 1e-3) {
        const px = -fwd.z / horiz, pz = fwd.x / horiz;
        ang = Math.atan2(b.x * pz - b.y * px, b.x * px + b.y * pz);
        if (ang > Math.PI / 2) ang -= Math.PI;
        if (ang < -Math.PI / 2) ang += Math.PI;
      }
      const f = ang * smooth01(0.3, 0.7, horiz) / (Math.PI / 4);
      const k0 = Math.floor(f);
      const lat = (v, k) => { const m = ((k % 4) + 4) % 4, a = m * Math.PI / 4; v.set(Math.cos(a), Math.sin(a), m * 10); };
      lat(uniforms.uLatA.value, k0);
      lat(uniforms.uLatB.value, k0 + 1);
      uniforms.uLatW.value = smooth01(0.2, 0.8, f - k0);
      uniforms.uTop.value = 1 - smooth01(0.3, 0.7, horiz);
      uniforms.uGridCenter.value.set(
        Math.round(camera.position.x / snap) * snap,
        Math.round(camera.position.z / snap) * snap,
      );
      uniforms.uTime.value = t;
    },
    // Lines to paint, in sim coordinates (x east, y north): [{ ax, ay, bx, by, color, dashed }].
    setLines(lines) {
      const n = Math.min(MAX_SEGS, lines.length);
      for (let i = 0; i < n; i++) {
        const l = lines[i];
        uniforms.uSeg.value[i].set(l.ax, -l.ay, l.bx, -l.by);
        uniforms.uSegStyle.value[i].set(l.color.r, l.color.g, l.color.b, l.dashed ? 1 : 0);
      }
      uniforms.uSegN.value = n;
    },
  };
}
