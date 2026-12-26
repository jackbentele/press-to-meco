// Canvas drawing for the 2D debug view: water with the wind field baked onto it, streaks that
// travel with the wind, the course marks, the boat with its sails, and the instrument plots.
// World axes as in the sim: x east, y north, metres; screen y points down.

import { polarSpeed, bestVmg } from '../sim/polar.js';
import { MAIN, JIB } from '../sim/sails.js';
import { BOAT } from '../sim/boat.js';
import { KN } from '../sim/wind.js';

const RAD = Math.PI / 180;

export const COL = {
  water: [28, 74, 102], puff: [6, 20, 44], lull: [104, 156, 180],
  grid: 'rgba(200, 225, 240, 0.07)', streak: 'rgba(225, 240, 250, ', mark: '#ff9f1c', layline: 'rgba(255, 209, 102, 0.35)',
  hull: '#2c3a4a', deck: '#8a7a62', wake: 'rgba(235, 245, 250, ',
  sail: { ok: '#ffffff', luff: '#ffd166', flap: '#ff9f43', stall: '#8cc8ff' },
  tw: '#7fe0a0', aw: '#ffd166', vel: '#ffffff', ink: '#e8f1f6', dim: '#8fb0c4', bad: '#ff7b6b',
};

// Camera: centre (cx, cy) in metres, scale in px per metre, viewport w × h in CSS px.
export const toScreen = (cam, x, y) => [cam.w / 2 + (x - cam.cx) * cam.scale, cam.h / 2 - (y - cam.cy) * cam.scale];
export const toWorld = (cam, sx, sy) => [cam.cx + (sx - cam.w / 2) / cam.scale, cam.cy - (sy - cam.h / 2) / cam.scale];

// ---- wind field --------------------------------------------------------------------------

// The field is sampled into a small image a little larger than the view, then drawn smoothed:
// the same idea as the planned 64×64 texture the water shader will read. Re-baked every 0.25 s
// of sim time or when the view has moved too far from where it was baked.
export function createField(cols = 80) {
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(cols, cols) : document.createElement('canvas');
  return { cv, cols, rows: 0, bakedAt: -1, x0: 0, y0: 0, cell: 1, img: null };
}

export function bakeField(f, wind, cam, t) {
  if (cam.w < 2 || cam.h < 2) return;   // a hidden pane reports a 0×0 window
  const margin = 0.15;
  const wm = cam.w / cam.scale * (1 + 2 * margin), hm = cam.h / cam.scale * (1 + 2 * margin);
  f.cell = wm / f.cols;
  f.rows = Math.max(2, Math.ceil(hm / f.cell));
  if (f.cv.width !== f.cols || f.cv.height !== f.rows) { f.cv.width = f.cols; f.cv.height = f.rows; f.img = null; }
  const ctx = f.cv.getContext('2d');
  if (!f.img) f.img = ctx.createImageData(f.cols, f.rows);
  f.x0 = cam.cx - wm / 2; f.y0 = cam.cy + hm / 2;   // top-left corner in world metres
  const base = wind.baseTws, d = f.img.data;
  for (let j = 0; j < f.rows; j++) {
    for (let i = 0; i < f.cols; i++) {
      const s = wind.sample(f.x0 + (i + 0.5) * f.cell, f.y0 - (j + 0.5) * f.cell, t);
      const r = s.tws / base - 1;
      const [to, k] = r >= 0 ? [COL.puff, Math.min(1, r / 0.25)] : [COL.lull, Math.min(1, -r / 0.22)];
      const o = (j * f.cols + i) * 4;
      for (let c = 0; c < 3; c++) d[o + c] = COL.water[c] + (to[c] - COL.water[c]) * k;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(f.img, 0, 0);
  f.bakedAt = t;
}

export function drawField(ctx, f, cam) {
  const [sx, sy] = toScreen(cam, f.x0, f.y0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(f.cv, sx, sy, f.cols * f.cell * cam.scale, f.rows * f.cell * cam.scale);
}

// Streaks: particles carried by the local wind (sped up 3× so they read), drawn as short lines
// along the wind. Faster in puffs, and their angle shows the shifts.
export function createStreaks(n = 260) { return { n, p: [] }; }

export function drawStreaks(ctx, st, wind, cam, t, dt) {
  const [x0, y1] = toWorld(cam, 0, 0), [x1, y0] = toWorld(cam, cam.w, cam.h);
  const spawn = q => {
    q.x = x0 + Math.random() * (x1 - x0); q.y = y0 + Math.random() * (y1 - y0);
    q.life = 0; q.max = 2 + Math.random() * 3;
    return q;
  };
  while (st.p.length < st.n) st.p.push(spawn({}));
  ctx.lineCap = 'round';
  for (const q of st.p) {
    const w = wind.sample(q.x, q.y, t);
    const v = w.tws * KN * 3, vx = -Math.sin(w.twd * RAD) * v, vy = -Math.cos(w.twd * RAD) * v;
    q.x += vx * dt; q.y += vy * dt; q.life += dt;
    if (q.life > q.max || q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) { spawn(q); continue; }
    const a = Math.sin(Math.PI * q.life / q.max) * 0.45;
    const len = 0.35 * w.tws / wind.baseTws;   // seconds of travel the streak covers
    const [ax, ay] = toScreen(cam, q.x, q.y), [bx, by] = toScreen(cam, q.x - vx * len, q.y - vy * len);
    ctx.strokeStyle = COL.streak + a.toFixed(3) + ')';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ax, ay); ctx.stroke();
  }
}

// ---- course -----------------------------------------------------------------------------

export function drawGrid(ctx, cam, step = 100) {
  const [x0, y1] = toWorld(cam, 0, 0), [x1, y0] = toWorld(cam, cam.w, cam.h);
  ctx.strokeStyle = COL.grid; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const [sx] = toScreen(cam, x, 0); ctx.moveTo(sx, 0); ctx.lineTo(sx, cam.h); }
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const [, sy] = toScreen(cam, 0, y); ctx.moveTo(0, sy); ctx.lineTo(cam.w, sy); }
  ctx.stroke();
}

export function drawMarks(ctx, cam, marks, wind, t, laylines) {
  for (const m of marks) {
    const [sx, sy] = toScreen(cam, m.x, m.y);
    if (laylines && m.windward) {
      const w = wind.sample(m.x, m.y, t), a = bestVmg(w.tws, true).twa;
      ctx.strokeStyle = COL.layline; ctx.setLineDash([8, 8]); ctx.lineWidth = 1.5;
      for (const s of [-1, 1]) {
        const brg = (w.twd + 180 + s * a) * RAD, L = 2500;
        const [ex, ey] = toScreen(cam, m.x + Math.sin(brg) * L, m.y + Math.cos(brg) * L);
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.fillStyle = COL.mark;
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(4, 2.5 * cam.scale), 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = COL.ink; ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.fillText(m.name, sx + 8, sy - 6);
  }
}

// ---- boat -------------------------------------------------------------------------------

const HULL = [[0, 12.25], [1.55, 6], [2.0, 0], [1.85, -7], [1.35, -12.25], [-1.35, -12.25], [-1.85, -7], [-2.0, 0], [-1.55, 6]];

// Local boat coordinates (lx to starboard, ly to the bow) → world.
const local = (p, lx, ly) => {
  const h = p.hdg * RAD, c = Math.cos(h), s = Math.sin(h);
  return [p.x + lx * c + ly * s, p.y - lx * s + ly * c];
};

export function drawWake(ctx, cam, wake) {
  for (let i = 1; i < wake.length; i++) {
    const [ax, ay] = toScreen(cam, wake[i - 1][0], wake[i - 1][1]), [bx, by] = toScreen(cam, wake[i][0], wake[i][1]);
    ctx.strokeStyle = COL.wake + (0.5 * i / wake.length).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, 2.5 * cam.scale * i / wake.length);
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.lineCap = 'round';
}

// A sail as a curve from its tack to its clew, cambered to leeward.
function sailCurve(ctx, cam, p, tack, len, angle, side, camber, color, width, flap) {
  const a = angle * RAD;
  const cl = [tack[0] + side * Math.sin(a) * len, tack[1] - Math.cos(a) * len];
  // Bulge to leeward, perpendicular to the chord; a flapping sail wobbles about its chord.
  const mx = (tack[0] + cl[0]) / 2, my = (tack[1] + cl[1]) / 2;
  const nx = side * Math.cos(a), ny = Math.sin(a);
  const bulge = camber * len * (flap ? Math.sin(performance.now() / 45) : 1);
  const P = q => toScreen(cam, ...local(p, q[0], q[1]));
  const [ax, ay] = P(tack), [bx, by] = P(cl), [cx, cy] = P([mx + nx * bulge * 2, my + ny * bulge * 2]);
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
  return cl;
}

export function drawBoat(ctx, cam, p, b, opts = {}) {
  const P = (lx, ly) => toScreen(cam, ...local(p, lx, ly));
  // Hull, with the heel shown as the deck shading sliding to the low side.
  ctx.fillStyle = COL.hull; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath();
  HULL.forEach(([lx, ly], i) => { const [sx, sy] = P(lx, ly); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
  ctx.closePath(); ctx.fill(); ctx.stroke();
  const tilt = Math.sin(p.heel * RAD);
  ctx.fillStyle = COL.deck;
  ctx.beginPath();
  HULL.forEach(([lx, ly], i) => { const [sx, sy] = P(lx * 0.55 + tilt * 1.2, ly * 0.8); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
  ctx.closePath(); ctx.fill();

  // Rudder.
  const [r0x, r0y] = P(0, -12.25), [r1x, r1y] = P(Math.sin(p.rudder * 30 * RAD) * 2.2, -12.25 - Math.cos(p.rudder * 30 * RAD) * 2.2);
  ctx.strokeStyle = '#333'; ctx.lineWidth = Math.max(1.5, 0.4 * cam.scale);
  ctx.beginPath(); ctx.moveTo(r0x, r0y); ctx.lineTo(r1x, r1y); ctx.stroke();

  // Sails, coloured by what their telltales say.
  const mast = [0, 2.5];
  const w = Math.max(1.5, 0.45 * cam.scale);
  const mainAngle = MAIN.min + p.main * (MAIN.max - MAIN.min), jibAngle = JIB.min + p.jib * (JIB.max - JIB.min);
  const mState = b.ms?.tell || 'ok', jState = b.js?.tell || 'ok';
  const mainK = b.mainCross ?? 1, jibK = b.jibCross ?? 1;
  sailCurve(ctx, cam, p, mast, 10.5, mainAngle, b.mainSide, 0.06 * mainK, COL.sail[mState], w * 1.4, mState === 'flap' || mainK < 1);
  if (p.kite > 0.05) {
    // The spinnaker flies ahead of the bow on the leeward side as it goes up.
    const side = b.jibSide, k = p.kite;
    const [kx, ky] = P(side * (3 + 4 * k), 15 + 3 * k);
    ctx.fillStyle = `rgba(255, 120, 90, ${0.25 + 0.5 * k})`;
    ctx.beginPath(); ctx.ellipse(kx, ky, 5 * k * cam.scale, 3.5 * k * cam.scale, p.hdg * RAD, 0, 2 * Math.PI); ctx.fill();
  }
  if (p.kite < 0.95) {
    sailCurve(ctx, cam, p, [0, 11.8], 9.5, jibAngle, b.jibSide, 0.07 * jibK, COL.sail[jState], w * (1 - 0.6 * p.kite), jState === 'flap' || jibK < 1);
  }

  // Mast, and the masthead's shadow-like offset showing heel from above.
  const [mx, my] = P(...mast), [tx, ty] = P(mast[0] + tilt * BOAT.mast * 0.35, mast[1]);
  ctx.strokeStyle = Math.abs(p.heel) > BOAT.heelDepower ? COL.bad : 'rgba(20,20,20,0.6)';
  ctx.lineWidth = Math.max(1.5, 0.5 * cam.scale);
  ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(mx, my, Math.max(2, 0.5 * cam.scale), 0, 2 * Math.PI); ctx.fill();

  if (opts.vectors) drawVectors(ctx, cam, p, b);
}

function arrow(ctx, ax, ay, bx, by, color, label) {
  const h = 7, a = Math.atan2(by - ay, bx - ax);
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 2;
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(bx, by);
  ctx.lineTo(bx - h * Math.cos(a - 0.4), by - h * Math.sin(a - 0.4));
  ctx.lineTo(bx - h * Math.cos(a + 0.4), by - h * Math.sin(a + 0.4));
  ctx.closePath(); ctx.fill();
  if (label) ctx.fillText(label, bx + 5, by - 5);
}

// ?debug=1: true wind (green) and apparent wind (yellow) arrows blowing onto the boat, the
// velocity over the ground (white) with the heading line, so leeway shows as the angle between.
function drawVectors(ctx, cam, p, b) {
  if (b.tws === undefined) return;
  const [cx, cy] = toScreen(cam, p.x, p.y);
  const px = 6;   // px per knot
  // Wind arrows blow onto the boat from upwind and stop short of it, labelled at their tails.
  const tw = (b.twd) * RAD, aw = (p.hdg + b.awa) * RAD, gap = 14 + 6 * cam.scale;
  const windArrow = (dir, len, color, label) => {
    const ex = cx + Math.sin(dir) * gap, ey = cy - Math.cos(dir) * gap;
    arrow(ctx, ex + Math.sin(dir) * len * px, ey - Math.cos(dir) * len * px, ex, ey, color);
    ctx.fillText(label, ex + Math.sin(dir) * len * px + 4, ey - Math.cos(dir) * len * px - 4);
  };
  windArrow(tw, b.tws, COL.tw, `TW ${b.tws.toFixed(1)} kn`);
  windArrow(aw, b.aws, COL.aw, `AW ${b.aws.toFixed(1)} kn`);
  const cg = b.cog * RAD, hd = p.hdg * RAD, L = gap + b.bsp * px * 1.5;
  ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(hd) * (L + 30), cy - Math.cos(hd) * (L + 30)); ctx.stroke();
  ctx.setLineDash([]);
  arrow(ctx, cx, cy, cx + Math.sin(cg) * L, cy - Math.cos(cg) * L, COL.vel, `${b.bsp.toFixed(1)} kn · ${b.leeway.toFixed(1)}° leeway`);
}

// ---- plots ------------------------------------------------------------------------------

// The polar at the boat's TWS, with the boat's own point and the best VMG angles.
export function drawPolar(ctx, b, twsShown) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  const tws = twsShown, cx = 14, cy = H / 2, R = H / 2 - 8, vmax = 13;
  const k = R / vmax;
  ctx.strokeStyle = 'rgba(143,176,196,0.25)'; ctx.lineWidth = 1;
  for (const v of [4, 8, 12]) { ctx.beginPath(); ctx.arc(cx, cy, v * k, -Math.PI / 2, Math.PI / 2); ctx.stroke(); }
  for (const a of [0, 45, 90, 135, 180]) {
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(a * RAD) * R, cy - Math.cos(a * RAD) * R); ctx.stroke();
  }
  ctx.strokeStyle = COL.ink; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let a = 0; a <= 180; a += 1) {
    const v = polarSpeed(a, tws) * k, x = cx + Math.sin(a * RAD) * v, y = cy - Math.cos(a * RAD) * v;
    a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.stroke();
  const up = bestVmg(tws, true), dn = bestVmg(tws, false);
  ctx.strokeStyle = COL.tw; ctx.setLineDash([3, 3]);
  for (const o of [up, dn]) {
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(o.twa * RAD) * o.bsp * k, cy - Math.cos(o.twa * RAD) * o.bsp * k); ctx.stroke();
  }
  ctx.setLineDash([]);
  if (b.twa !== undefined) {
    const a = Math.abs(b.twa) * RAD;
    ctx.fillStyle = COL.aw;
    ctx.beginPath(); ctx.arc(cx + Math.sin(a) * b.bsp * k, cy - Math.cos(a) * b.bsp * k, 4, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.fillStyle = COL.dim; ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(`POLAR @ ${tws.toFixed(1)} kn`, W - 128, 14);
  ctx.fillStyle = COL.tw;
  ctx.fillText(`best up ${up.twa.toFixed(0)}° ${up.vmg.toFixed(2)}`, W - 128, 30);
  ctx.fillText(`best dn ${dn.twa.toFixed(0)}° ${dn.vmg.toFixed(2)}`, W - 128, 44);
  ctx.fillStyle = COL.aw;
  if (b.twa !== undefined) ctx.fillText(`you ${Math.abs(b.twa).toFixed(0)}° ${b.bsp.toFixed(2)}`, W - 128, 60);
}

// The last minute: boat speed (white), polar target with trim and heel applied (dashed), and the
// bare polar (dim); heel on its own scale (orange, 0–40°) underneath.
export function drawStrip(ctx, hist) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (hist.length < 2) return;
  const vmax = Math.max(6, ...hist.map(h => h.polar)) * 1.1;
  const X = i => (i / (hist.length - 1)) * W, Y = v => H - 4 - (v / vmax) * (H - 18);
  const line = (key, color, dash, scale = 1, yf = Y) => {
    ctx.strokeStyle = color; ctx.setLineDash(dash); ctx.lineWidth = 1.5; ctx.beginPath();
    hist.forEach((h, i) => (i ? ctx.lineTo(X(i), yf(h[key] * scale)) : ctx.moveTo(X(i), yf(h[key] * scale))));
    ctx.stroke(); ctx.setLineDash([]);
  };
  line('heel', 'rgba(255,159,67,0.7)', [], 1, v => H - 4 - (Math.abs(v) / 40) * (H - 18));
  line('polar', 'rgba(143,176,196,0.6)', []);
  line('target', COL.aw, [4, 3]);
  line('bsp', COL.ink, []);
  ctx.fillStyle = COL.dim; ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText('BSP · target · polar · heel (60 s)', 4, 11);
}

// Trim gauge for one sail: angle of attack on a scale from −5° to 60°, the sweet spot at best
// AoA, and the two telltales.
export function drawTrimGauge(ctx, y, sail, st, label, auto) {
  const W = ctx.canvas.width, x0 = 8, x1 = W - 70, lo = -5, hi = 60;
  const X = a => x0 + (Math.max(lo, Math.min(hi, a)) - lo) / (hi - lo) * (x1 - x0);
  ctx.fillStyle = COL.dim; ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(`${label}${auto ? ' AUTO' : ''}`, x0, y);
  ctx.fillText(`${st.angle.toFixed(0)}° sheet`, x1 + 6, y);
  const by = y + 6, bh = 10;
  // Luff side shaded warm, stall side cool, the sweet spot green.
  const g = ctx.createLinearGradient(X(lo), 0, X(hi), 0);
  g.addColorStop(0, 'rgba(255,123,107,0.55)');
  g.addColorStop((sail.best - 6 - lo) / (hi - lo), 'rgba(255,209,102,0.45)');
  g.addColorStop((sail.best - lo) / (hi - lo), 'rgba(127,224,160,0.7)');
  g.addColorStop((sail.best + 8 - lo) / (hi - lo), 'rgba(140,200,255,0.45)');
  g.addColorStop(1, 'rgba(140,200,255,0.2)');
  ctx.fillStyle = g; ctx.fillRect(X(lo), by, X(hi) - X(lo), bh);
  ctx.fillStyle = COL.ink; ctx.fillRect(X(sail.best) - 0.5, by - 2, 1, bh + 4);
  // Where a perfect trimmer would have it (the best this wind angle allows), and where it is.
  const idealAoA = st.aoa + (st.angle - st.ideal);
  ctx.strokeStyle = COL.tw; ctx.lineWidth = 1.5; ctx.strokeRect(X(idealAoA) - 3, by - 2, 6, bh + 4);
  ctx.fillStyle = COL.sail[st.tell];
  ctx.beginPath(); ctx.arc(X(st.aoa), by + bh / 2, 5, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = COL.ink;
  ctx.fillText(`AoA ${st.aoa.toFixed(1)}°`, x1 + 6, by + 9);
  // Telltales: windward one rises as the sail is eased past its best, leeward one droops when
  // over-trimmed. Drawn as little streamers off a luff line.
  const tx = x1 + 6, ty = by + 26;
  ctx.fillStyle = COL.dim; ctx.fillText('W', tx, ty + 3); ctx.fillText('L', tx + 34, ty + 3);
  const tt = (sx, up, droop) => {
    const ang = -up * 70 * RAD + droop * 75 * RAD;
    ctx.strokeStyle = up > 0.5 ? COL.sail.luff : droop > 0.5 ? COL.sail.stall : COL.ink;
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx, ty); ctx.lineTo(sx + Math.cos(ang) * 16, ty + Math.sin(ang) * 16); ctx.stroke();
  };
  tt(tx + 10, st.windTT, 0);
  tt(tx + 44, 0, st.leeTT);
  ctx.fillStyle = COL.sail[st.tell];
  ctx.fillText(st.tell.toUpperCase() + (st.atLimit ? ' (max ease)' : ''), x0, ty + 3);
  ctx.fillStyle = COL.dim;
  ctx.fillText(`drive ${(st.drive * 100).toFixed(0)}%`, x0 + 110, ty + 3);
}
