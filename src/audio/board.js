// The soundboard (sound.html): hear every sound the game makes without sailing a race. The top
// card runs the game's own mixer (soundscape.js) from sliders instead of a boat, so a level or a
// mapping can be judged and tuned here; below it are the race's signals and every clip on its
// own, each with the words it was generated from. Nothing here is loaded by the game.

import { createAudio } from './engine.js';
import { createHorn } from './horn.js';
import { createSoundscape, hullSpeed, VENUE_SOUNDS } from './soundscape.js';
import { CLASSES, classOf } from '../sim/classes.js';
import { VENUES, venueFor } from '../venues.js';
import { keyCap } from '../hud/keys.js';

const audio = createAudio();
const horn = createHorn(audio);
const $ = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const root = document.getElementById('board');

root.append($(`<div id="wake">Click anywhere to turn the sound on.</div>`));
root.append($(`<h1>SOUNDBOARD <span>Press To Meco</span></h1>`));
root.append($(`<p>Every sound is a first draft. Tell Claude which to keep, which to make again (by name) and what's too loud or too quiet.</p>`));
for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, () => { audio.unlock(); document.getElementById('wake').classList.add('gone'); });

// ---- volume ----
const vol = $(`<div class="card"><label>Volume <input type="range" min="0" max="1" step="0.05" value="${audio.volume}"><output></output></label></div>`);
root.append(vol);
vol.append($(`<div class="row"><button id="music" class="btn${audio.musicOn ? ' go' : ''}">Music ${audio.musicOn ? 'on' : 'off'}</button>
  <span>In the game: ${keyCap('V')} sound, ${keyCap('B')} music, ${keyCap('−')} ${keyCap('=')} volume.</span></div>`));
vol.querySelector('#music').addEventListener('click', e => {
  const on = audio.setMusic(!audio.musicOn);
  e.target.classList.toggle('go', on);
  e.target.textContent = `Music ${on ? 'on' : 'off'}`;
});
const volIn = vol.querySelector('input'), volOut = vol.querySelector('output');
const showVol = () => { volOut.textContent = `${Math.round(audio.volume * 100)}%`; };
volIn.addEventListener('input', () => { audio.setMuted(false); audio.setVolume(+volIn.value); showVol(); });
showVol();

// ---- the boat, from sliders ----
root.append($(`<h2>SAIL HER</h2>`));
root.append($(`<p>The game's own mix, driven by hand. Move one slider at a time: each should change what you hear the way it would on the water.</p>`));
const sail = $(`<div class="card two"><div class="ctl"></div><div class="bars"></div></div>`);
root.append(sail);
const ctl = sail.querySelector('.ctl'), bars = sail.querySelector('.bars');

const S = { speed: 60, aws: 14, awa: 30, heel: 12, luff: 0 };
const SLIDERS = [
  ['speed', 'Boat speed', 0, 130, 1, v => `${v}%`],
  ['aws', 'Apparent wind', 0, 35, 0.5, v => `${v} kn`],
  ['awa', 'Wind angle', -180, 180, 1, v => `${Math.abs(v)}° ${v >= 0 ? 'stbd' : 'port'}`],
  ['heel', 'Heel', 0, 35, 1, v => `${v}°`],
  ['luff', 'Luffing', 0, 1, 0.05, v => `${Math.round(v * 100)}%`],
];
const inputs = {};
for (const [key, name, min, max, step, fmt] of SLIDERS) {
  const el = $(`<label>${name} <input type="range" min="${min}" max="${max}" step="${step}" value="${S[key]}"><output></output></label>`);
  const input = el.querySelector('input'), out = el.querySelector('output');
  const show = () => { out.textContent = fmt(+input.value); };
  input.addEventListener('input', () => { S[key] = +input.value; show(); });
  inputs[key] = { input, show };
  show();
  ctl.append(el);
}
const setSlider = (key, v) => { S[key] = v; inputs[key].input.value = v; inputs[key].show(); };

const pickers = $(`<div class="row">
  <select id="cls">${CLASSES.map(c => `<option value="${c.id}">${c.name} (${c.type})</option>`).join('')}</select>
  <select id="venue">${Object.values(VENUES).map(v => `<option value="${v.id}">${v.name}</option>`).join('')}</select>
  <button id="run" class="btn go">Sailing</button>
</div>`);
ctl.append(pickers);
const acts = $(`<div class="row">
  <button class="btn" data-act="tack">Tack</button><button class="btn" data-act="gybe">Gybe</button>
  <button class="btn" data-act="hoist">Spinnaker up</button><button class="btn" data-act="drop">Spinnaker down</button>
  <button class="btn" data-act="slam">Wave on the bow</button>
  <button class="btn" data-act="in">Sheet in (hold)</button><button class="btn" data-act="out">Ease (hold)</button>
  <button class="btn" data-act="flog">Flog the sails (hold)</button>
  <button class="btn" data-act="far">This venue's far-off sounds</button>
</div>`);
ctl.append(acts);

// A stand-in for the sim's boat and its view, shaped as soundscape.update() reads them.
const boat = { bsp: 0, aws: 0, awa: 0, twa: 0, heel: 0, main: 0.5, jib: 0.5, mainSide: -1, jibCross: 1, kite: 0, kiteTarget: 0 };
const view = { main: { luff: 0, flog: 0 }, jib: { luff: 0, flog: 0 } };
const held = { in: false, out: false, flog: false };
let cls = classOf(CLASSES[0].id), venue = venueFor(cls.id), sound = null, running = true;

function rebuild() {
  sound?.stop();
  sound = createSoundscape(audio, { cls, venue, horn });
  document.getElementById('venue').value = venue.id;
}
document.getElementById('cls').addEventListener('change', e => { cls = classOf(e.target.value); venue = venueFor(cls.id); rebuild(); });
document.getElementById('venue').addEventListener('change', e => { venue = VENUES[e.target.value]; rebuild(); });
document.getElementById('run').addEventListener('click', e => {
  running = !running;
  e.target.classList.toggle('go', running);
  e.target.textContent = running ? 'Sailing' : 'Stopped';
  audio.pause(!running);
});
rebuild();

acts.addEventListener('click', e => {
  const act = e.target.dataset.act;
  if (act === 'tack' || act === 'gybe') {
    const side = S.awa >= 0 ? 1 : -1, off = act === 'tack' ? Math.min(Math.abs(S.awa), 60) : Math.max(Math.abs(S.awa), 150);
    setSlider('awa', -side * off);
    boat.awa = S.awa;                    // the wind is across before the sails are
    boat.mainSide = -boat.mainSide;
    boat.jibCross = 0;
  }
  if (act === 'hoist') boat.kiteTarget = 1;
  if (act === 'drop') boat.kiteTarget = 0;
  if (act === 'slam') sound.slam(0.4 + S.aws / 35);   // the heavy thump, at most one every 7 to 12 s
  if (act === 'far') (VENUE_SOUNDS[venue.id] ?? []).concat([{ name: 'gull_1', gain: 0.16 }, { name: 'gull_2', gain: 0.2 }])
    .forEach((s, i) => audio.play(s.name, { gain: s.gain, at: i * 3.2, pan: i % 2 ? 0.5 : -0.5 }));
});
for (const key of Object.keys(held)) {
  const b = acts.querySelector(`[data-act=${key}]`);
  b.addEventListener('pointerdown', () => { held[key] = true; b.classList.add('go'); });
  for (const ev of ['pointerup', 'pointerleave']) b.addEventListener(ev, () => { held[key] = false; b.classList.remove('go'); });
}

const BARS = ['sea', 'hullSlow', 'hullFast', 'luff', 'flog', 'rig', 'load', 'slam'];
for (const k of BARS) bars.append($(`<div>${k}<i><b data-k="${k}"></b></i></div>`));
bars.append($(`<p style="font-size:12px">What the mixer is asking for right now. load and slam aren't levels: they set how often she creaks and takes a wave.</p>`));

let then = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - then) / 1000);
  then = now;
  boat.bsp = hullSpeed(cls) * S.speed / 100;
  boat.aws = S.aws; boat.awa = boat.twa = S.awa;
  boat.heel = S.heel * (S.awa >= 0 ? -1 : 1);
  boat.trim = 1 - 0.3 * S.luff;          // here a luffing sail always costs speed
  if (held.in) boat.jib = Math.max(0, boat.jib - 0.2 * dt);
  else if (held.out) boat.jib = Math.min(1, boat.jib + 0.2 * dt);
  else boat.jib += (0.5 - boat.jib) * Math.min(1, dt * 0.02);   // drifts back, too slowly to hear
  if (boat.jibCross < 1) boat.jibCross = Math.min(1, boat.jibCross + dt / 2.5);
  if (boat.kite < boat.kiteTarget) boat.kite = Math.min(1, boat.kite + dt / 3);
  else if (boat.kite > boat.kiteTarget) boat.kite = Math.max(0, boat.kite - dt / 2);
  const crossing = boat.jibCross < 1 ? Math.sin(boat.jibCross * Math.PI) : 0;
  view.main.luff = view.jib.luff = S.luff;
  view.main.flog = view.jib.flog = Math.max(held.flog ? 1 : 0, crossing);
  sound.update(dt, boat, view, running);
  const m = sound.mix;
  if (m) for (const k of BARS) bars.querySelector(`[data-k=${k}]`).style.width = `${Math.min(100, m[k] * 100)}%`;
}
requestAnimationFrame(frame);

// ---- the race's signals ----
root.append($(`<h2>THE RACE</h2>`));
const race = $(`<div class="card"><div class="row">
  <button class="btn" data-e="warn">Warning horn</button><button class="btn" data-e="long">Long horn</button>
  <button class="btn" data-e="gun">Start: gun and horn</button><button class="btn" data-e="synthgun">The old synthesized gun</button>
  <button class="btn" data-e="recall">Recall horn</button>
</div><div class="row">
  <button class="btn" data-e="start">Cross the start line (music in)</button>
  <button class="btn" data-e="round">Round a mark</button><button class="btn" data-e="penalty">Your penalty</button>
  <button class="btn" data-e="other">A penalty nearby</button><button class="btn" data-e="done">Penalty cleared</button>
  <button class="btn" data-e="missed">Missed a mark</button><button class="btn" data-e="finish">Finish</button>
</div></div>`);
root.append(race);
const EVENTS = {
  warn: () => sound.event({ type: 'signal', horns: 1 }),
  long: () => sound.event({ type: 'signal', horns: 1, long: true }),
  gun: () => sound.event({ type: 'signal', horns: 1, gun: true }),
  synthgun: () => horn.synthGun(),
  recall: () => sound.event({ type: 'recall' }),
  start: () => sound.event({ type: 'start', id: 0 }),
  round: () => sound.event({ type: 'round', id: 0 }),
  penalty: () => sound.event({ type: 'penalty', id: 0, reason: 'foul', other: 2 }),
  other: () => sound.event({ type: 'penalty', id: 3, reason: 'foul', other: 4 }, 0.7),
  done: () => sound.event({ type: 'penaltyDone', id: 0 }),
  missed: () => sound.event({ type: 'missed', id: 0 }),
  finish: () => sound.event({ type: 'finish', id: 0 }),
};
race.addEventListener('click', e => EVENTS[e.target.dataset.e]?.());

// ---- every clip ----
root.append($(`<h2>EVERY CLIP</h2>`));
root.append($(`<p>Each file on its own, at the level its trim gives it. Loops play until you stop them.</p>`));
const list = $(`<div class="card"><table></table></div>`);
root.append(list);
const playing = new Map();   // name → a loop or music handle
fetch('./assets/audio/sounds.json').then(r => r.json()).then(({ sounds }) => {
  const table = list.querySelector('table');
  let group = null;
  for (const [name, s] of Object.entries(sounds)) {
    if (s.group !== group) { group = s.group; table.append($(`<tr><td colspan="4" style="border:0;padding-top:16px"><b>${group.toUpperCase()}</b></td></tr>`)); }
    table.append($(`<tr><td><button class="btn" data-name="${name}" data-kind="${s.kind}">Play</button></td><td class="name">${name}</td>
      <td class="meta">${s.kind} · ${s.seconds} s · ×${s.trim ?? 1}</td><td class="prompt">${s.note ? `<em>${s.note}</em> ` : ''}${s.prompt}</td></tr>`));
  }
  table.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { name, kind } = b.dataset;
    if (kind === 'shot') { audio.play(name, { gain: 0.8 }); return; }
    if (playing.has(name)) { playing.get(name).stop(0.3); playing.delete(name); b.classList.remove('go'); b.textContent = 'Play'; return; }
    const h = kind === 'loop' ? audio.loop(name, { bus: 'ui' }) : audio.music(name, { gain: 0.8 });
    if (kind === 'loop') h.set(0.6);
    playing.set(name, h);
    b.classList.add('go');
    b.textContent = 'Stop';
  });
});
