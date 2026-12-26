// The start screen: pick a boat, the breeze, the fleet, the race's length and how much the crew
// does for you, then Set sail. Everything is pre-chosen (your last picks, kept in the browser), so Space or Enter on
// its own just goes sailing. ← → change the boat, ↑ ↓ the breeze.
//
// choose() resolves with { boat, tws, ai, laps, auto } once Set sail is pressed. The world is built for
// that choice afterwards (main.js), so changing boats here costs nothing. Each boat races at its
// own venue (src/venues.js), and each boat is a travel poster for it: her name over the venue's
// painted coast (assets/horizon/), in that venue's sea and sky. The chosen poster hangs larger,
// and the lines under the posters say what she is and what the breeze there is like.

import { CLASSES } from '../sim/classes.js';
import { venueFor } from '../venues.js';
import { keyCap } from './keys.js';

export const BREEZES = [
  { tws: 8, name: 'Light', note: '8 kn' },
  { tws: 12, name: 'Moderate', note: '12 kn' },
  { tws: 16, name: 'Fresh', note: '16 kn' },
];
export const HELP = [
  { auto: 2, name: 'Crew trims', note: 'you steer and call the tacks' },
  { auto: 1, name: 'You trim the main', note: 'the crew trims the jib' },
  { auto: 0, name: 'You trim both', note: 'main and jib sheets' },
];
const FLEETS = [
  { ai: 'easy', name: 'Easy' },
  { ai: 'medium', name: 'Club' },
  { ai: 'hard', name: 'Sharp' },
];

const RACES = [
  { laps: 1, name: 'Sprint', note: 'one lap' },
  { laps: 2, name: 'Full', note: 'two laps' },
];

const KEY = 'regatta.title';
function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
function save(v) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window: fine */ }
}

// Where each venue's poster crops its painted coast (assets/horizon/): the strip, how tall it
// stands and how far it is slid left, in the poster's own em (the poster's picture is 22.1em wide).
const LAND = {
  nantucket: { file: 'cape_town', h: 4.9, x: -2.5 },      // the town, its steeple and Brant Point light
  sf: { file: 'sf_gate', h: 6.2, x: -16.4 },              // both towers of the Golden Gate
  galveston: { file: 'galv_kemah', h: 4.9, x: -3.7 },     // the Kemah boardwalk and bridge
  auckland: { file: 'akl_city', h: 4.9, x: -7.5 },        // North Head, the Sky Tower, the harbour bridge
  bay: { file: 'horizon_bay', h: 3.4, x: -14 },
};

const CSS = `
#boot { justify-content: flex-start; padding: max(16px, 2.6vh) 0 18px; overflow-y: auto; box-sizing: border-box;
  scrollbar-color: var(--navy) transparent; }
/* Centred in a tall window, and still scrollable from the very top in a short one. */
#boot > h1 { margin-top: auto; }
#boot::after { content: ''; flex: none; margin-bottom: auto; }
#boot .sub { margin-bottom: max(10px, 1.6vh); }

/* The four posters. Each is drawn in em, so the chosen one grows by its font-size alone. */
#boot .posters { display: flex; gap: 1.5em; align-items: center; justify-content: center; flex: none;
  font-size: clamp(9px, min(1.75vh - 3.1px, 1.06vw), 15px); height: 33.4em; margin-bottom: 1.1em; }   /* less the lines under them, which keep their size */
#boot .poster { font: inherit; font-size: 0.8em; position: relative; flex: none; width: 23.75em; height: 32.5em; padding: 0.8em 0.8em 0;
  border: 0; border-radius: 0; box-sizing: border-box; display: flex; flex-direction: column; text-align: center; cursor: pointer;
  background: var(--paper) var(--grain); color: var(--navy); box-shadow: var(--shadow-poster);
  transition: font-size 0.45s var(--ease), box-shadow 0.45s var(--ease); }
#boot .poster.on { font-size: 1em; box-shadow: 0 1.5em 2.6em -1.3em color-mix(in srgb, var(--navy) 62%, transparent); }
#boot .poster:not(.on):hover { font-size: 0.83em; }
#boot .poster:focus-visible { outline-offset: 5px; }
#boot .pic { position: relative; flex: 1; overflow: hidden; display: block;
  background: linear-gradient(var(--zen) 0%, var(--skymid) 34%, var(--high) 52%, var(--hor) 61%); }
#boot .sea { position: absolute; left: 0; right: 0; bottom: 0; height: 39%;
  background: linear-gradient(var(--haze) 0 3%, var(--light) 3% 16%, var(--mid) 16% 52%, var(--dark) 52% 100%); }
#boot .sea::before { content: ''; position: absolute; inset: 0; background: var(--dash); background-size: 7.5em auto; opacity: 0.6; }
#boot .land { position: absolute; left: 0; right: 0; bottom: 39%; background-repeat: no-repeat; background-size: auto 100%; }
#boot .bt { position: absolute; left: 50%; bottom: 2.6em; width: 12.5em; height: 14.4em; transform: translateX(-47%) rotate(-3deg);
  transform-origin: 50% 90%; }
#boot .let { position: absolute; left: 0; right: 0; top: 0.9em; display: flex; flex-direction: column; align-items: center; }
#boot .kick { font: 2.75em/1 var(--f-script); color: var(--vermilion); transform: rotate(-4deg); }
#boot .nm { font: 800 6em/0.95 var(--f-display); letter-spacing: 0.02em; text-transform: uppercase; white-space: nowrap; }
#boot .band { height: 4.6em; flex: none; display: flex; flex-direction: column; justify-content: center; align-items: center; }
#boot .vn { font: 2.5em/1 var(--f-script); color: var(--vermilion); }
#boot .pl { font-size: 0.62em; font-weight: 600; letter-spacing: 0.3em; text-transform: uppercase; margin-top: 0.4em; }

/* The chosen boat and her water, in two short columns. */
#boot .about { display: grid; grid-template-columns: 1fr 1fr; gap: 0 38px; width: min(1000px, 100vw - 48px); flex: none;
  margin-bottom: max(12px, 2vh); font-size: 16px; line-height: 1.42; text-wrap: pretty; }
#boot .about p { margin: 0; }
#boot .about b { font-size: 13.5px; letter-spacing: 0.14em; text-transform: uppercase; margin-right: 5px; }

#boot .opts { display: flex; gap: 12px 28px; flex-wrap: wrap; justify-content: center; flex: none; margin: 0 16px max(14px, 2.2vh); }
#boot .opt { display: flex; flex-direction: column; align-items: center; gap: 6px; }
#boot .opt label { font-size: 12px; font-weight: 600; letter-spacing: 0.18em; text-transform: uppercase; }
#boot .seg { display: flex; background: var(--paper) var(--grain); }
#boot .seg button { font: 500 15.5px/1.2 var(--f-text); letter-spacing: 0.05em; padding: 8px 15px 7px; min-height: 48px;
  border: 0; border-radius: 0; border-left: 1px solid var(--rule-ink); background: transparent; color: var(--navy); cursor: pointer;
  transition: background-color 0.15s; }
#boot .seg button:first-child { border-left: 0; }
#boot .seg button:hover { background: var(--well); }
#boot .seg button.on { background: var(--navy) var(--grain-light); color: var(--paper); }
#boot .seg button.on + button { border-left-color: transparent; }
#boot .seg button small { display: block; font-size: 12.5px; letter-spacing: 0.02em; opacity: 0.9; margin-top: 1px; }
#boot .go { flex: none; align-items: stretch; gap: 14px; }
#boot #guideBtn { font-size: 21px; padding: 0 20px; background: var(--navy) var(--grain-light); color: var(--paper); }
#boot #guideBtn:hover { background-color: color-mix(in srgb, var(--navy) 86%, var(--paper)); }
#boot .tip { flex: none; margin: 12px 16px 0; font-size: 14px; letter-spacing: 0.08em; text-align: center; }
@media (prefers-reduced-motion: reduce) { #boot .poster { transition: none; } }
`;

// The boat as a poster would paint her: flat sails with one shaded band and her panel, the hull in
// her colours, a cabin on the small boats, and a lick of foam at the waterline.
function posterBoat(cls, hex) {
  const r = cls.render, you = r.you;
  const hull = hex(you.hull), stripe = hex(you.stripe ?? you.panel), panel = hex(you.panel);
  const cream = hex('sail_cream'), shade = hex('sail_shade'), navy = hex('navy');
  const foam = `<path d="M10 208 q12 -9 28 -3 l-3 5 q-12 -3 -25 -2 Z M44 209 h104 l-5 4 h-94 Z M156 208 h34 l-5 3 h-26 Z" fill="${cream}"/>`;
  if (!r.freeboard) {   // the Cup boat: a long, low hull under a tall square-topped rig
    return `<svg class="bt" viewBox="0 0 200 230" aria-hidden="true">
      <path d="M104 4 L120 5 L178 178 L104 178 Z" fill="${cream}"/><path d="M104 4 L104 178 L124 178 Z" fill="${shade}" opacity="0.6"/>
      <path d="M104 92 L160 178 L136 178 Z" fill="${panel}"/>
      <path d="M98 22 L98 182 L24 186 Z" fill="${cream}"/>
      <rect x="99.500" y="2" width="4" height="188" fill="${navy}"/>
      <path d="M4 190 L196 185 L184 204 L28 206 Z" fill="${hull}"/><path d="M9 194 L193 189 L191 192 L12 197 Z" fill="${stripe}"/>
      ${foam}</svg>`;
  }
  const top = 183 - 24 * (r.cabin?.h ?? 0.3) / 0.38;   // a taller cabin on the cruisers
  const boom = Math.min(166, top - 5);
  const cabin = `<path d="M82 184 L89 ${top.toFixed(1)} L146 ${top.toFixed(1)} L153 182 Z" fill="${cream}"/><path d="M82 184 L89 ${top.toFixed(1)} L98 ${top.toFixed(1)} L98 184 Z" fill="${shade}" opacity="0.6"/>`
    + (r.cabin?.windows ? `<rect x="108" y="${(top + 5).toFixed(1)}" width="34" height="4" fill="${navy}"/>` : '');
  return `<svg class="bt" viewBox="0 0 200 230" aria-hidden="true">
    ${cabin}
    <path d="M104 8 L104 ${boom} L176 ${boom} Z" fill="${cream}"/><path d="M104 8 L104 ${boom} L125 ${boom} Z" fill="${shade}" opacity="0.6"/>
    <path d="M104 ${(boom * 0.55).toFixed(1)} L156 ${boom} L133 ${boom} Z" fill="${panel}"/>
    <path d="M98 26 L98 178 L26 183 Z" fill="${cream}"/>
    <rect x="99.500" y="2" width="4" height="184" fill="${navy}"/>
    <path d="M18 185 L186 181 L172 204 L44 206 Z" fill="${hull}"/><path d="M23 190 L184 186 L182 190 L26 194 Z" fill="${stripe}"/>
    ${you.stripe2 ? `<path d="M28 196 L180 192 L179 194 L29 198 Z" fill="${hex(you.stripe2)}"/>` : ''}
    ${foam}</svg>`;
}

// Short torn dashes for a poster's sea, in one of its own blues.
const dashes = c => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='120' height='34'><g fill='${c}'><path d='M4 5h26l-3 3H2z'/><path d='M58 14h34l-2 3H55z'/><path d='M22 25h22l-3 3H20z'/><path d='M96 28h18l-2 2H94z'/><path d='M78 3h14l-2 2H77z'/></g></svg>`)}")`;

// boot: the #boot element. P: the palette (THREE.Color by role). defaults: query-string overrides
// ({ boat, tws, ai, laps, auto } where given), which win over the remembered picks. onGuide: what
// the Handbook button beside Set sail does (src/hud/handbook.js; G opens it too).
export function createTitle(boot, P, defaults = {}, { onGuide } = {}) {
  const hex = role => '#' + (P[role] ?? P.navy).getHexString();
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const saved = load();
  const pick = {
    boat: defaults.boat ?? (CLASSES.some(c => c.id === saved.boat) ? saved.boat : CLASSES[0].id),
    tws: defaults.tws ?? (BREEZES.some(b => b.tws === saved.tws) ? saved.tws : 12),
    ai: defaults.ai ?? (FLEETS.some(f => f.ai === saved.ai) ? saved.ai : 'medium'),
    laps: defaults.laps ?? (RACES.some(r => r.laps === saved.laps) ? saved.laps : 2),
    auto: defaults.auto ?? (HELP.some(h => h.auto === saved.auto) ? saved.auto : 2),
  };

  // One poster per boat, painted in her venue's own sea and sky over the shared palette.
  const boats = document.createElement('div');
  boats.className = 'posters';
  boats.innerHTML = CLASSES.map(c => {
    const v = venueFor(c.id), land = LAND[v.id] ?? LAND.bay;
    const size = Math.min(6, 20.4 / (c.name.length * 0.535));   // the longest names still fit on one line
    return `<button class="poster" data-boat="${c.id}" aria-label="${c.name}, ${c.type}. ${v.name}">
      <span class="pic">
        <span class="land" style="background-image:url(./assets/horizon/${land.file}.png);height:${land.h}em;background-position:${land.x}em 0"></span>
        <span class="sea"></span>
        <span class="let"><span class="kick">Sail</span><span class="nm" style="font-size:${size.toFixed(2)}em">${c.name}</span></span>
        ${posterBoat(c, hex)}
      </span>
      <span class="band"><span class="vn">${v.name}</span>${v.place ? `<span class="pl">${v.place}</span>` : ''}</span>
    </button>`;
  }).join('');
  const SKY_SEA = { zen: 'sky_zenith', skymid: 'sky_mid', high: 'sky_high', hor: 'sky_horizon',
    haze: 'sea_haze', light: 'sea_light', mid: 'sea_mid', dark: 'sea_dark' };
  for (const el of boats.children) {
    const v = venueFor(el.dataset.boat);
    const ink = role => v.palette[role] ?? hex(role);
    for (const [k, role] of Object.entries(SKY_SEA)) el.style.setProperty(`--${k}`, ink(role));
    el.style.setProperty('--dash', dashes(ink('sea_light')));
  }
  const seg = (label, key, items, val, note) => `<div class="opt"><label>${label}</label><div class="seg" data-key="${key}">
      ${items.map(it => `<button data-v="${it[val]}">${it.name}${it[note] ? `<small>${it[note]}</small>` : ''}</button>`).join('')}
    </div></div>`;
  const opts = document.createElement('div');
  opts.className = 'opts';
  opts.innerHTML = seg('Breeze', 'tws', BREEZES, 'tws', 'note') + seg('Fleet', 'ai', FLEETS, 'ai', '') + seg('Race', 'laps', RACES, 'laps', 'note') + seg('Crew help', 'auto', HELP, 'auto', 'note');
  const about = document.createElement('div');
  about.className = 'about';
  const btn = boot.querySelector('#sail');
  boot.insertBefore(boats, btn);
  boot.insertBefore(about, btn);
  boot.insertBefore(opts, btn);
  const tip = document.createElement('p');
  tip.className = 'tip';
  tip.innerHTML = `${keyCap('←')} ${keyCap('→')} boat · ${keyCap('↑')} ${keyCap('↓')} breeze · ${keyCap('Space')} or ${keyCap('Enter')} to sail · in the race, ${keyCap('P')} pauses and ${keyCap('H')} shows the keys`;
  // Set sail, and the handbook beside it.
  const go = document.createElement('div');
  go.className = 'acts go';
  btn.before(go);
  const guide = document.createElement('button');
  guide.className = 'btn';
  guide.id = 'guideBtn';
  guide.innerHTML = `Handbook${keyCap('G')}`;
  guide.addEventListener('click', () => { guide.blur(); onGuide?.(); });
  go.append(btn, guide);
  go.after(tip);

  function show() {
    for (const el of boats.children) {
      const on = el.dataset.boat === pick.boat;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on);
    }
    const c = CLASSES.find(k => k.id === pick.boat), v = venueFor(pick.boat);
    about.innerHTML = `<p><b>${c.type} · ${c.year}</b> ${c.blurb}</p><p><b>${v.name}</b> ${v.note}</p>`;
    for (const s of opts.querySelectorAll('.seg')) {
      for (const b of s.children) b.classList.toggle('on', b.dataset.v === String(pick[s.dataset.key]));
    }
  }
  show();

  boats.addEventListener('click', e => {
    const el = e.target.closest('.poster');
    if (el) { pick.boat = el.dataset.boat; show(); }
  });
  opts.addEventListener('click', e => {
    const b = e.target.closest('button'), s = e.target.closest('.seg');
    if (!b || !s) return;
    const k = s.dataset.key;
    pick[k] = k === 'ai' ? b.dataset.v : +b.dataset.v;
    show();
  });
  const step = (list, key, val, d) => {
    const i = list.findIndex(x => x[val] === pick[key]);
    pick[key] = list[(i + d + list.length) % list.length][val];
    show();
  };
  const onKey = e => {
    if (boot.classList.contains('gone')) return;   // racing: after "sail again" choose() never ran to take this off
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'ArrowLeft') { step(CLASSES, 'boat', 'id', -1); e.preventDefault(); }
    if (e.code === 'ArrowRight') { step(CLASSES, 'boat', 'id', 1); e.preventDefault(); }
    if (e.code === 'ArrowUp') { step(BREEZES, 'tws', 'tws', 1); e.preventDefault(); }
    if (e.code === 'ArrowDown') { step(BREEZES, 'tws', 'tws', -1); e.preventDefault(); }
  };
  window.addEventListener('keydown', onKey);

  return {
    pick,
    // Resolves with the picks when Set sail is clicked (or Space / Enter pressed).
    choose() {
      return new Promise(resolve => {
        const go = () => {
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('keydown', onGo);
          btn.removeEventListener('click', go);
          save(pick);
          resolve({ ...pick });
        };
        const onGo = e => { if (!e.repeat && ['Space', 'Enter', 'NumpadEnter'].includes(e.code)) { e.preventDefault(); go(); } };
        btn.addEventListener('click', go);
        window.addEventListener('keydown', onGo);
      });
    },
  };
}
