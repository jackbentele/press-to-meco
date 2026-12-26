// The race on screen, printed like the poster's lettering (flat navy blocks on the paper frame,
// condensed numerals; style/ui.css has the inks and faces): a panel at the top (the start clock with distance to the line and time to
// burn, then the race clock, your place, the leg and the distance to the next mark), banners for
// OCS, a missed mark, a penalty owed or going round the wrong way, toasts at each rounding and
// foul, the leaderboard, the finish card with the splits and results, and a minimap with upwind
// at the top. Reads the race (src/sim/race.js) and the boats; the DOM updates at 10 Hz and the
// map at about 15.
//
//   Tab  leaderboard on / off     M  minimap on / off     R  sail again     Q  change boat (once finished)

import { KN } from '../sim/wind.js';
import { keyCap } from './keys.js';

const RAD = Math.PI / 180;
const TITLE_FOR = 6.5;   // s the venue's name stays on the sky

const CSS = `
#frame { position: fixed; inset: 0; z-index: 4; pointer-events: none; box-shadow: inset 0 0 0 var(--frame) var(--paper); }
#race { position: fixed; left: 50%; top: var(--frame); transform: translateX(-50%); transform-origin: 50% 0; z-index: 6; pointer-events: none;
  display: flex; font-family: var(--f-text); }
#race.off, #minimap.off, #raceBanner.off { display: none; }
#race .panel { background: var(--navy) var(--grain-light); color: var(--cream); padding: 9px 22px 10px; display: flex; gap: 24px; align-items: flex-end; }
#race .cell { display: flex; flex-direction: column; min-width: 68px; }
#race label { font-size: 12px; font-weight: 600; letter-spacing: 0.18em; color: var(--mustard); white-space: nowrap; }
#race b { font: 800 34px/1 var(--f-display); letter-spacing: 0.02em; white-space: nowrap; margin-top: 3px; }
#race .clock b { font-size: 48px; min-width: 146px; }
#race .leg { min-width: 232px; }
#race .leg small { font-size: 13.5px; letter-spacing: 0.05em; white-space: nowrap; margin-top: 2px; }
#race .late b { color: var(--warn); }
#raceBanner { position: fixed; left: 50%; top: calc(var(--frame) + var(--race-h, 92px) + 8px); transform: translateX(-50%); z-index: 6; pointer-events: none;
  padding: 10px 22px 9px; font: 800 25px/1 var(--f-display); letter-spacing: 0.07em; white-space: nowrap;
  color: var(--paper); background: var(--vermilion); }
#raceBanner.amber { background: var(--mustard); color: var(--navy); }
#raceToast { position: fixed; left: 50%; top: calc(var(--frame) + var(--race-h, 92px) + 8px); transform: translateX(-50%); z-index: 5; pointer-events: none;
  padding: 10px 22px 9px; font: 800 23px/1 var(--f-display); letter-spacing: 0.07em; white-space: nowrap;
  background: var(--paper) var(--grain); color: var(--navy); opacity: 0; transition: opacity 0.4s; }
#raceBanner:not(.off) ~ #raceToast { top: calc(var(--frame) + var(--race-h, 92px) + 60px); }   /* under a banner, not behind it */
#raceToast.on { opacity: 1; }
#raceCard { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -56%); z-index: 8; display: none;
  background: var(--paper) var(--grain); color: var(--navy); padding: 22px 34px 22px; font-family: var(--f-text); min-width: 390px;
  box-shadow: var(--shadow-card); max-height: 92vh; overflow-y: auto; scrollbar-color: var(--navy) transparent; }
#raceCard.on { display: block; }
#raceCard h2 { margin: 0 0 -6px -4px; font: 400 44px/1 var(--f-script); color: var(--vermilion); transform: rotate(-3deg); transform-origin: 0 100%; }
#raceCard .time { font: 800 78px/1 var(--f-display); letter-spacing: 0.02em; margin: 0 0 6px; }
#raceCard .best { font-size: 14px; font-weight: 600; letter-spacing: 0.14em; margin-bottom: 12px; }
#raceCard .best.new { font: 800 24px/1 var(--f-display); letter-spacing: 0.07em; color: var(--vermilion); }
#raceCard table { border-collapse: collapse; width: 100%; font-size: 16px; }
#raceCard td { padding: 5px 0; border-top: 1px solid var(--rule-ink); }
#raceCard td + td { text-align: right; padding-left: 20px; font: 800 19px/1 var(--f-display); letter-spacing: 0.03em; }
#raceCard td small { font: 500 14px/1 var(--f-text); letter-spacing: 0; }
#raceCard th { font-size: 12px; font-weight: 600; letter-spacing: 0.18em; text-align: right; padding-bottom: 4px; }
#raceCard th:first-child { text-align: left; }
#raceCard .acts { margin-top: 18px; }
#board { position: fixed; left: var(--frame); top: var(--frame); transform-origin: 0 0; z-index: 5; pointer-events: none; min-width: 232px;
  background: var(--navy) var(--grain-light); color: var(--cream); padding: 10px 0 9px; font: 16px var(--f-text); }
#board.off { display: none; }
#board h3 { margin: 0 16px 6px; font-size: 12px; letter-spacing: 0.18em; color: var(--mustard); font-weight: 600; }
#board .row { display: flex; align-items: center; gap: 9px; padding: 3px 16px; }
#board .row.you { background: var(--paper) var(--grain); color: var(--navy); font-weight: 600; }
#board .pos { width: 14px; text-align: right; font: 800 19px/1 var(--f-display); }
#board .chip { width: 12px; height: 12px; border: 1px solid currentColor; box-sizing: border-box; }
#board .name { flex: 1; letter-spacing: 0.06em; }
#board .st { font-size: 13px; letter-spacing: 0.08em; }
#board .st.time { font: 800 17px/1 var(--f-display); letter-spacing: 0.04em; }
#board .st.bad { color: var(--warn); }
#board .row.you .st.bad { color: var(--vermilion); }
#raceCard table.results { margin-top: 12px; }
#raceCard .results td:first-child { width: 26px; font: 800 19px/1 var(--f-display); }
#raceCard .results td:nth-child(2), #raceCard .results th:nth-child(2) { text-align: left; padding-left: 0; }
#raceCard .results td:nth-child(2) { font: 16px var(--f-text); letter-spacing: 0; }
#raceCard .chip { display: inline-block; width: 11px; height: 11px; margin-right: 8px; border: 1px solid var(--navy); box-sizing: border-box; }
#raceCard .results tr.you td:nth-child(2) { font-weight: 600; }
#minimap { position: fixed; right: var(--frame); top: var(--frame); transform-origin: 100% 0; z-index: 5; pointer-events: none;
  background: var(--navy) var(--grain-light); }

/* The venue, lettered across the sky as the race opens: the script writes itself in, the place
   follows, and both fade once you have read them. */
#venueTitle { position: fixed; left: 0; right: 0; top: clamp(86px, 12.5vh, 128px); z-index: 4; pointer-events: none;
  text-align: center; color: var(--navy); opacity: 0; transition: opacity 1.4s; }
#venueTitle.show { opacity: 1; }
#venueTitle .vn { display: inline-block; font: 400 clamp(56px, 10vh, 98px)/1.05 var(--f-script); color: var(--vermilion); padding: 0 0.25em;
  transform: rotate(-3deg); clip-path: inset(-25% 100% -25% 0); }
#venueTitle .pl { display: block; margin-top: 8px; font-size: 14px; font-weight: 600; letter-spacing: 0.3em; text-transform: uppercase; opacity: 0; }
#venueTitle.show .vn { animation: venueWrite 1.3s var(--ease) 0.35s forwards; }
#venueTitle.show .pl { animation: venueFade 0.9s ease-out 1.2s forwards; }
#venueTitle.sea, #venueTitle.sea .vn { color: var(--paper); }
@keyframes venueWrite { to { clip-path: inset(-25% 0 -25% 0); } }
@keyframes venueFade { to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  #venueTitle .vn { clip-path: none; animation: none !important; }
  #venueTitle .pl { opacity: 1; animation: none !important; }
}
`;

const RULE = {
  10: 'PORT KEEPS CLEAR OF STARBOARD', 11: 'WINDWARD BOAT KEEPS CLEAR', 12: 'BOAT ASTERN KEEPS CLEAR',
  13: 'A BOAT TACKING KEEPS CLEAR', 16: 'YOU TURNED INTO HER: GIVE ROOM',
};
const PLACE = n => `${n}${n % 10 === 1 && n !== 11 ? 'ST' : n % 10 === 2 && n !== 12 ? 'ND' : n % 10 === 3 && n !== 13 ? 'RD' : 'TH'}`;

const HINT = {
  windward: 'round it to port',
  gate: 'down between the marks, round either',
  finish: 'cross the line, downwind',
};

const pad = (n, w = 2) => String(n).padStart(w, '0');
export function fmtClock(s, tenths = false) {
  const neg = s < 0;
  s = Math.abs(s);
  if (tenths) s = Math.round(s * 10) / 10;   // first, so 59.96 reads 1:00.0 and not 0:60.0
  const m = Math.floor(s / 60), r = s - m * 60;
  const sec = tenths ? r.toFixed(1).padStart(4, '0') : pad(Math.floor(r));
  return `${neg ? '−' : ''}${m}:${sec}`;
}

// Help for a boat that isn't going to make the start. Everything is in the course's frame, where the
// line lies on y = 0. bow: { x, y } (m); vel: { x, y } (m/s); hdg: degrees off the course axis; ends:
// the line's ends (x); toGun: s, negative once it has gone; was: what this returned last time, so it
// doesn't flicker at an edge. Returns { d, where } to the nearest good part of the line, or null when
// there's nothing to say: well placed, already on the way to cross in time, or over the line.
export function startCoach({ bow, vel, hdg, ends, toGun }, was = null) {
  if (bow.y >= 0) return null;
  const x = Math.max(ends[0] + 10, Math.min(ends[1] - 10, bow.x));
  const d = Math.hypot(x - bow.x, bow.y);
  const ttl = vel.y > 0.3 ? -bow.y / vel.y : Infinity, at = bow.x + vel.x * ttl;
  // On her way to cross between the ends, if a little late (a start made by holding her first
  // course is): steering can't better that, so there's nothing to say.
  if (ttl <= Math.max(0, toGun) + 25 && at >= ends[0] && at <= ends[1]) return null;
  if (toGun > 0) {
    const need = d / Math.max(Math.hypot(vel.x, vel.y), 2);
    // Said 15 s before she would be late, which is about what turning round costs her.
    if (toGun >= 100 || need <= Math.max(5, toGun - (was ? 18 : 15))) return null;
  }
  const off = ((Math.atan2(x - bow.x, -bow.y) / RAD - hdg + 540) % 360 + 360) % 360 - 180, a = Math.abs(off);
  const where = a <= (was?.where === 'AHEAD' ? 38 : 30) ? 'AHEAD' : a >= (was?.where === 'ASTERN' ? 142 : 150) ? 'ASTERN' : off > 0 ? 'TO STARBOARD' : 'TO PORT';
  return { d, where };
}

// course, race: src/sim/course.js and race.js. P: the palette, with the venue's sea and sky over
// it. crews: the boats' names, by id. colours: their hull colours (three.js colours). key: names
// this course, wind and fleet for the saved best time. venue: where this is (src/venues.js), for
// the title lettered on the sky as the race opens; onSea: the opening camera looks down at the
// water, so that title is printed in paper instead of ink.
export function createRaceHud({ course, race, P, crews = ['You'], colours = [], key, oldKey = null, venue = null, onSea = false }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const $ = id => document.getElementById(id);
  const el = (id, html = '') => { const d = document.createElement('div'); d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
  const bar = el('race', `<div class="panel">
    <div class="cell clock"><label id="r-clockL">START IN</label><b id="r-clock">2:00</b></div>
    <div class="cell" id="r-poscell"><label>PLACE</label><b id="r-pos">–</b></div>
    <div class="cell leg"><label id="r-legL">PRE-START</label><b id="r-leg">START</b><small id="r-sub"></small></div>
    <div class="cell"><label id="r-distL">TO LINE</label><b id="r-dist">–</b></div>
    <div class="cell" id="r-c4cell"><label id="r-c4L">TO BURN</label><b id="r-c4">–</b></div>
  </div>`);
  const frame = el('frame');
  const title = venue?.place ? el('venueTitle', `<span class="vn">${venue.name}</span><span class="pl">${venue.place}</span>`) : null;
  title?.classList.toggle('sea', onSea);
  let titleT = 0;
  const banner = el('raceBanner');
  banner.classList.add('off');
  const toast = el('raceToast');
  const card = el('raceCard');
  // The finish card's buttons: a click waits here for handle(), which answers it as it does R or Q.
  let clicked = null;
  card.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) { b.blur(); clicked = b.dataset.act; }
  });
  const board = el('board');
  const fleet = crews.length > 1;
  if (!fleet) { board.classList.add('off'); $('r-poscell').style.display = 'none'; }
  const map = document.createElement('canvas');
  map.id = 'minimap';
  document.body.appendChild(map);

  const legsAfterStart = course.legs.length - 1;
  const hex = c => '#' + c.getHexString();
  const C = { sea: hex(P.sea_mid), dark: hex(P.sea_dark), cream: hex(P.sail_cream), yellow: hex(P.mark_yellow),
    orange: hex(P.buoy_orange), navy: hex(P.navy), red: hex(P.vermilion), foam: hex(P.foam), mustard: hex(P.mustard) };
  const boatColour = id => (colours[id] ? hex(colours[id]) : id ? C.red : C.navy);
  const nameOf = id => crews[id] ?? `Boat ${id}`;

  let coach = null, coachUntil = 0;   // startCoach's last word, and how long it stays up at least
  let since = 1, mapSince = 1, toastT = 0, hidden = false;
  const trail = [];
  let lastTrail = -Infinity;

  // The map's frame: the course and the water the fleet uses around it, upwind at the top. Below
  // the line there is room for the start (you begin about 200 m down, 300 in the Cup boat), and a
  // little above the windward mark for rounding it; both go with the class's course scale, so a
  // small boat's short course fills the map as the Cup boat's long one does.
  const S = course.scale ?? 1, top = course.byId.windward.cy;
  const box = { y0: -(90 + 240 * S), y1: top + 30 + 50 * S };
  const span = box.y1 - box.y0;
  const W = 232, H = 322, HEAD = 36, PAD = 14, dpr = Math.min(2, window.devicePixelRatio || 1);   // HEAD: the wind's line across the top
  map.width = W * dpr; map.height = H * dpr;
  map.style.width = `${W}px`; map.style.height = `${H}px`;
  const g = map.getContext('2d');
  // The canvas can't use the CSS variable itself, so the display face is read from it once.
  const faces = getComputedStyle(document.documentElement);
  const mapFont = `800 17px ${faces.getPropertyValue('--f-display').trim() || 'sans-serif'}`;
  const mapLabel = `600 12px ${faces.getPropertyValue('--f-text').trim() || 'sans-serif'}`;
  const sc = (H - HEAD - 2 * PAD) / span;
  const px = cx => W / 2 + cx * sc;
  const py = cy => H - PAD - (cy - box.y0) * sc;

  // A window too narrow for the leaderboard, the panel and the map side by side scales all three
  // down together, and the banners hang under the panel wherever that leaves its bottom edge.
  let fitKey = '';
  const fit = () => {
    const side = Math.max(board.classList.contains('off') ? 0 : board.offsetWidth, map.classList.contains('off') ? 0 : W);
    const k = Math.min(1, window.innerWidth / (bar.offsetWidth + 2 * (side + 24)));
    bar.style.transform = `translateX(-50%) scale(${k})`;
    board.style.transform = map.style.transform = `scale(${k})`;
    document.documentElement.style.setProperty('--race-h', `${Math.round(bar.offsetHeight * k)}px`);
  };
  window.addEventListener('resize', fit);

  function setBanner(text, amber = false) {
    if (!text) { banner.classList.add('off'); return; }
    banner.classList.remove('off');
    banner.classList.toggle('amber', amber);
    if (banner.textContent !== text) banner.textContent = text;
  }
  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('on');
    toastT = 4;
  }

  function bestKey() { return `regatta.best.${key}`; }
  // oldKey: where this course's best was kept before (main.js), read when there's none under key.
  function loadBest() { try { const v = parseFloat(localStorage.getItem(bestKey()) ?? (oldKey ? localStorage.getItem(`regatta.best.${oldKey}`) : null)); return Number.isFinite(v) ? v : null; } catch { return null; } }
  function saveBest(v) { try { localStorage.setItem(bestKey(), String(v)); } catch { /* private window: no saved best */ } }

  let best = { prev: undefined, isBest: false };
  function showCard(r) {
    if (best.prev === undefined) {   // once, at your finish
      best.prev = loadBest();
      best.isBest = best.prev === null || r.finished < best.prev;
      if (best.isBest) saveBest(r.finished);
    }
    const { prev, isBest } = best;
    const rows = r.splits.map((s, k) => {
      const legT = k === 0 ? s.rt : s.rt - r.splits[k - 1].rt;
      const what = k === 0 ? `+${s.rt.toFixed(1)} <small>s after the gun</small>` : fmtClock(legT, true);
      return `<tr><td>${s.name}</td><td>${k === 0 ? '' : fmtClock(s.rt, true)}</td><td>${what}</td></tr>`;
    }).join('');
    card.innerHTML = `<h2>Finished</h2><div class="time">${fmtClock(r.finished, true)}</div>
      <div class="best${isBest && prev !== null ? ' new' : ''}">${prev === null ? 'FIRST TIME ON THIS COURSE' : isBest ? `NEW BEST · ${fmtClock(prev - r.finished, true)} QUICKER` : `BEST ${fmtClock(prev, true)}`}</div>
      <table><tr><th></th><th>RACE</th><th>LEG</th></tr>${rows}</table>
      ${r.penaltyTime ? `<div class="best">INCLUDES ${r.penaltyTime} SEC FOR PENALTIES NOT TURNED OFF</div>` : ''}
      ${fleet ? resultsTable() : ''}
      <div class="acts"><button class="btn go" data-act="again">Sail again${keyCap('R')}</button><button class="btn" data-act="quit">Change boat${keyCap('Q')}</button></div>`;
    card.classList.add('on');
  }

  function resultsTable() {
    const rows = race.standings().map((id, k) => {
      const r = race.tracker(id);
      const t = r.finished !== null ? fmtClock(r.finished, true) : '<small>racing</small>';
      return `<tr class="${id === 0 ? 'you' : ''}"><td>${k + 1}</td><td><span class="chip" style="background:${boatColour(id)}"></span>${nameOf(id)}</td><td>${t}</td></tr>`;
    }).join('');
    return `<table class="results"><tr><th></th><th>RESULTS</th><th></th></tr>${rows}</table>`;
  }

  function drawBoard() {
    const order = race.standings();
    board.innerHTML = '<h3>LEADERBOARD</h3>' + order.map((id, k) => {
      const r = race.tracker(id);
      const st = r.finished !== null ? fmtClock(r.finished, true) : r.ocs ? 'OCS' : r.penalties ? `PEN${r.penalties > 1 ? ' ×' + r.penalties : ''}` : r.leg === 0 ? '' : `LEG ${r.leg}`;
      const bad = r.finished === null && (r.ocs || r.penalties > 0);
      return `<div class="row${id === 0 ? ' you' : ''}"><span class="pos">${k + 1}</span><span class="chip" style="background:${boatColour(id)}"></span><span class="name">${nameOf(id)}</span><span class="st${bad ? ' bad' : ''}${r.finished !== null ? ' time' : ''}">${st}</span></div>`;
    }).join('');
  }

  // A boat on the map: a pointed hull `len` long, bow up before it is turned to her heading.
  const hull = (len, beam) => {
    g.beginPath();
    g.moveTo(0, -len * 0.58); g.lineTo(beam / 2, len * 0.42); g.lineTo(-beam / 2, len * 0.42);
    g.closePath();
  };

  function drawMap(world, rays, twd) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);   // the ground is the canvas's own navy (CSS), grain and all
    const at = (x, y) => { const c = course.toCourse(x, y); return [px(c.x), py(c.y)]; };
    const r = race.tracker(0), leg = course.legs[r.leg];
    const line = (a, b) => { const [x0, y0] = at(a.x, a.y), [x1, y1] = at(b.x, b.y); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };

    // The chart, under the wind's line: nothing drawn here crosses up into that.
    g.save();
    g.beginPath(); g.rect(0, HEAD, W, H - HEAD); g.clip();

    // laylines, let down so the marks and boats stay on top of them
    g.lineWidth = 1.25;
    g.strokeStyle = C.foam;
    g.globalAlpha = 0.6;
    g.setLineDash([5, 4]);
    for (const ray of rays) line(ray, { x: ray.x + ray.dx * 1500, y: ray.y + ray.dy * 1500 });

    // the gate, then the start and finish line
    g.strokeStyle = C.cream;
    g.globalAlpha = 0.5;
    g.lineWidth = 1.5;
    line(course.gateLine.a, course.gateLine.b);
    g.globalAlpha = 1;
    g.strokeStyle = C.yellow;
    g.lineWidth = 2.5;
    line(course.line.a, course.line.b);
    g.setLineDash([]);

    // your track
    if (trail.length > 1) {
      g.strokeStyle = C.cream;
      g.globalAlpha = 0.45;
      g.lineWidth = 1.5;
      g.lineJoin = 'round';
      g.beginPath();
      trail.forEach(([x, y], k) => { const [a, b] = at(x, y); if (k) g.lineTo(a, b); else g.moveTo(a, b); });
      g.stroke();
      g.globalAlpha = 1;
    }

    // the marks, and a mustard ring breathing round the one you are sailing for
    const target = leg.kind === 'windward' ? ['windward'] : leg.kind === 'gate' ? ['gate-port', 'gate-stbd'] : ['pin', 'committee'];
    for (const m of course.marks) {
      const [x, y] = at(m.x, m.y);
      g.fillStyle = m.kind === 'pin' ? C.orange : m.kind === 'committee' ? C.cream : C.yellow;
      g.beginPath();
      if (m.kind === 'committee') g.rect(x - 6, y - 4, 12, 8); else g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
      if (target.includes(m.id) && r.finished === null) {
        g.strokeStyle = C.mustard;
        g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, 10.5 + Math.sin(performance.now() / 250) * 1.5, 0, Math.PI * 2); g.stroke();
      }
    }

    // boats: the rivals small, then you on top, larger and in a cream ring so the eye finds you
    for (let i = world.boats.length - 1; i >= 0; i--) {
      const b = world.boats[i], you = i === 0;
      const c = course.toCourse(b.x, b.y);
      const edge = you ? 16 : 8;
      const cx = Math.max(edge, Math.min(W - edge, px(c.x))), cy = Math.max(HEAD + edge, Math.min(H - edge, py(c.y)));
      g.save();
      g.translate(cx, cy);
      if (you) {
        g.fillStyle = g.strokeStyle = C.cream;
        g.globalAlpha = 0.2;
        g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 0.9;
        g.lineWidth = 1.5;
        g.stroke();
        g.globalAlpha = 1;
      }
      g.rotate((b.hdg - course.twd) * RAD);
      g.fillStyle = boatColour(i);
      g.strokeStyle = you ? C.navy : C.cream;
      g.lineWidth = you ? 1.5 : 1;
      hull(you ? 18 : 12, you ? 10 : 7);
      g.fill(); g.stroke();
      if (you && boatColour(0) === C.navy) { g.strokeStyle = C.cream; g.stroke(); }   // a navy hull on the navy ground
      g.restore();
    }

    g.restore();

    // The wind's line: an arrow blowing down from the top, turned by the shift against the
    // course, and the shift in words, over a hairline.
    const shift = ((twd - course.twd + 540) % 360) - 180;
    g.fillStyle = C.cream;
    g.globalAlpha = 0.28;
    g.fillRect(0, HEAD - 1, W, 1);
    g.globalAlpha = 1;
    g.save();
    g.translate(20, 18);
    g.rotate(shift * RAD);
    g.fillStyle = C.mustard;
    g.beginPath(); g.moveTo(0, 11); g.lineTo(6.5, 0); g.lineTo(2.2, 0); g.lineTo(2.2, -10); g.lineTo(-2.2, -10); g.lineTo(-2.2, 0); g.lineTo(-6.5, 0); g.closePath();
    g.fill();
    g.restore();
    g.textBaseline = 'middle';
    g.font = mapLabel;
    g.letterSpacing = '2px';   // the labels' tracking, where the browser's canvas has it
    g.fillStyle = C.mustard;
    g.fillText('WIND', 36, 19);
    const after = 36 + g.measureText('WIND').width + 8;
    g.letterSpacing = '0px';
    g.font = mapFont;
    g.fillStyle = C.cream;
    const s = Math.round(shift);
    g.fillText(s === 0 ? 'ON AXIS' : `${Math.abs(s)}° ${s > 0 ? 'RIGHT' : 'LEFT'}`, after, 19.5);
  }

  return {
    // world: the sim world (boat 0 is you). t: the shared clock. rays: laylines (course.js)
    // being shown. twd: the steadied wind direction the laylines use.
    update(dt, t, world, rays, twd) {
      if (hidden) return;
      if (title && titleT < TITLE_FOR + 2) {   // up for a few seconds of sailing, then gone for good
        if (titleT === 0) title.classList.add('show');
        titleT += dt;
        if (titleT >= TITLE_FOR) title.classList.remove('show');
        if (titleT >= TITLE_FOR + 2) title.remove();
      }
      if (toastT > 0 && (toastT -= dt) <= 0) toast.classList.remove('on');
      const b = world.boats[0];
      if (b.x === undefined) return;
      const nowT = world.t;
      if (nowT - lastTrail >= 2) { trail.push([b.x, b.y]); lastTrail = nowT; if (trail.length > 900) trail.shift(); }
      if ((mapSince += dt) >= 0.066 && !map.classList.contains('off')) { mapSince = 0; drawMap(world, rays, twd); }
      if ((since += dt) < 0.1 || bar.classList.contains('off')) return;
      since = 0;

      const r = race.tracker(0), leg = course.legs[r.leg];
      const toGun = race.toGun(t);
      const preGun = toGun > 0;
      if (fleet) {
        const order = race.standings();
        $('r-pos').textContent = preGun ? '–' : `${order.indexOf(0) + 1}/${order.length}`;
        if (!board.classList.contains('off')) drawBoard();
      }
      $('r-clockL').textContent = preGun ? 'START IN' : 'RACE';
      $('r-clock').textContent = preGun ? fmtClock(Math.ceil(toGun)) : fmtClock(r.finished ?? -toGun, true);

      const half = (b.C?.loa ?? 24.5) / 2;   // the same bow the race itself judges the line by
      const bow = course.toCourse(b.x + Math.sin(b.hdg * RAD) * half, b.y + Math.cos(b.hdg * RAD) * half);
      const v = course.toCourse(Math.sin((b.cog ?? b.hdg) * RAD), Math.cos((b.cog ?? b.hdg) * RAD));
      const mps = (b.bsp ?? 0) * KN, vy = mps * v.y;   // m/s through the water, and up the course
      const c4 = $('r-c4cell');

      if (leg.kind === 'start') {
        $('r-legL').textContent = preGun ? 'PRE-START' : 'NOT STARTED';
        $('r-leg').textContent = 'START';
        const ends = [course.line.a.cx, course.line.b.cx];
        const ttl = bow.y < 0 && vy > 0.3 ? -bow.y / vy : null;
        // Sailing up to the line, what counts is where she will cross it, not where she is now:
        // a boat on her lay line to the middle of it starts well outside the committee boat.
        const at = ttl === null ? bow.x : bow.x + mps * v.x * ttl;
        $('r-sub').textContent = at >= ends[0] - 5 && at <= ends[1] + 5 ? 'committee boat to pin'
          : ttl === null ? 'outside the line ends' : 'heading outside the line ends';
        $('r-distL').textContent = bow.y > 0 ? 'OVER BY' : 'TO LINE';
        $('r-dist').textContent = `${Math.abs(bow.y).toFixed(0)} m`;
        c4.style.display = '';
        if (preGun && (b.inHand ?? 0) > 0.5) {
          // The crew are easing her to meet the gun (regatta.js holdForGun): this is the time
          // they are burning, which is yours to use if you trim her yourself.
          $('r-sub').textContent = 'crew holding her for the gun';
          $('r-c4L').textContent = 'IN HAND';
          $('r-c4').textContent = fmtClock(Math.round(b.inHand));
          c4.classList.remove('late');
        } else if (preGun && ttl !== null) {
          // Time to spare before the gun at this speed: positive, burn it; negative, you're late.
          const burn = toGun - ttl;
          $('r-c4L').textContent = burn > 0.5 ? 'TO BURN' : burn < -0.5 ? 'LATE BY' : 'ON TIME';
          $('r-c4').textContent = fmtClock(Math.round(Math.abs(burn)));
          c4.classList.toggle('late', burn < -0.5);
        } else {
          $('r-c4L').textContent = 'AT THIS SPEED';
          $('r-c4').textContent = ttl === null ? '–' : fmtClock(ttl);
          c4.classList.remove('late');
        }
      } else {
        $('r-legL').textContent = r.finished !== null ? 'FINISHED' : `LEG ${r.leg} OF ${legsAfterStart}${leg.lap && course.laps > 1 ? ` · LAP ${leg.lap}` : ''}`;
        $('r-leg').textContent = leg.name.toUpperCase();
        $('r-sub').textContent = r.finished !== null ? '' : HINT[leg.kind];
        const tg = race.target(0);
        $('r-distL').textContent = leg.kind === 'finish' ? 'TO FINISH' : 'TO MARK';
        $('r-dist').textContent = r.finished !== null ? '–' : `${Math.hypot(tg.x - b.x, tg.y - b.y).toFixed(0)} m`;
        c4.style.display = 'none';
      }

      // The start, for a boat that isn't on her way to it: what startCoach says, up for 1.5 s at least.
      const starting = leg.kind === 'start' && bow.y < 0;
      const say = starting ? startCoach({ bow, vel: { x: mps * v.x, y: vy }, hdg: b.hdg - course.twd,
        ends: [course.line.a.cx, course.line.b.cx], toGun }, coach) : null;
      if (say) { coach = say; coachUntil = nowT + 1.5; }
      else if (!starting || nowT > coachUntil) coach = null;

      // Banners: what's wrong right now, most serious first.
      if (r.ocs) setBanner('OCS · DIP BACK BELOW THE LINE AND START AGAIN');
      else if (r.missed) setBanner(`MISSED THE ${leg.name.toUpperCase()} · GO BACK AND ROUND IT`);
      else if (r.penalties > 0) setBanner(`PENALTY${r.penalties > 1 ? ' ×' + r.penalties : ''} · TURN A 360, OR +60 SEC AT THE FINISH`);
      else if (r.wrongSide) setBanner(leg.kind === 'gate' ? 'ROUND A GATE MARK FROM BETWEEN THEM' : 'WRONG WAY ROUND · LEAVE THE MARK TO PORT', true);
      else if (preGun && bow.y > 0 && toGun < 30) setBanner('OVER THE LINE · GET BACK BELOW IT BEFORE THE GUN', true);
      else if (!preGun && leg.kind === 'start' && bow.y > 0) setBanner('NOT STARTED · CROSS BETWEEN THE COMMITTEE BOAT AND THE PIN', true);
      else if (coach) setBanner(`${preGun ? 'HEAD FOR THE START LINE' : 'THE GUN HAS GONE · CROSS THE LINE'} · ${Math.max(10, Math.round(coach.d / 10) * 10)} M ${coach.where}`, true);
      else setBanner('');

      // The panel is wider before the start (TO BURN), so the fit is taken again when the leg changes.
      if (leg.kind !== fitKey) { fitKey = leg.kind; fit(); }
    },

    // Race events (race.takeEvents()); only your boat's get a toast or the card.
    events(list, t) {
      if (hidden) return;
      for (const e of list) {
        if (t - e.t > 3) continue;   // old news (a ?t0 fast-forward)
        if (e.type === 'penalty' && e.other === 0) { showToast(`${nameOf(e.id).toUpperCase()} FOULED YOU · PENALTY TO THEM`); continue; }
        if (e.id !== undefined && e.id !== 0) continue;
        if (e.type === 'penalty') showToast(e.reason === 'mark' ? 'PENALTY · YOU TOUCHED A MARK' : `PENALTY · ${RULE[e.rule] ?? 'FOUL'}`);
        if (e.type === 'penaltyDone') showToast('PENALTY TURNED OFF');
        if (e.type === 'start') showToast(e.rt < 0.05 ? 'STARTED · ON THE GUN' : `STARTED · ${e.rt.toFixed(1)} SEC AFTER THE GUN`);
        if (e.type === 'cleared') showToast('CLEAR · NOW START');
        if (e.type === 'round') showToast(`${e.name.toUpperCase()} · ${fmtClock(e.rt, true)}`);
      }
      const r = race.tracker(0);
      if (r.finished !== null && (!card.classList.contains('on') || list.some(e => e.type === 'finish'))) showCard(r);
    },

    // KeyM toggles the map, Tab the leaderboard; returns 'again' when the player asked to sail
    // again (KeyR) or 'quit' for the start screen (KeyQ, only once you've finished: mid-race it
    // lives on the pause card, out of the way of a stray key).
    handle(presses) {
      const click = clicked;
      clicked = null;
      if (click) return click;
      if (presses.has('KeyM')) { map.classList.toggle('off'); fit(); }
      if (presses.has('Tab') && fleet) { board.classList.toggle('off'); fit(); }
      if (presses.has('KeyR')) return 'again';
      if (presses.has('KeyQ') && race.tracker(0).finished !== null) return 'quit';
      return null;
    },
    // ?hud=0: nothing on screen, for clean screenshots.
    hide() { hidden = true; for (const d of [bar, banner, toast, map, board, frame, title]) if (d) d.style.display = 'none'; },
  };
}
