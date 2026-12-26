// The one post pass: the scene renders into an offscreen target (multisampled on Medium and
// High), which is drawn to the screen with a light warm grade, static paper grain and a soft
// vignette. The target's resolution is what dynamic resolution scales.
//
// On Medium and High the pass also gives the frame a painted finish, as gouache on paper has
// and clean polygons don't: every edge wobbles by a pixel or two, as a hand-held brush leaves
// it, and the colour fields carry faint horizontal brush streaks and an uneven wash. All three
// come from one small tiling texture (paintTexture) fixed to the screen, like the paper grain,
// so the finish costs one extra texture read a pixel.

import * as THREE from 'three';

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const frag = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tPaint;   // rg: edge wobble, b: brush streaks, a: wash (each centred on 0.5)
uniform vec4 uPaint;        // wobble (CSS px), brush and wash strength, CSS px per tile
uniform vec3 uRes;          // drawing-buffer width and height (px), and its pixels per CSS px
uniform float uGrain;
uniform float uVignette;
uniform vec3 cPaper;
varying vec2 vUv;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec4 pt = texture2D(tPaint, gl_FragCoord.xy / (uRes.z * uPaint.w));
  vec3 col = texture2D(tScene, vUv + (pt.rg - 0.5) * (2.0 * uPaint.x * uRes.z) / uRes.xy).rgb;
  col *= 1.0 + (pt.b - 0.5) * uPaint.y + (pt.a - 0.5) * uPaint.z;
  col = mix(col, col * vec3(1.03, 1.0, 0.95) + cPaper * 0.025, 0.6);     // a warm print
  col += (hash(floor(gl_FragCoord.xy)) - 0.5) * uGrain;                     // paper grain, fixed to the screen
  float d = distance(vUv, vec2(0.5));
  col *= 1.0 - uVignette * smoothstep(0.38, 0.85, d);
  gl_FragColor = vec4(col, 1.0);
}
`;

// The paint texture: value noise that tiles, in cells counted across the tile.
function paintTexture(size = 512) {
  const hash = (x, y, s) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const noise = (u, v, nx, ny, s) => {
    const x = u * nx, y = v * ny, ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => hash((ix + i) % nx, (iy + j) % ny, s);
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
  };
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size, o = (j * size + i) * 4;
      // wobble: a slow wander (about 43 px) and a tremble on top of it (about 9 px)
      data[o] = 255 * (0.72 * noise(u, v, 12, 12, 1) + 0.28 * noise(u, v, 56, 56, 2));
      data[o + 1] = 255 * (0.72 * noise(u, v, 12, 12, 3) + 0.28 * noise(u, v, 56, 56, 4));
      // brush streaks: long and flat (85 by 11 px), with finer ones in them (28 by 5 px). Any
      // finer and a plain sky reads as scan lines.
      data[o + 2] = 255 * (0.65 * noise(u, v, 6, 48, 5) + 0.35 * noise(u, v, 18, 100, 6));
      // wash: slow blotches (256 and 100 px)
      data[o + 3] = 255 * (0.5 * noise(u, v, 2, 2, 7) + 0.5 * noise(u, v, 5, 5, 8));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createPost(renderer, { P, quality }) {
  const rt = new THREE.WebGLRenderTarget(4, 4, {
    samples: quality.msaa, type: THREE.UnsignedByteType, depthBuffer: true,
    stencilBuffer: true,   // the sail shadows use it so overlaps stay one flat tone (shadows.js)
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const paint = quality.paint > 0;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: rt.texture }, uGrain: { value: quality.grain }, uVignette: { value: 0.16 },
      tPaint: { value: paint ? paintTexture() : null },
      uPaint: { value: new THREE.Vector4(paint ? 1.5 : 0, paint ? 0.04 : 0, paint ? 0.05 : 0, 512) },
      uRes: { value: new THREE.Vector3(1, 1, 1) },
      cPaper: { value: P.sky_horizon },
    },
  });
  const quad = new THREE.Mesh(geo, mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let w = 1, h = 1, scale = 1;
  const apply = () => rt.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  return {
    // w, h: drawing-buffer pixels (CSS size x pixel ratio).
    setSize(nw, nh) { w = nw; h = nh; mat.uniforms.uRes.value.set(nw, nh, renderer.getPixelRatio()); apply(); },
    setScale(s) { if (Math.abs(s - scale) > 0.01) { scale = s; apply(); } },
    get scale() { return scale; },
    get size() { return [rt.width, rt.height]; },
    render(sceneToDraw, camera) {
      renderer.setRenderTarget(rt);
      renderer.render(sceneToDraw, camera);
      renderer.setRenderTarget(null);
      renderer.render(scene, cam);
    },
  };
}
