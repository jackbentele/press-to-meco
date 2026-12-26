// The pause card: the race stops behind a navy wash, under a paper card with three choices and
// the keys.
//
//   P or Esc  pause / carry on     R  sail this race again     Q  back to the boats     G  the handbook
//
// main.js owns the clock and the keys; this is only the card. Its buttons call back the same
// way the keys do.

import { HELP } from '../input/controls.js';
import { OTHER_KEYS } from './instruments.js';
import { keyCap, keyTables } from './keys.js';

const CSS = `#pause { position: fixed; inset: 0; z-index: 9; display: none; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--navy) 50%, transparent); font-family: var(--f-text); color: var(--navy); }
#pause.on { display: flex; }
#pause .card { background: var(--paper) var(--grain); padding: 24px 32px 22px; box-shadow: var(--shadow-card);
  max-height: 92vh; overflow-y: auto; scrollbar-color: var(--navy) transparent; }
#pause h2 { margin: 0; font: 800 58px/0.95 var(--f-display); letter-spacing: 0.05em; }
#pause .why { margin: 6px 0 16px; font-size: 16px; min-height: 1.2em; }
#pause .acts { margin-bottom: 18px; }
`;

// onResume, onRestart, onQuit, onGuide: what the four buttons do.
export function createPause({ onResume, onRestart, onQuit, onGuide }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  // H does nothing while paused, so its row is left off here.
  const el = document.createElement('div');
  el.id = 'pause';
  el.innerHTML = `<div class="card">
    <h2>PAUSED</h2>
    <div class="why"></div>
    <div class="acts">
      <button class="btn go" data-act="resume">Carry on${keyCap('P')}</button>
      <button class="btn" data-act="restart">Sail again${keyCap('R')}</button>
      <button class="btn" data-act="quit">Change boat${keyCap('Q')}</button>
      <button class="btn" data-act="guide">Handbook${keyCap('G')}</button>
    </div>
    ${keyTables(HELP, OTHER_KEYS.filter(([k]) => k !== 'H' && k !== 'G'))}
  </div>`;
  document.body.appendChild(el);
  const acts = { resume: onResume, restart: onRestart, quit: onQuit, guide: onGuide };
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) { b.blur(); acts[b.dataset.act]?.(); }
  });

  return {
    get on() { return el.classList.contains('on'); },
    // why: a line under the heading, e.g. what R will do.
    show(why = '') { el.querySelector('.why').textContent = why || 'The wind, the water and the fleet are holding still.'; el.classList.add('on'); },
    hide() { el.classList.remove('on'); },
  };
}
