// 2D top-down debug view (debug2d.html): the sim with no 3D art, for tuning how it sails.
// Serve the project folder over HTTP (python3 -m http.server 8765) and open /debug2d.html.
//
// Query flags: ?seed=  ?tws= (knots)  ?twd= (deg the wind comes from)  ?debug=1 (force vectors)
//   ?steady=1 (no shifts or puffs)  ?shifts= ?puffs= (scale them, 0..2)  ?auto=0|1|2  ?zoom= (px/m)
//   ?view=2d is accepted so the main page can link here with the same flags.
// Debug keys on top of the game controls: = − zoom, V vectors, L laylines, G wind field,
//   R reset the boat, P or Esc pause.

import { createWorld, createLoop, interpBoat, DT } from '../sim/world.js';
import { bestSheets, apparent, BOAT } from '../sim/boat.js';
import { MAIN, JIB } from '../sim/sails.js';
import { AUTO_NAMES } from '../sim/helm.js';
import { createKeyboard } from '../input/keyboard.js';
import { createControls, HELP } from '../input/controls.js';
import * as D from './draw.js';

const QS = new URLSearchParams(location.search);
const num = (k, d) => (QS.has(k) && QS.get(k) !== '' && Number.isFinite(+QS.get(k)) ? +QS.get(k) : d);
const SEED = QS.get('seed') || '1';
const TWS = num('tws', 12), TWD = num('twd', 0);
const opt = {
  vectors: QS.get('debug') === '1',
  laylines: true,
  field: true,
  zoom: num('zoom', 2.2),
};

const RAD = Math.PI / 180;
const up = [Math.sin(TWD * RAD), Math.cos(TWD * RAD)], across = [up[1], -up[0]];
const at = (u, c) => [u * up[0] + c * across[0], u * up[1] + c * across[1]];
// Free buoys: a windward mark 1 km up the course, a leeward gate, and a wing mark for reaching.
const MARKS = [
  { name: 'windward', windward: true, xy: at(1000, 0) },
  { name: 'gate L', xy: at(0, -45) }, { name: 'gate R', xy: at(0, 45) },
  { name: 'wing', xy: at(500, 600) },
].map(m => ({ ...m, x: m.xy[0], y: m.xy[1] }));

let world, loop, stats, hist, wake, histClock, wakeClock;
const field = D.createField(80), streaks = D.createStreaks(260);

function reset() {
  world = createWorld({
    seed: SEED, tws: TWS, twd: TWD,
    wind: { steady: QS.get('steady') === '1', shifts: num('shifts', 1), puffs: num('puffs', 1) },
    boats: [{ x: at(150, -250)[0], y: at(150, -250)[1], hdg: TWD - 45, bsp: 7, auto: num('auto', 0) }],
  });
  // Start with the sails set right for the opening angle, so the first thing you feel is speed.
  const b = world.boats[0], w = world.wind.sample(b.x, b.y, 0);
  const aw = apparent(w.twd - b.hdg, w.tws, b.bsp), s = bestSheets(aw.awa, aw.aws);
  b.main = s.main; b.jib = s.jib;
  loop = createLoop(world, { beforeStep });
  stats = { last: null, cur: null, prevMode: 'manual' };
  hist = []; wake = []; histClock = 0; wakeClock = 0;
  field.bakedAt = -1;
}

const kb = createKeyboard();
const controls = createControls(kb);

// Runs before every 60 Hz step: read the keyboard, and keep the manoeuvre stats.
function beforeStep(w) {
  const b = w.boats[0], h = w.helms[0];
  if (h.mode === 'tack' && stats.prevMode !== 'tack') {
    stats.cur = { kind: h.kind, entry: b.bsp, min: b.bsp, t0: w.t, tMin: w.t, back90: null };
  }
  const c = stats.cur;
  if (c) {
    if (b.bsp < c.min) { c.min = b.bsp; c.tMin = w.t; }
    if (c.back90 === null && w.t > c.tMin && b.bsp >= 0.9 * c.entry && c.min < 0.9 * c.entry) c.back90 = w.t - c.t0;
    if (w.t - c.t0 > 30 || c.back90 !== null || (c.min >= 0.9 * c.entry && h.mode !== 'tack')) { stats.last = c; stats.cur = null; }
  }
  stats.prevMode = h.mode;
  histClock += DT; wakeClock += DT;
  if (histClock >= 0.25) {
    histClock = 0;
    hist.push({ bsp: b.bsp, target: b.target ?? 0, polar: b.polar ?? 0, heel: b.heel });
    if (hist.length > 240) hist.shift();
  }
  if (wakeClock >= 0.5) {
    wakeClock = 0;
    wake.push([b.x, b.y]);
    if (wake.length > 120) wake.shift();
  }
  return [controls.read()];
}

// ---- debug keys ----
let paused = false;
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  switch (e.code) {
    case 'Equal': opt.zoom = Math.min(8, opt.zoom * 1.25); field.bakedAt = -1; break;
    case 'Minus': opt.zoom = Math.max(0.25, opt.zoom / 1.25); field.bakedAt = -1; break;
    case 'KeyV': opt.vectors = !opt.vectors; break;
    case 'KeyL': opt.laylines = !opt.laylines; break;
    case 'KeyG': opt.field = !opt.field; break;
    case 'KeyR': reset(); break;
    case 'KeyP': case 'Escape': paused = !paused; break;
  }
});
// Trackpad: pinch or scroll zooms; never navigates back.
addEventListener('wheel', e => {
  e.preventDefault();
  opt.zoom = Math.max(0.25, Math.min(8, opt.zoom * Math.exp(-e.deltaY * 0.002)));
  field.bakedAt = -1;
}, { passive: false });

// ---- view ----
const canvas = document.getElementById('view'), ctx = canvas.getContext('2d');
const cam = { cx: 0, cy: 0, scale: opt.zoom, w: 1, h: 1 };
function fit() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cam.w = innerWidth; cam.h = innerHeight;
  canvas.width = Math.round(cam.w * dpr); canvas.height = Math.round(cam.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  field.bakedAt = -1;
}
addEventListener('resize', fit);

const $ = id => document.getElementById(id);
const polarCtx = $('polar').getContext('2d'), stripCtx = $('strip').getContext('2d');
const trimCv = document.createElement('canvas');
trimCv.width = 250; trimCv.height = 132;
const trimCtx = trimCv.getContext('2d');
const trimHead = document.createElement('div');
$('trim').append(trimHead, trimCv);

$('help').innerHTML = HELP.map(([k, v]) => `<kbd>${k}</kbd> ${v}`).join('<br>') +
  '<div class="sep"></div><kbd>= −</kbd> zoom · <kbd>V</kbd> vectors · <kbd>L</kbd> laylines<br>' +
  '<kbd>G</kbd> wind field · <kbd>R</kbd> reset · <kbd>P</kbd> pause';

const f1 = (v, d = 1) => (v === undefined || Number.isNaN(v) ? '—' : v.toFixed(d));
const deg = v => (v === undefined ? '—' : `${Math.round(((v % 360) + 360) % 360).toString().padStart(3, '0')}°`);
const side = v => (v === undefined ? '—' : `${Math.abs(v).toFixed(0)}° ${v >= 0 ? 'S' : 'P'}`);   // starboard / port
const cls = (v, warn, bad) => (v >= bad ? 'bad' : v >= warn ? 'warn' : '');

function hud() {
  const b = world.boats[0], h = world.helms[0];
  const heel = Math.abs(b.heel);
  const pct = b.pct * 100;
  const pctC = pct >= 98 ? 'good' : pct >= 90 ? '' : pct >= 75 ? 'warn' : 'bad';
  const helm = h.mode === 'hold' ? `HOLD ${side(h.holdTwa)}` : h.mode === 'tack' ? h.kind.toUpperCase() : 'MANUAL';
  const last = stats.cur || stats.last;
  const tackLine = last
    ? `${last.kind} ${stats.cur ? '…' : ''} min ${(last.min / last.entry * 100).toFixed(0)}% · 90% ${last.back90 !== null ? last.back90.toFixed(1) + ' s' : '—'}`
    : 'Space to tack or gybe';
  $('inst').innerHTML = `
    <h2>Instruments</h2>
    <table>
      <tr><td class="k">BSP</td><td class="v big">${f1(b.bsp, 2)}</td><td class="k">TARGET</td><td class="v big ${pctC}">${f1(pct, 0)}%</td></tr>
      <tr><td class="k">polar</td><td class="v">${f1(b.polar, 2)}</td><td class="k">VMG</td><td class="v">${f1(b.vmg, 2)}</td></tr>
      <tr><td class="k">TWS</td><td class="v">${f1(b.tws)}</td><td class="k">TWD</td><td class="v">${deg(b.twd)}</td></tr>
      <tr><td class="k">TWA</td><td class="v">${side(b.twa)}</td><td class="k">AWA</td><td class="v">${side(b.awa)}</td></tr>
      <tr><td class="k">AWS</td><td class="v">${f1(b.aws)}</td><td class="k">HDG</td><td class="v">${deg(b.hdg)}</td></tr>
      <tr><td class="k">HEEL</td><td class="v ${cls(heel, BOAT.heelDepower, BOAT.heelRoundUp)}">${f1(heel)}°</td><td class="k">COG</td><td class="v">${deg(b.cog)}</td></tr>
      <tr><td class="k">leeway</td><td class="v">${f1(b.leeway)}°</td><td class="k">rudder</td><td class="v">${f1(b.rudder * 30, 0)}°</td></tr>
    </table>
    <div class="sep"></div>
    <table>
      <tr><td class="k">trim</td><td class="v">${f1(b.trim * 100, 0)}%</td><td class="k">heel eff</td><td class="v ${b.heelEff < 1 ? 'warn' : ''}">${f1(b.heelEff * 100, 0)}%</td></tr>
      <tr><td class="k">power need</td><td class="v">${f1(b.need * 100, 0)}%</td><td class="k">headsail</td><td class="v">${b.kite > 0.5 ? 'KITE' : 'JIB'}${b.kite > 0 && b.kite < 1 ? ' ' + (b.kite * 100).toFixed(0) + '%' : ''}</td></tr>
    </table>
    ${b.roundingUp ? '<div class="bad">ROUNDING UP — ease the main</div>' : ''}
    <div class="sep"></div>
    <div class="row"><span class="k">${tackLine}</span></div>
    <div class="row" style="color:var(--dim)"><span>seed ${SEED} · ${TWS} kn</span><span>${f1(world.t, 0)} s${paused ? ' · PAUSED' : ''}</span></div>`;
  trimHead.innerHTML = `<div class="row"><h2>Trim</h2><span>${helm} · auto ${AUTO_NAMES[h.auto]}</span></div>`;
  trimCtx.clearRect(0, 0, trimCv.width, trimCv.height);
  if (b.ms) {
    D.drawTrimGauge(trimCtx, 12, MAIN, b.ms, 'MAIN', h.auto >= 2);
    D.drawTrimGauge(trimCtx, 78, JIB, b.js, b.kite > 0.5 ? 'KITE' : 'JIB', h.auto >= 1);
  }
}

// ---- frame ----
let last = performance.now(), hudClock = 0;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  render(dt);
  requestAnimationFrame(frame);
}

// One frame: advance the sim by dt seconds of wall time and draw. Separate from frame() so the
// console (or a test driving a hidden pane) can run frames by hand: debug2d.render(1 / 60).
function render(dt) {
  if (cam.w < 2 || cam.h < 2) return;
  const alpha = paused ? loop.alpha : loop.advance(dt);
  const b = world.boats[0], p = interpBoat(b, alpha);
  const t = world.t + alpha * DT;
  cam.cx = p.x; cam.cy = p.y; cam.scale = opt.zoom;

  ctx.fillStyle = `rgb(${D.COL.water.join(',')})`;
  ctx.fillRect(0, 0, cam.w, cam.h);
  if (opt.field) {
    const moved = Math.hypot(cam.cx - (field.x0 + field.cols * field.cell / 2), cam.cy - (field.y0 - field.rows * field.cell / 2));
    if (field.bakedAt < 0 || t - field.bakedAt >= 0.25 || moved > 0.1 * cam.w / cam.scale) D.bakeField(field, world.wind, cam, t);
    D.drawField(ctx, field, cam);
  }
  D.drawGrid(ctx, cam);
  D.drawStreaks(ctx, streaks, world.wind, cam, t, paused ? 0 : dt);
  D.drawMarks(ctx, cam, MARKS, world.wind, t, opt.laylines);
  D.drawWake(ctx, cam, [...wake, [p.x, p.y]]);
  D.drawBoat(ctx, cam, p, b, { vectors: opt.vectors });

  hudClock += dt;
  if (hudClock > 0.1) {
    hudClock = 0;
    hud();
    D.drawPolar(polarCtx, b, b.tws ?? TWS);
    D.drawStrip(stripCtx, hist);
  }
}

// For poking at from the console: debug2d.world, debug2d.cam, ...
window.debug2d = { get world() { return world; }, cam, opt, field, render, reset, get stats() { return stats; } };

try {
  reset();
  fit();
  requestAnimationFrame(frame);
} catch (err) {
  $('err').textContent = err.message + (location.protocol === 'file:'
    ? '\nServe the project folder over HTTP, e.g. python3 -m http.server 8765, then open http://localhost:8765/debug2d.html' : '');
  throw err;
}
