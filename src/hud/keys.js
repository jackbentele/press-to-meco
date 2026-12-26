// The key strip: the few keys this race asks of you, drawn as key caps in one row above the
// instruments. It only lists what the chosen crew help leaves to you (no sheet keys while the
// crew trims), a cap lights while its key is down, and Space reads TACK or GYBE for the point
// of sail you are on.
//
// It is loud for the start and the first stretch of the race, then turns to a dim
// navy band. It comes
// back for a few seconds when the keys change (T or Z), and whenever one key is the answer to
// the trouble you are in (stopped head to wind, rounding up): that group pulses and says what
// to do. Every other key is on the H card and the pause card.

import { KEYS } from '../input/controls.js';
import { NO_GO } from '../sim/polar.js';

const CSS = `#keystrip { position: fixed; left: 50%; bottom: 168px; transform: translateX(-50%); transform-origin: 50% 100%; z-index: 5;
  display: flex; gap: 22px; align-items: center; padding: 9px 14px 10px; white-space: nowrap; pointer-events: none;
  font: 600 14px var(--f-text); letter-spacing: 0.12em; color: var(--navy);
  background-color: var(--paper); background-image: var(--grain); transition: opacity 1.2s, background-color 1.2s, color 1.2s; }
#keystrip.quiet { background-color: var(--navy); background-image: var(--grain-light); color: var(--cream); opacity: 0.75; }
#keystrip.gone { display: none; }
#keystrip .grp { display: flex; align-items: center; gap: 5px; padding: 3px 5px; }
#keystrip em { font-style: normal; margin-left: 5px; }
#keystrip .grp.ask { background-color: var(--mustard); color: var(--navy); animation: keyask 0.9s ease-in-out infinite alternate; }
@keyframes keyask { from { background-color: var(--mustard); } to { background-color: color-mix(in srgb, var(--mustard) 40%, var(--paper)); } }
`;

// Every key named on screen is drawn by these (style/ui.css .key).
export const keyCap = (text, attrs = '') => `<kbd class="key"${attrs}>${text}</kbd>`;
export const smallCap = (text, attrs = '') => `<kbd class="key sm"${attrs}>${text}</kbd>`;
export const bigCap = (text, attrs = '') => `<kbd class="key lg"${attrs}>${text}</kbd>`;
// A key table's first column ('W S', 'P or Esc'): its keys as caps, its other words as they are.
const keyCaps = keys => keys.split(' ').map(w => (['or', '·', 'drag', 'scroll'].includes(w) ? w : keyCap(w))).join(' ');
// lists: [[keys, what they do], ...] each, side by side.
export const keyTables = (...lists) => `<div class="keytables">${lists.map(list =>
  `<table>${list.map(([k, v]) => `<tr><td>${keyCaps(k)}</td><td>${v}</td></tr>`).join('')}</table>`).join('')}</div>`;

const WAKE = 8;   // s the strip stays loud after the keys change

export function createKeyStrip({ quietAfter = 40 } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.id = 'keystrip';
  document.body.appendChild(el);
  const hudEl = document.getElementById('hud');

  // Just above the instrument panel, whatever size the window has scaled that to.
  const place = () => {
    const r = hudEl?.getBoundingClientRect();
    el.style.bottom = `${r && r.height ? Math.round(window.innerHeight - r.top + 14) : 14}px`;
    const k = Math.min(1, (window.innerWidth - 16) / (el.offsetWidth || 1), Math.max(0.7, window.innerHeight / 820));   // smaller in a short window, as the band is
    el.style.transform = `translateX(-50%) scale(${k})`;
  };
  window.addEventListener('resize', place);

  const cap = (code, text) => bigCap(text, ` data-code="${code}"`);
  const grp = (name, caps, label) => `<span class="grp" data-g="${name}">${caps}<em>${label}</em></span>`;
  let auto = null, steady = null, labels = {};
  const build = () => {
    const g = [grp('steer', cap(KEYS.left, '←') + cap(KEYS.right, '→'), ''), grp('tack', cap(KEYS.tack, 'SPACE'), '')];
    if (auto < 2) g.push(grp('main', cap(KEYS.mainIn, '↑') + cap(KEYS.mainOut, '↓'), ''));
    if (auto < 1) g.push(grp('jib', cap(KEYS.jibIn, 'W') + cap(KEYS.jibOut, 'S'), ''));
    g.push(grp('pause', cap('KeyP', 'P'), 'PAUSE'), grp('guide', cap('KeyG', 'G'), 'HANDBOOK'), grp('help', cap('KeyH', 'H'), 'ALL KEYS'));
    el.innerHTML = g.join('');
    labels = {};
  };
  const label = (name, text, ask = false) => {
    const g = el.querySelector(`[data-g="${name}"]`);
    if (!g || labels[name] === text + ask) return;
    labels[name] = text + ask;
    g.querySelector('em').textContent = text;
    g.classList.toggle('ask', ask);
  };

  // A cap goes down with its key.
  const light = on => e => {
    for (const c of el.querySelectorAll(`[data-code="${e.code}"]`)) c.classList.toggle('down', on);
  };
  window.addEventListener('keydown', light(true));
  window.addEventListener('keyup', light(false));
  window.addEventListener('blur', () => { for (const c of el.querySelectorAll('.down')) c.classList.remove('down'); });

  let since = 1, awake = WAKE;
  return {
    // b: your boat; h: its helm; toGun: seconds to the start gun (negative once racing);
    // finished: you have crossed the finish line (its card has the keys from there).
    update(dt, b, h, { toGun, finished }) {
      since += dt;
      if (since < 0.1) return;
      awake = Math.max(0, awake - since);
      since = 0;
      const off = finished || !!hudEl?.classList.contains('off');
      el.classList.toggle('gone', off);
      if (off || b.tws === undefined) return;
      if (h.auto !== auto || h.steady !== steady) {
        if (auto !== null) awake = WAKE;
        auto = h.auto;
        steady = h.steady;
        build();
      }

      // The one key that answers the trouble you are in, if you are in any.
      const irons = Math.abs(b.twa) <= NO_GO && b.bsp < 2 && h.mode !== 'tack';
      const overpowered = !!b.roundingUp && auto < 2;
      label('steer', irons ? 'BEAR AWAY' : steady ? 'STEER, LET GO TO HOLD' : 'STEER', irons);
      label('tack', Math.abs(b.twa) > 100 ? 'GYBE' : 'TACK');
      label('main', overpowered ? 'EASE THE MAIN ↓' : 'MAIN IN / EASE', overpowered);
      label('jib', b.kite > 0.5 ? 'KITE IN / EASE' : 'JIB IN / EASE');
      el.classList.toggle('quiet', toGun < -quietAfter && awake <= 0 && !irons && !overpowered);
      place();
    },
  };
}
