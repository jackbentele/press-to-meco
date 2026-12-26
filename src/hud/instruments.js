// The instrument band: B&G-style numbers printed as the poster's lettering (one flat navy band on
// the frame's bottom edge, cream condensed numerals, mustard labels; style/ui.css has the inks and
// faces), a wind dial, and trim gauges for the main and jib that say what the telltales say.
// Everything reads straight off the sim's boat and helm (the fields listed in the P1 notes);
// nothing is computed here except formatting. The DOM updates at 10 Hz, not every frame.
//
//   H  the keys card     I  hide or show the panel
//
// The readouts carry the keys that change them, as small key caps: Z by the helm mode, T by who
// trims, and the sheet keys at the IN and EASED ends of each gauge you trim yourself.
// When a sail luffs or stalls, the key that cures it follows the warning.
//
// The gold marks on the wind dial's rim are the target angles: the best upwind and downwind
// VMG angles for this boat in this much wind, either side. Put the wind arrow on a mark and
// she is on her best angle.

import { NO_GO, bestVmg } from '../sim/polar.js';
import { HELP } from '../input/controls.js';
import { keyTables, smallCap } from './keys.js';

const CSS = `#hud { position: fixed; left: 50%; bottom: var(--frame); width: max-content; transform: translateX(-50%); transform-origin: 50% 100%;
  display: flex; align-items: stretch; z-index: 6; pointer-events: none; font-family: var(--f-text);
  background: var(--navy) var(--grain-light); color: var(--cream); }
#hud.off { display: none; }
#hud .panel { position: relative; padding: 11px 20px 12px; display: flex; align-items: center; }
#hud .panel + .panel::before { content: ''; position: absolute; left: 0; top: 14px; bottom: 14px; width: 1px; background: var(--rule-paper); }
#hud .grid { display: grid; grid-template-columns: repeat(4, 110px); gap: 9px 12px; }
#hud .cell { display: flex; flex-direction: column; }
#hud label { font-size: 12px; font-weight: 600; letter-spacing: 0.18em; color: var(--mustard); white-space: nowrap; }
#hud b { font: 800 34px/1 var(--f-display); letter-spacing: 0.01em; margin-top: 3px; white-space: nowrap; }
#hud b small { font: 600 12px var(--f-text); letter-spacing: 0.08em; margin-left: 4px; opacity: 0.9; }
#hud .big b { font-size: 46px; }
#hud .trim { width: 308px; flex-direction: column; align-items: stretch; justify-content: center; gap: 9px; font-size: 13px; font-weight: 500; letter-spacing: 0.08em; }
#hud .trim .head { display: flex; justify-content: space-between; gap: 8px; white-space: nowrap; color: var(--mustard); letter-spacing: 0.18em; font-size: 12px; font-weight: 600; }
#hud .gauge .row { display: flex; justify-content: space-between; align-items: center; min-height: 19px; margin-bottom: 6px; }
#hud .gauge .bar { position: relative; height: 10px; background: color-mix(in srgb, var(--cream) 24%, var(--navy)); }
#hud .gauge .now { position: absolute; top: -5px; width: 6px; height: 20px; background: var(--cream); transform: translateX(-3px); }
#hud .gauge .ideal { position: absolute; top: -7px; width: 4px; height: 24px; background: var(--mustard); transform: translateX(-2px); }
#hud .gauge .ends { display: flex; justify-content: space-between; font-size: 11px; color: color-mix(in srgb, var(--cream) 82%, var(--navy)); margin-top: 6px; }
#hud .key { margin: 0 5px; }
#hud .ends .key { color: var(--cream); } #hud .ends span:first-child .key, #hud .head span:first-child .key { margin-left: 0; }
#hud .tell .key, #hud .ends span:last-child .key, #hud .head > span:last-child .key { margin-right: 0; }
#hud .gauge.auto .ends .key { display: none; }
#hud label.dirty { color: var(--warn); }
#hud .tell-ok { color: var(--ok); } #hud .tell-luff { color: var(--mustard); } #hud .tell-stall, #hud .tell-flap { color: var(--warn); }
#hud svg { display: block; }
#keys { position: fixed; right: calc(var(--frame) + 12px); bottom: 14px; transform-origin: 100% 100%; z-index: 7; display: none; padding: 16px 20px 14px;
  font: 15px var(--f-text); background: var(--paper) var(--grain); color: var(--navy); box-shadow: var(--shadow-card); }
#keys.on { display: block; }
#keys h3 { margin: 0 0 9px; font: 800 24px/1 var(--f-display); letter-spacing: 0.07em; }
`;

// noGo: pointing inside the no-go zone, where no trim drives the boat, so the gauges say so
// instead of STREAMING.
// The keys that aren't sailing keys (those are controls.js HELP), for the keys card and the
// pause card.
export const OTHER_KEYS = [['C or 1–4', 'camera: chase · orbit · top-down · onboard'], ['drag · scroll', 'orbit and zoom'],
  ['L', 'laylines on / off'], ['M', 'map on / off'], ['Tab', 'leaderboard on / off'],
  ['P or Esc', 'pause'], ['R', 'sail again'], ['Q', 'change boat (when paused or finished)'],
  ['I', 'instruments on / off'], ['V', 'sound on / off'], ['B', 'music on / off'], ['− =', 'volume down / up'], ['F', 'full screen on / off'], ['G', 'race handbook'], ['H', 'this card']];

const TELL = { ok: 'STREAMING', luff: 'LUFFING · TRIM IN', stall: 'STALLED · EASE', flap: 'FLAPPING', noGo: 'HEAD TO WIND', run: 'RUNNING', spill: 'DEPOWERED', wait: 'EASED FOR THE GUN' };
const TELL_CLASS = { noGo: 'luff', run: 'ok', spill: 'ok', wait: 'ok' };
// Who trims, by the helm's auto mode (sim/helm.js AUTO_NAMES), in the start screen's words. The last
// is a mode only tests and tools set.
const TRIMS = ['YOU TRIM BOTH', 'YOU TRIM MAIN', 'CREW TRIMS', 'PERFECT TRIM'];
const EASED = 0.985;   // a sheet this far out has nothing left to ease

function dialSvg() {
  const ticks = [];
  for (let k = 0; k < 12; k++) {
    const a = (k * 30 * Math.PI) / 180, r0 = k % 3 === 0 ? 44 : 48;
    ticks.push(`<line x1="${60 + Math.sin(a) * r0}" y1="${60 - Math.cos(a) * r0}" x2="${60 + Math.sin(a) * 52}" y2="${60 - Math.cos(a) * 52}" stroke="var(--cream)" stroke-width="${k % 3 === 0 ? 2 : 1}"/>`);
  }
  return `<svg width="138" height="138" viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="54" fill="none" stroke="var(--cream)" stroke-width="1.5"/>
    <path d="M 40 20 A 44 44 0 0 1 80 20" stroke="var(--vermilion)" stroke-width="5" fill="none"/>
    ${ticks.join('')}
    ${[0, 1, 2, 3].map(k => `<line id="i-tg${k}" x1="60" y1="2" x2="60" y2="13" stroke="var(--mustard)" stroke-width="3.5"/>`).join('')}
    <path d="M60 32 C 67 44, 67 70, 64 88 L 56 88 C 53 70, 53 44, 60 32 Z" fill="var(--cream)"/>
    <g id="i-tw"><path d="M60 8 L 66 22 L 60 18 L 54 22 Z" fill="var(--mustard)"/><line x1="60" y1="18" x2="60" y2="30" stroke="var(--mustard)" stroke-width="3"/></g>
    <g id="i-aw"><path d="M60 14 L 64 24 L 60 21 L 56 24 Z" fill="var(--cream)"/></g>
  </svg>`;
}

function gauge(id, label, keyIn, keyOut) {
  return `<div class="gauge" id="${id}">
    <div class="row"><span class="name">${label}</span><span class="tell"></span></div>
    <div class="bar"><div class="ideal"></div><div class="now"></div></div>
    <div class="ends"><span>${smallCap(keyIn)}IN</span><span>EASED${smallCap(keyOut)}</span></div>
  </div>`;
}

export function createInstruments() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const hud = document.createElement('div');
  hud.id = 'hud';
  const cell = (id, label, unit = '', big = false) =>
    `<div class="cell${big ? ' big' : ''}"><label id="${id}L">${label}</label><b id="${id}">–<small>${unit}</small></b></div>`;
  hud.innerHTML = `
    <div class="panel">${dialSvg()}</div>
    <div class="panel"><div class="grid">
      ${cell('i-bsp', 'BOAT SPEED', 'kn', true)}${cell('i-pct', 'TARGET', '%', true)}${cell('i-vmg', 'VMG', 'kn', true)}${cell('i-tws', 'TWS', 'kn', true)}
      ${cell('i-twa', 'TWA')}${cell('i-awa', 'AWA')}${cell('i-hdg', 'HEADING')}${cell('i-heel', 'HEEL')}
    </div></div>
    <div class="panel trim">
      <div class="head"><span>${smallCap('Z', ' id="i-helmK"')}<span id="i-helm">MANUAL</span></span><span id="i-autoW"><span id="i-auto">YOU TRIM BOTH</span>${smallCap('T')}</span></div>
      ${gauge('g-main', 'MAIN', '↑', '↓')}${gauge('g-jib', 'JIB', 'W', 'S')}
    </div>`;
  document.body.appendChild(hud);

  const keys = document.createElement('div');
  keys.id = 'keys';
  // Sailing keys, then the rest in two columns: a low, wide card that leaves the race panel and
  // most of the water in sight while it is up.
  const half = Math.ceil(OTHER_KEYS.length / 2);
  keys.innerHTML = `<h3>KEYS</h3>${keyTables(HELP, OTHER_KEYS.slice(0, half), OTHER_KEYS.slice(half))}`;
  document.body.appendChild(keys);

  // A window narrower than the band scales it down instead of cutting off its ends, and a short
  // one keeps it to a fifth of the height, so the boat always has the water above it. The keys
  // card sits above it and the key strip rather than over them.
  const fit = () => {
    const k = Math.min(1, (window.innerWidth - 34) / hud.offsetWidth, window.innerHeight * 0.205 / (hud.offsetHeight || 1));
    hud.style.transform = `translateX(-50%) scale(${k})`;
    const above = hud.offsetWidth ? Math.round(9 + hud.offsetHeight * k + 74) : 14;
    keys.style.bottom = `${above}px`;
    // The card itself, when it is up: scaled to stay inside the window, under the race panel.
    const kk = keys.offsetWidth ? Math.min(1, (window.innerWidth - 42) / keys.offsetWidth, (window.innerHeight - above - 110) / keys.offsetHeight) : 1;
    keys.style.transform = `scale(${Math.max(0.5, kk)})`;
  };
  window.addEventListener('resize', fit);
  fit();

  const $ = id => document.getElementById(id);
  const num = (id, v, unit, digits = 1) => { $(id).innerHTML = `${v.toFixed(digits)}<small>${unit}</small>`; };
  const gaugeSet = (id, name, sheet, st, auto, noGo, keys, pressed = false, held = false) => {
    const g = $(id);
    g.classList.toggle('auto', auto);
    g.querySelector('.name').textContent = name + (auto ? ' · CREW' : '');
    g.querySelector('.now').style.left = `${(sheet * 100).toFixed(1)}%`;
    g.querySelector('.ideal').style.left = `${((st?.sheetIdeal ?? sheet) * 100).toFixed(1)}%`;
    const t = g.querySelector('.tell');
    let tell = noGo ? 'noGo' : st?.tell ?? 'ok';
    // On a dead run a sail is stalled however far it's eased. Once the sheet is right out there's
    // nothing left to do about it, so it isn't trouble.
    if (tell === 'stall' && sheet >= EASED) tell = 'run';
    // A sail the crew trims only luffs or flaps because they've eased it to keep her on her feet
    // in a breeze (boat.js bestSheets): that is their doing, not a fault to cure.
    if ((tell === 'luff' || tell === 'flap') && auto && pressed) tell = 'spill';
    // Before the gun the crew ease her so as not to be over early (regatta.js holdForGun).
    if (held && auto && !noGo) tell = 'wait';
    // the key that cures it, when the sheet is yours
    const cure = auto ? '' : tell === 'luff' ? keys[0] : tell === 'stall' ? keys[1] : '';
    const html = TELL[tell] + (cure ? smallCap(cure) : '');
    if (t.dataset.h !== html) { t.innerHTML = html; t.dataset.h = html; }
    t.className = `tell tell-${TELL_CLASS[tell] ?? tell}`;
  };

  let since = 1;
  return {
    // b: your boat (world.boats[0]); h: its helm (world.helms[0]). dirty: the share of the clear
    // breeze another boat's sails are taking from you (0..1).
    update(dt, b, h, dirty = 0) {
      since += dt;
      if (since < 0.1 || hud.classList.contains('off')) return;
      since = 0;
      if (b.tws === undefined) return;             // before the first sim step
      num('i-bsp', b.bsp, 'kn');
      num('i-pct', Math.min(199, (b.pct ?? 0) * 100), '%', 0);
      num('i-vmg', Math.abs(b.vmg ?? 0), 'kn');      // positive both ways, as on real instruments
      num('i-tws', b.tws, 'kn');
      const twsL = $('i-twsL');
      twsL.textContent = dirty > 0.04 ? `DIRTY −${Math.round(dirty * 100)}%` : 'TWS';
      twsL.classList.toggle('dirty', dirty > 0.04);
      $('i-twa').innerHTML = `${Math.abs(b.twa).toFixed(0)}°<small>${b.twa >= 0 ? 'S' : 'P'}</small>`;   // starboard / port tack
      $('i-awa').innerHTML = `${Math.abs(b.awa).toFixed(0)}°`;
      $('i-hdg').innerHTML = `${Math.round(b.hdg) % 360}°`;
      $('i-heel').innerHTML = `${Math.abs(b.heel).toFixed(0)}°`;
      $('i-tw').setAttribute('transform', `rotate(${b.twa.toFixed(1)} 60 60)`);
      $('i-aw').setAttribute('transform', `rotate(${b.awa.toFixed(1)} 60 60)`);
      const helm = h.mode === 'hold' ? `HOLD ${Math.abs(h.holdTwa).toFixed(0)}°` : h.mode === 'tack' ? (h.kind === 'gybe' ? 'GYBING' : 'TACKING') : h.steady ? 'STEERING' : 'MANUAL';
      // The target marks: best VMG up and down, both sides, for this wind.
      const up = bestVmg(b.tws, true, b.C).twa, down = bestVmg(b.tws, false, b.C).twa;
      [up, -up, down, -down].forEach((a, k) => $(`i-tg${k}`).setAttribute('transform', `rotate(${a.toFixed(1)} 60 60)`));
      const noGo = Math.abs(b.twa) <= NO_GO;
      const irons = noGo && b.bsp < 2 && h.mode !== 'tack';   // stopped head to wind, and no tack under way
      $('i-helm').textContent = b.roundingUp ? 'ROUNDING UP · EASE' : irons ? 'IN IRONS · BEAR AWAY' : helm;
      const warn = b.roundingUp || irons ? 'none' : '';   // a warning takes the whole row
      $('i-helmK').style.display = warn;
      $('i-autoW').style.display = warn;
      $('i-auto').textContent = TRIMS[h.auto];
      const pressed = Math.abs(b.heel ?? 0) > 14;   // heeled enough that the crew is spilling wind
      gaugeSet('g-main', 'MAIN', b.main, b.ms, h.auto >= 2, noGo, ['↑', '↓'], pressed, (b.inHand ?? 0) > 0.5);
      gaugeSet('g-jib', b.kite > 0.5 ? 'KITE' : 'JIB', b.jib, b.js, h.auto >= 1, noGo, ['W', 'S'], pressed);
    },
    // KeyI and KeyH from the fleet's unused presses
    handle(presses) {
      if (presses.has('KeyI')) { hud.classList.toggle('off'); fit(); }
      if (presses.has('KeyH')) { keys.classList.toggle('on'); fit(); }
    },
  };
}
