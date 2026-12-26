// The race handbook: the rules of the race as this game sails them, printed on a paper card over
// the start screen or the paused race. Eight short chapters down a navy rail:
//
//   In brief · The race · The start · Right of way · Penalties · Tactics · The rivals · Step by step
//
//   G  open / close     ← →  chapter     1–8  jump to one     ↑ ↓  scroll     Esc  close
//
// Everything it says is read from the sim where it can be (the start signals, the penalty time,
// each boat's best angles, the rival crews' numbers by fleet), so retuning the game retunes the
// book. What it states from measurement is TURN_COST and TACK_COST below, which
// tests/handbook.test.js sails again. The rest is prose about src/sim/rules.js, race.js and ai.js:
// change those and this wants reading again.
//
// While it is open it takes every key (the race and the start screen get none), and main.js
// pauses the race under it.

import { CLASSES } from '../sim/classes.js';
import { bestVmg } from '../sim/polar.js';
import { PENALTY_TIME, SIGNALS } from '../sim/race.js';
import { CREWS } from '../sim/regatta.js';
import { skillParams, CENTRE } from '../sim/ai.js';
import { keyCap } from './keys.js';

// Seconds a 360° penalty turn costs against sailing on, and a tack against not tacking: the
// range over 8, 12 and 16 kn, upwind and down, either way round, in a steady breeze with the crew
// trimming (measured 2026-12-26; the test allows a little either side).
export const TURN_COST = { small: [16, 25], cup: [26, 35] };
export const TACK_COST = { small: [1, 1.5], cup: [2.8, 3.2] };

const RAD = Math.PI / 180;
const wrap180 = a => ((a + 180) % 360 + 360) % 360 - 180;

// What the race prints on screen, quoted the way it prints it: a vermilion banner, a mustard one,
// or a paper toast.
const say = (text, kind = 'toast') => `<span class="say ${kind}">${text}</span>`;
const key = k => keyCap(k);

// ---------------------------------------------------------------------------------------------
// Diagrams. The wind blows down the page in all of them.

// A boat from above: hdg is degrees clockwise from straight upwind, and her boom lies to leeward,
// eased as she bears away.
function boat(x, y, hdg, ink, s = 1) {
  const twa = wrap180(-hdg), lee = twa >= 0 ? -1 : 1;
  const a = Math.max(9, Math.min(78, (Math.abs(twa) - 28) * 0.62)) * RAD;
  const dx = lee * Math.sin(a), dy = Math.cos(a);
  const ex = dx * 20, ey = -6 + dy * 20;
  const cx = dx * 10 + lee * dy * 3.5, cy = -6 + dy * 10 - Math.sin(a) * 3.5;
  const sail = `M0 -6 Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  return `<g transform="translate(${x} ${y}) rotate(${hdg}) scale(${s})">
    <path d="M0 -17 C7 -8 7 7 4.500 15 L-4.500 15 C-7 7 -7 -8 0 -17Z" fill="${ink}"/>
    <path d="${sail}" stroke="${ink}" stroke-width="5.500" fill="none" stroke-linecap="round"/>
    <path d="${sail}" stroke="var(--paper)" stroke-width="2.600" fill="none" stroke-linecap="round"/></g>`;
}
// The water ahead of her, dashed.
function track(x, y, hdg, len, ink, from = 20) {
  const sx = Math.sin(hdg * RAD), sy = -Math.cos(hdg * RAD);
  return `<line x1="${(x + sx * from).toFixed(1)}" y1="${(y + sy * from).toFixed(1)}" x2="${(x + sx * (from + len)).toFixed(1)}" y2="${(y + sy * (from + len)).toFixed(1)}"
    stroke="${ink}" stroke-width="2" stroke-dasharray="5 5" opacity="0.75"/>`;
}
const wind = (x, y, ink = 'var(--navy)') => `<path transform="translate(${x} ${y})" d="M-2.500 0h5v13h5.500l-8 12-8-12h5.500z" fill="var(--mustard)"/>
  <text x="${x + 13}" y="${y + 13}" class="lb" fill="${ink}">WIND</text>`;
const label = (x, y, text, ink = 'var(--navy)', anchor = 'middle') => `<text x="${x}" y="${y}" class="lb" fill="${ink}" text-anchor="${anchor}">${text}</text>`;
const NAVY = 'var(--navy)', RED = 'var(--vermilion)';

const tile = (inner, title, rule, body) => `<figure class="tile">
  <svg viewBox="0 0 240 158" role="img" aria-label="${title}">${wind(20, 8)}${inner}</svg>
  <figcaption><h4>${title}<small>RULE ${rule}</small></h4><p>${body}</p></figcaption></figure>`;

function rightOfWayTiles() {
  const B = 1.3, F = 27;   // the boats' scale in a tile, and where their dashed tracks begin
  const b = (x, y, hdg, ink) => boat(x, y, hdg, ink, B);
  const tr = (x, y, hdg, len, ink) => track(x, y, hdg, len, ink, F);
  return [
    tile(b(178, 112, -45, NAVY) + tr(178, 112, -45, 42, NAVY) + b(62, 112, 45, RED) + tr(62, 112, 45, 42, RED)
      + label(178, 150, 'STARBOARD') + label(62, 150, 'PORT', RED),
      'Opposite tacks', 10, 'Port keeps clear of starboard. Your tack is the letter after TWA: S or P.'),
    tile(b(96, 110, -45, NAVY) + tr(96, 110, -45, 36, NAVY) + b(128, 78, -45, RED) + tr(128, 78, -45, 36, RED)
      + label(74, 148, 'LEEWARD') + label(190, 84, 'WINDWARD', RED),
      'Overlapped', 11, 'On the same tack, side by side: the windward boat keeps clear.'),
    tile(b(94, 64, -45, NAVY) + tr(94, 64, -45, 30, NAVY) + b(142, 112, -45, RED) + tr(142, 112, -45, 12, RED)
      + label(126, 58, 'AHEAD', NAVY, 'start') + label(170, 128, 'ASTERN', RED, 'start'),
      'Clear astern', 12, 'On the same tack, one behind the other: the boat astern keeps clear.'),
    tile(`<path d="M52 140 Q94 116 100 96" stroke="${RED}" stroke-width="2" stroke-dasharray="5 5" fill="none" opacity="0.75"/>`
      + b(104, 72, 8, RED) + b(186, 116, -45, NAVY) + tr(186, 116, -45, 44, NAVY)
      + label(104, 40, 'TACKING', RED) + label(232, 152, 'HOLDS HER COURSE', NAVY, 'end'),
      'While tacking', 13, 'From the wind crossing her bow until she is close-hauled again, she keeps clear of everyone.'),
    tile(b(62, 114, 45, NAVY) + tr(62, 114, 45, 42, NAVY) + tr(184, 100, -45, 30, RED) + b(184, 100, -82, RED)
      + `<path d="M150 56 Q124 62 120 88" stroke="${RED}" stroke-width="2.500" fill="none" marker-end="url(#gd-arrow)"/>`
      + label(62, 150, 'PORT') + label(184, 150, 'STARBOARD', RED),
      'Turning into her', 16, 'With right of way, hold your course. Swing more than 20° at her in the last 3 seconds and the penalty is yours.'),
  ].join('');
}

// The course, drawn as the map draws it: navy ground, cream track, the marks in their colours.
function courseChart() {
  const C = 'var(--cream)', M = 'var(--mustard)';
  const t = (x, y, text, anchor = 'start', ink = C) => label(x, y, text, ink, anchor);
  return `<svg class="chart" viewBox="-34 0 384 470" role="img" aria-label="The course: start line, windward mark, leeward gate, finish">
    <rect x="-34" width="384" height="470" fill="var(--navy)"/>
    ${wind(-12, 14, C)}
    <path d="M246 448 L246 392 C262 290 236 150 190 78 A27 27 0 0 0 138 78 C112 160 118 262 158 318"
      stroke="${C}" stroke-width="2.500" fill="none" marker-mid="url(#gd-arrow-c)" marker-end="url(#gd-arrow-c)"/>
    <path d="M160 322 Q176 362 204 356 Q226 348 222 322" stroke="${C}" stroke-width="2.500" fill="none" marker-end="url(#gd-arrow-c)"/>
    <path d="M152 326 L140 396 L140 440" stroke="${C}" stroke-width="2.500" stroke-dasharray="6 6" fill="none" marker-end="url(#gd-arrow-c)"/>
    <line x1="60" y1="392" x2="270" y2="392" stroke="${M}" stroke-width="3" stroke-dasharray="7 6"/>
    <circle cx="60" cy="392" r="7" fill="var(--orange)"/><rect x="262" y="385" width="20" height="13" fill="${C}"/>
    <circle cx="164" cy="74" r="8" fill="${M}"/>
    <circle cx="128" cy="330" r="7" fill="${M}"/><circle cx="200" cy="330" r="7" fill="${M}"/>
    ${boat(246, 426, 0, C, 0.8)}
    ${t(164, 40, 'WINDWARD MARK', 'middle')}${t(164, 56, 'leave it to port', 'middle', M)}
    ${t(110, 318, 'GATE', 'end')}${t(110, 334, 'down between,', 'end', M)}${t(110, 350, 'round either', 'end', M)}
    ${t(48, 418, 'PIN', 'middle')}${t(258, 374, 'COMMITTEE')}
    ${t(232, 452, 'START', 'end')}${t(126, 452, 'FINISH', 'end')}
  </svg>`;
}

// Dirty air: the cone a boat blankets, straight downwind of her.
function shadowChart() {
  return `<svg class="plain" viewBox="0 0 300 250" role="img" aria-label="Wind shadow: a cone straight downwind of each boat">
    ${wind(20, 8)}
    <path d="M140 52 L164 52 L204 236 L100 236 Z" fill="var(--navy)" opacity="0.16"/>
    <path d="M144 52 L160 52 L176 150 L128 150 Z" fill="var(--navy)" opacity="0.2"/>
    ${boat(152, 46, -45, NAVY)}${boat(158, 150, -45, RED)}
    ${label(184, 50, 'HER SAILS', NAVY, 'start')}
    ${label(190, 156, 'DIRTY AIR', RED, 'start')}
    <line x1="84" y1="52" x2="84" y2="236" stroke="var(--navy)" stroke-width="1.500"/><line x1="78" y1="52" x2="90" y2="52" stroke="var(--navy)" stroke-width="1.500"/><line x1="78" y1="236" x2="90" y2="236" stroke="var(--navy)" stroke-width="1.500"/>
    ${label(74, 148, '230 M', NAVY, 'end')}
  </svg>`;
}

const FLAG = {
  class: '<rect width="30" height="10" fill="var(--navy)"/><rect y="10" width="30" height="10" fill="var(--mustard)"/>',
  P: '<rect width="30" height="20" fill="var(--navy)"/><rect x="10" y="6.500" width="10" height="7" fill="var(--cream)"/>',
  X: '<rect width="30" height="20" fill="var(--cream)"/><rect x="12.500" width="5" height="20" fill="var(--navy)"/><rect y="7.500" width="30" height="5" fill="var(--navy)"/>',
};
const flag = (kind, off = false) => `<svg class="flag${off ? ' off' : ''}" viewBox="0 0 30 20" aria-hidden="true">${FLAG[kind]}</svg>`;

// ---------------------------------------------------------------------------------------------
// Numbers read from the sim.

const clock = s => `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
const span = ([a, b]) => `${Math.round(a)}–${Math.round(b)}`;
const about = ([a, b], step = 5) => Math.round((a + b) / 2 / step) * step;

function sequence() {
  const what = {
    warning: ['Warning', `${flag('class')} class flag up`, 'one horn'],
    prep: ['Preparatory', `${flag('class')}${flag('P')} P flag up`, 'one horn'],
    'one minute': ['One minute', `${flag('class')}${flag('P', true)} P flag down`, 'one long horn'],
    start: ['Start', `${flag('class', true)} class flag down`, 'the gun'],
  };
  return `<div class="seq">${SIGNALS.map(s => {
    const [name, flags, sound] = what[s.name] ?? [s.name, '', ''];
    return `<div><b>${clock(s.at)}</b><h4>${name}</h4><p>${flags}</p><p>${sound}</p></div>`;
  }).join('')}</div>`;
}

function anglesTable() {
  const winds = [8, 12, 16];
  const row = c => `<tr><td>${c.name}</td>${winds.map(w =>
    `<td>${Math.round(bestVmg(w, true, c).twa)}°</td><td>${Math.round(bestVmg(w, false, c).twa)}°</td>`).join('')}</tr>`;
  return `<table class="tbl nums">
    <tr><th></th>${winds.map(w => `<th colspan="2">${w} KN</th>`).join('')}</tr>
    <tr class="sub"><th></th>${winds.map(() => '<th>UP</th><th>DOWN</th>').join('')}</tr>
    ${CLASSES.map(row).join('')}</table>`;
}

function crewsTable() {
  const L = ['easy', 'medium', 'hard'].map(l => skillParams(CENTRE[l]));
  const r5 = v => Math.round(v / 5) * 5;
  const rows = [
    ['Sails her at', p => `${Math.round(p.cap * 100)}% of her best speed`],
    ['Crosses the start', p => `about ${Math.max(1, Math.round(p.late))} sec after the gun`],
    ['Reads the wind ahead', p => (p.read < 15 ? 'hardly at all' : `${r5(p.read)} sec up the course`)],
    ['Makes up her mind in', p => `${Math.round(p.react)} sec`],
    ['Between tacks, waits at least', p => `${r5(p.minTack)} sec`],
    ['Slower after each tack by', p => `${Math.round(p.crew * 100)}%, for a few seconds`],
    ['Sees traffic coming', p => `${Math.round(p.look)} sec ahead`],
  ];
  return `<table class="tbl">
    <tr><th></th><th>EASY</th><th>CLUB</th><th>SHARP</th></tr>
    ${rows.map(([name, f]) => `<tr><td>${name}</td>${L.map(p => `<td>${f(p)}</td>`).join('')}</tr>`).join('')}</table>`;
}

// ---------------------------------------------------------------------------------------------
// The chapters. Pure: no DOM, so the tests can read them.

export function chapters() {
  const small = CLASSES.filter(c => c.id !== 'iacc').map(c => c.name);
  const smallNames = `${small.slice(0, -1).join(', ')} and ${small[small.length - 1]}`;
  const turnS = about(TURN_COST.small), turnC = about(TURN_COST.cup);
  const P = PENALTY_TIME;
  const penaltyBanner = say(`PENALTY · TURN A 360, OR +${P} SEC AT THE FINISH`, 'red');

  return [
    {
      id: 'brief', title: 'In brief', lede: 'Ten things to carry in your head. Each has its own chapter.',
      html: `<ol class="ten">
        <li><b>Two minutes to the gun.</b> Be just below the line, at full speed, as the clock reaches zero.</li>
        <li><b>Over early costs time, not a penalty.</b> Bring the whole boat back below the line and start again.</li>
        <li><b>Windward mark to port.</b> At the gate, sail down between the two marks, then round either one.</li>
        <li><b>Finish downwind</b> across the start line, between the committee boat and the pin.</li>
        <li><b>Port keeps clear of starboard.</b> Windward keeps clear of leeward. Astern keeps clear of ahead. A boat tacking keeps clear of everyone.</li>
        <li><b>Contact decides.</b> The umpires act only when hulls touch. And there is no room at the mark: the same four rules decide there.</li>
        <li><b>With right of way, hold your course.</b> Swing at her and the penalty is yours.</li>
        <li><b>A penalty is one full 360° turn,</b> or ${P} seconds added at the finish. The turn costs about ${turnS} seconds (${turnC} in the Cup boat). Take the turn.</li>
        <li><b>Marks bite.</b> Touching a mark, the pin or the committee boat is a penalty too.</li>
        <li><b>Upwind,</b> keep the wind arrow on the gold marks, tack when you are headed, and stay out from under other boats' sails.</li>
      </ol>`,
    },

    {
      id: 'race', title: 'The race', lede: 'A windward-leeward course, sailed in one design: the whole fleet is in the boat you chose.',
      html: `<div class="split">
        <div>${courseChart()}</div>
        <div>
          <section><h3>Round the course</h3>
            <ol class="steps">
              <li><b>Start</b> upwind across the line, between the committee boat (the starboard end) and the orange pin.</li>
              <li><b>Windward mark:</b> leave it to port. You go round it anticlockwise.</li>
              <li><b>Leeward gate:</b> sail down between its two marks, then round either one, turning outward, and head back upwind.</li>
              <li><b>Finish</b> downwind across the start line, between its ends.</li>
            </ol>
            <p>The panel at the top always names the next mark and what to do at it, and the map rings it in gold.</p>
          </section>
          <section><h3>The two races</h3>
            <table class="tbl">
              <tr><th></th><th>LEGS</th><th>IN 12 KN</th></tr>
              <tr><td><b>Sprint</b><br>one lap</td><td>Start · Windward mark · Finish</td><td class="nw">6–7 minutes</td></tr>
              <tr><td><b>Full</b><br>two laps</td><td>Start · Windward mark · Gate · Windward mark · Finish</td><td class="nw">11–13 minutes</td></tr>
            </table>
          </section>
        </div>
      </div>
      <section><h3>Your other choices</h3>
        <dl class="defs">
          <dt>Breeze</dt><dd>Light 8, Moderate 12 or Fresh 16 knots. Each race has a different day's wind; ${key('R')} sails the same day again.</dd>
          <dt>Fleet</dt><dd>Six rival crews: Easy, Club or Sharp. What separates them is in <i>The rivals</i>.</dd>
          <dt>Crew help</dt><dd><b>Crew trims:</b> you steer and call the tacks. <b>You trim the main</b> or <b>You trim both:</b> the sheets are yours, and so is every tenth of a knot. ${key('T')} changes it mid-race.</dd>
        </dl>
      </section>
      <section><h3>How it is judged</h3>
        <ul>
          <li><b>Lines by the bow.</b> You start, pass the gate and finish when your bow crosses.</li>
          <li><b>Marks by the string.</b> Pull your track tight: it must pass each mark on the required side. Go round the wrong way and the banner says ${say('WRONG WAY ROUND · LEAVE THE MARK TO PORT', 'amber')} Unwind and round it again. No penalty.</li>
          <li><b>A mark skipped</b> shows ${say('MISSED THE WINDWARD MARK · GO BACK AND ROUND IT', 'red')} Nothing counts until you do. No penalty.</li>
          <li><b>Your result</b> is your time from the gun to the finish, plus ${P} seconds for each penalty you did not turn off. Places go by that time, so a boat that crosses ahead of you can still finish behind you.</li>
        </ul>
      </section>`,
    },

    {
      id: 'start', title: 'The start', lede: 'Two minutes from Set sail to the gun.',
      html: `<section>${sequence()}
        <p class="fine">The flags fly on the committee boat. If anyone is over at the gun, a second horn sounds and the X flag ${flag('X')} goes up.</p></section>
      <div class="cols">
        <section><h3>A good start</h3>
          <ul>
            <li>Your bow crosses the line <b>after the gun, going upwind, between the ends.</b></li>
            <li>You begin close-hauled on starboard below the line, aimed at a gap in the middle of it, with about ten seconds to spare.</li>
            <li>The racing rules already apply. Starboard has right of way, and touching the committee boat or the pin is a penalty.</li>
          </ul>
        </section>
        <section><h3>Over early</h3>
          <ul>
            <li>Bow across at the gun: ${say('OCS · DIP BACK BELOW THE LINE AND START AGAIN', 'red')}</li>
            <li>Bring <b>bow and stern</b> below the line. You will see ${say('CLEAR · NOW START')} Then cross it again.</li>
            <li><b>No penalty.</b> It costs only the time.</li>
            <li>In the last 30 seconds a gold banner warns you while you are over.</li>
          </ul>
        </section>
      </div>
      <section><h3>Reading the clock panel</h3>
        <table class="tbl">
          <tr><td><b>START IN</b></td><td>Time to the gun.</td></tr>
          <tr><td><b>TO LINE</b></td><td>Metres from your bow to the line. It reads OVER BY when you are across.</td></tr>
          <tr><td><b>TO BURN</b></td><td>At this speed you would be early by this much. Slow down, or sail a longer way.</td></tr>
          <tr><td><b>LATE BY</b></td><td>At this speed the gun will beat you by this much. Sail fast and straight.</td></tr>
          <tr><td><b>IN HAND</b></td><td>The crew is easing the sails to hold her back for the gun.</td></tr>
        </table>
      </section>
      <section><h3>The crew's start, and a better one</h3>
        <p>With <b>Crew trims</b> the crew eases her late in the approach, so that doing nothing crosses a second or two after the gun: a safe start, never a great one.</p>
        <p class="tip">To beat it, press ${key('T')} until the trim panel reads YOU TRIM MAIN. Now TO BURN is yours to manage: ease ${key('↓')} to slow her, trim ${key('↑')} to go, and hit the line at full speed as the clock reads zero.</p>
      </section>`,
    },

    {
      id: 'rules', title: 'Right of way', lede: 'Five rules. The navy boat has right of way; the vermilion boat keeps clear, and takes the penalty if the hulls touch.',
      html: `<div class="tiles">${rightOfWayTiles()}
        <div class="tile aside"><h4>In that order</h4>
          <p>A boat in the middle of a tack loses to everyone. Then port and starboard. Then, on the same tack, astern and ahead, windward and leeward.</p>
          <p>When a rule goes against you the screen says which: ${say('PENALTY · PORT KEEPS CLEAR OF STARBOARD')}</p></div>
      </div>
      <section><h3>Where this differs from the rule book</h3>
        <ul>
          <li><b>Contact decides.</b> The umpires act only when hulls touch. A near miss costs nothing, and there are no protests.</li>
          <li><b>No room at the mark.</b> Mark-room is not sailed here. An inside boat is owed nothing: port and starboard, windward and leeward, astern and ahead still decide at every mark. Do not push your bow in to windward and expect room.</li>
          <li><b>Every collision is slow.</b> Both boats lose 40% of their speed on the hit, right or wrong. With right of way, a small dodge at the last second is still worth it.</li>
          <li><b>The umpires watch you.</b> Two rivals who bump are slowed like anyone, but only contact with your boat is penalized.</li>
        </ul>
      </section>`,
    },

    {
      id: 'penalties', title: 'Penalties', lede: `One full turn clears one penalty. Carried to the finish, each costs ${P} seconds.`,
      html: `<div class="cols">
        <section><h3>How you get one</h3>
          <ul>
            <li>Hulls touch, and you were the boat that had to <b>keep clear.</b></li>
            <li>Hulls touch after you, with right of way, <b>turned into her.</b></li>
            <li>You <b>touch a mark</b> of the leg you are on, or the one you have just rounded. Starting and finishing, that means the pin and the committee boat.</li>
          </ul>
          <p>A toast names the rule, the leaderboard shows PEN beside your name, and this stays up until it is cleared:</p>
          <p>${penaltyBanner}</p>
        </section>
        <section><h3>How you clear it</h3>
          <ol class="steps">
            <li>Sail into <b>clear water.</b> Half way round you are a tacking boat, and keep clear of everyone.</li>
            <li><b>Hold ${key('←')} or ${key('→')} and keep it held:</b> one full circle, through a tack and a gybe.</li>
            <li><b>Do not let go</b> and do not turn back. If she stops turning the count starts again. Stay off ${key('Shift')}.</li>
            <li>At 360° you see ${say('PENALTY TURNED OFF')} Let go as she comes back on course.</li>
          </ol>
          <p>Two penalties need two circles; the banner counts them (×2). You may turn at any time before you finish, before the start included.</p>
        </section>
      </div>
      <section><h3>Turn, or carry it?</h3>
        <table class="tbl">
          <tr><th></th><th>ONE 360° TURN</th><th>CARRIED TO THE FINISH</th></tr>
          <tr><td>${smallNames}</td><td><b>${span(TURN_COST.small)} sec</b></td><td>+${P} sec</td></tr>
          <tr><td>Cup boat</td><td><b>${span(TURN_COST.cup)} sec</b></td><td>+${P} sec</td></tr>
        </table>
        <p class="tip"><b>Always turn.</b> It costs a third to a half of the ${P} seconds. Upwind, start the turn toward the wind (tack first, then gybe): it is about four seconds quicker than bearing away first.</p>
      </section>
      <section><h3>What every banner means</h3>
        <p class="fine">Vermilion is costing you the race. Gold is advice. Neither of the first six is a penalty.</p>
        <table class="tbl banners">
          <tr><td>${say('OVER THE LINE · GET BACK BELOW IT BEFORE THE GUN', 'amber')}</td><td>Under 30 seconds to go and your bow is across. Dip back now and it costs nothing.</td></tr>
          <tr><td>${say('OCS · DIP BACK BELOW THE LINE AND START AGAIN', 'red')}</td><td>You were over at the gun. Whole boat below the line, then start.</td></tr>
          <tr><td>${say('NOT STARTED · CROSS BETWEEN THE COMMITTEE BOAT AND THE PIN', 'amber')}</td><td>You are above the line but went round an end. Go back and cross between them.</td></tr>
          <tr><td>${say('MISSED THE LEEWARD GATE · GO BACK AND ROUND IT', 'red')}</td><td>You sailed on without rounding. Go back; nothing counts until you do.</td></tr>
          <tr><td>${say('WRONG WAY ROUND · LEAVE THE MARK TO PORT', 'amber')}</td><td>You are circling the windward mark clockwise. Unwind, and round it anticlockwise.</td></tr>
          <tr><td>${say('ROUND A GATE MARK FROM BETWEEN THEM', 'amber')}</td><td>You came round the outside of a gate mark. Go back up and pass down between the two.</td></tr>
          <tr><td>${penaltyBanner}</td><td>You owe a turn. See above.</td></tr>
          <tr><td>${say('MISTRAL FOULED YOU · PENALTY TO THEM')}</td><td>She was in the wrong. Nothing for you to do, though the bump slowed you both.</td></tr>
        </table>
      </section>`,
    },

    {
      id: 'tactics', title: 'Tactics', lede: 'Where the seconds are: the angle, the shifts, clear air and the laylines.',
      html: `<div class="cols">
        <section><h3>Sail the gold marks</h3>
          <ul>
            <li>The gold marks on the wind dial are her best angles, upwind and down, for this much wind. Keep the wind arrow on one.</li>
            <li><b>TARGET</b> is her speed as a share of her best at this angle. <b>VMG</b> is the speed you are making up or down the wind: the number that wins beats and runs.</li>
            <li>Past 105° the crew hoists the spinnaker, and drops it as you come up through 95°. Half way between she is slow, so bear away or head up in one move.</li>
          </ul>
        </section>
        <section><h3>Best angles to the wind</h3>${anglesTable()}
          <p class="fine">Pinching above the upwind number, or running deeper than the downwind one, loses more than it gains.</p>
        </section>
      </div>
      <div class="cols">
        <section><h3>Tack on the headers</h3>
          <p>The map's top line gives the wind against the course: ${say('WIND 8° RIGHT', 'ink')}</p>
          <table class="tbl">
            <tr><th>THE MAP SAYS</th><th>UPWIND, BE ON</th><th>DOWNWIND, BE ON</th></tr>
            <tr><td><b>RIGHT</b></td><td>starboard tack</td><td>port gybe</td></tr>
            <tr><td><b>LEFT</b></td><td>port tack</td><td>starboard gybe</td></tr>
          </table>
          <p>A tack is cheap: about a second in the small boats, three in the Cup boat. If a shift looks set to last, take it.</p>
        </section>
        <section><h3>Read the water</h3>
          <ul>
            <li><b>Dark patches are gusts,</b> pale ones lulls. They drift down the course, so what you see upwind is on its way to you.</li>
            <li>The cream trails in the air show which way the wind is blowing where they are.</li>
            <li><b>Laylines</b> are the dashed lines from the next mark, on the water and the map. They swing with the wind. Past your layline, every metre is wasted. ${key('L')} hides them.</li>
          </ul>
        </section>
      </div>
      <div class="split narrow">
        <div>${shadowChart()}</div>
        <section><h3>Clear air</h3>
          <ul>
            <li>Every boat blankets a narrow cone <b>straight downwind</b> of her, 230 metres long. Close behind her it takes up to a quarter of your wind.</li>
            <li>When you are in one, the TWS label turns to ${say('DIRTY −18%', 'ink')}</li>
            <li><b>Upwind:</b> do not sit below a boat ahead. Tack away, or foot off to the side until the label clears.</li>
            <li><b>Downwind</b> it works for you: the boats behind blanket the boats ahead. Sail straight upwind of the boat in front and she slows.</li>
          </ul>
        </section>
      </div>
      <section><h3>Each water's wind</h3>
        <dl class="defs">
          <dt>Nantucket Sound<small>Wave</small></dt><dd>A steady sea breeze that builds and swings 8° to the right through the race. The right side pays, more so late.</dd>
          <dt>San Francisco Bay<small>Gold Fever</small></dt><dd>Puffy, and a quarter stronger by the finish. Hunt the dark patches; late on, expect to be pressed.</dd>
          <dt>Galveston Bay<small>The Bayliner</small></dt><dd>Long, slow swings about eight minutes apart, with few puffs. Tack when headed, then be patient.</dd>
          <dt>Hauraki Gulf<small>Cup boat</small></dt><dd>Big, quick shifts and gusts off the land. Keep your head out of the boat.</dd>
        </dl>
      </section>`,
    },

    {
      id: 'rivals', title: 'The rivals', lede: `${CREWS.slice(1).join(', ')}: six crews in your boat, under your rules, in your wind.`,
      html: `<section><h3>What separates Easy, Club and Sharp</h3>${crewsTable()}
        <p class="fine">Each crew's skill is drawn around its fleet's, so no two sail alike, and each favours one side of the course, so the fleet splits.</p></section>
      <div class="cols">
        <section><h3>How they start</h3>
          <ol class="steps">
            <li>Each crew owns a <b>spot on the line.</b> They spread from left of the middle to near the committee boat, and leave the pin end open.</li>
            <li>They <b>wait below their spot</b> on starboard, about 45 seconds' sailing from the line, luffing with sails flapping.</li>
            <li>They <b>go</b> when the time they need to reach the line, getting up to speed included, matches the time left.</li>
            <li><b>Too early,</b> they bear away and reach along the line toward the pin. Far too early, they circle round for another run.</li>
            <li><b>Over at the gun,</b> they run back below the line and start again. In light air more of them are caught.</li>
          </ol>
          <p class="tip">Boats luffing below the line are on starboard and nearly stopped: go round them. Just before the gun, expect reachers coming down the line from your right.</p>
        </section>
        <section><h3>Why they tack or gybe</h3>
          <p>Between turns they sail the gold-mark angle. They change tack for three reasons:</p>
          <ol class="steps">
            <li><b>The layline.</b> Once the mark can be fetched on the other tack, with a few degrees over to be sure, they go at once.</li>
            <li><b>The edge of their lane.</b> Each beats inside a corridor up the middle of the course, shifted to its favourite side and narrowing as the mark nears.</li>
            <li><b>A shift on its way.</b> Club and Sharp crews read the wind upwind of them, and tack when the other tack will gain more than the tack costs. Easy crews hardly look.</li>
          </ol>
          <p class="tip">A tack waits for clear water on the side she turns toward: about 35 m in the Cup boat, 20 in the small boats. Sit close on a rival's windward quarter and she cannot tack. After ten seconds she bears off to duck behind you.</p>
        </section>
      </div>
      <div class="cols">
        <section><h3>When you meet one</h3>
          <ul>
            <li><b>She must keep clear:</b> she sees it coming and makes the smallest change that leaves a gap, a few degrees up or down, or a tack.</li>
            <li><b>She has right of way:</b> she holds her course, as the rules ask, and dodges only in the last three seconds.</li>
          </ul>
          <p class="tip">On starboard, sail straight and let her deal with it. On port, she will not move for you: duck her stern or tack in good time.</p>
          <p>They do misjudge it now and then. ${say('SIROCCO FOULED YOU · PENALTY TO THEM')}</p>
        </section>
        <section><h3>At the marks</h3>
          <ul>
            <li><b>Windward mark:</b> they aim a little to the right of it and arrive on starboard. Come in on port and you meet a row of right-of-way boats, with no room owed.</li>
            <li><b>Gate:</b> each picks the mark on her own side of the course, well before she gets there. If the crowd is heading for one mark, take the other.</li>
            <li>Now and then a crew makes a mess of the windward mark and has to go round again. That is your chance.</li>
          </ul>
        </section>
      </div>
      <section><h3>Their penalties</h3>
        <ul>
          <li>A rival who fouls you owes a turn, exactly as you would.</li>
          <li>She turns as soon as she has <b>clear water:</b> no boat within about 80 m (45 in the small boats) and no mark nearby. She bears away into it.</li>
          <li>If a boat comes close while she is turning she breaks off, races on for 20 seconds and tries again.</li>
          <li>Still owing at the finish, she takes the ${P} seconds too.</li>
        </ul>
      </section>`,
    },

    {
      id: 'steps', title: 'Step by step', lede: `Four things worth practising. A Sprint against the Easy fleet is a good place for all of them, and ${keyCap('R')} sails the same race again.`,
      html: `<div class="cols">
        <section><h3>A start on the gun</h3>
          <ol class="steps">
            <li>Set sail and let her run. You are on starboard, aimed at a gap in the middle of the line.</li>
            <li>Watch <b>TO LINE</b> and <b>TO BURN</b> in the top panel.</li>
            <li>Press ${key('T')} twice, until the trim panel reads YOU TRIM MAIN. The timing is now yours.</li>
            <li>More than a few seconds to burn: ease the main with ${key('↓')} or bear away along the line. Do not luff head to wind; she stops, and takes an age to get going.</li>
            <li>From ten seconds, trim in with ${key('↑')} to the gold tick on the MAIN gauge and steer for the line.</li>
            <li>The toast tells you how you did: ${say('STARTED · 0.6 SEC AFTER THE GUN')}</li>
          </ol>
        </section>
        <section><h3>Turning off a penalty</h3>
          <ol class="steps">
            <li>${penaltyBanner} Race on until there is clear water round you.</li>
            <li>Upwind, <b>hold the arrow on the side the wind is coming from:</b> ${key('→')} on starboard tack, ${key('←')} on port. She tacks, bears away, gybes and comes back up.</li>
            <li>Keep it held all the way round. With Crew trims the crew handles the sails.</li>
            <li>${say('PENALTY TURNED OFF')} Let go as the wind arrow reaches the gold mark, and she holds that angle.</li>
            <li>It costs about ${turnS} seconds. To see it for yourself, touch the pin before a start and turn it off.</li>
          </ol>
        </section>
      </div>
      <div class="cols">
        <section><h3>Rounding the gate</h3>
          <ol class="steps">
            <li>On the run, choose your mark early: the side you want for the next beat, or the one with fewer boats.</li>
            <li>Aim to pass <b>just inside</b> it, between the two marks.</li>
            <li><b>Wide in, tight out.</b> Begin the turn before you reach the mark, so you leave it close-hauled and close aboard. Do not touch it.</li>
            <li>The crew drops the spinnaker as you come up.</li>
            <li>${say('LEEWARD GATE · 5:12.3')} confirms it, and the laylines swing to the windward mark.</li>
          </ol>
        </section>
        <section><h3>Tacking on a header</h3>
          <ol class="steps">
            <li>Beat with the wind arrow on the gold mark and your hands off. The steady helm holds her angle to the wind, so a shift turns the boat, not the dial.</li>
            <li>Watch the map's WIND line. On starboard you want it reading RIGHT; on port, LEFT.</li>
            <li>When it swings against you by five degrees or more, and stays there, look to windward and astern. A tacking boat keeps clear.</li>
            <li>Clear? ${key('Space')} tacks her.</li>
            <li>Stop at the layline, whatever the wind is doing.</li>
          </ol>
        </section>
      </div>`,
    },
  ];
}

// ---------------------------------------------------------------------------------------------

const CSS = `#guide { position: fixed; inset: 0; z-index: 20; display: none; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--navy) 50%, transparent); font-family: var(--f-text); color: var(--navy); }
#guide.on { display: flex; }
#guide .book { display: grid; grid-template-columns: 264px minmax(0, 1fr); width: min(1260px, 100vw - 36px); height: min(860px, 100vh - 36px);
  background: var(--paper) var(--grain); box-shadow: var(--shadow-card); outline: 0; }

/* The rail: the chapters, printed in ink. */
#guide .rail { display: flex; flex-direction: column; padding: 22px 0 16px; background: var(--navy) var(--grain-light); color: var(--cream); min-height: 0; }
#guide .rail .by { margin: 0 22px; font-size: 12px; font-weight: 600; letter-spacing: 0.18em; color: var(--mustard); }
#guide .rail h1 { margin: 4px 22px 16px; font: 800 40px/0.95 var(--f-display); letter-spacing: 0.05em; }
#guide .rail nav { display: flex; flex-direction: column; overflow-y: auto; }
#guide .rail nav button { display: flex; align-items: baseline; gap: 12px; padding: 9px 22px 8px; border: 0; border-radius: 0; background: transparent;
  color: var(--cream); font: 500 18px/1.2 var(--f-text); letter-spacing: 0.04em; text-align: left; cursor: pointer; }
#guide .rail nav button b { width: 15px; font: 800 22px/1 var(--f-display); color: var(--mustard); }
#guide .rail nav button:hover { background: color-mix(in srgb, var(--cream) 14%, transparent); }
#guide .rail nav button.on { background: var(--paper) var(--grain); color: var(--navy); font-weight: 600; }
#guide .rail nav button.on b { color: var(--vermilion); }
#guide .rail nav button:focus-visible { outline: 2px solid var(--mustard); outline-offset: -3px; }
#guide .rail .how { margin: auto 22px 0; padding-top: 14px; font-size: 14px; line-height: 2.1; letter-spacing: 0.06em; }

/* The page. */
#guide .side { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
#guide .head { display: flex; align-items: flex-start; gap: 20px; padding: 22px 30px 14px 38px; border-bottom: 1px solid var(--rule-ink); }
#guide .head div { flex: 1; min-width: 0; }
#guide .head h2 { margin: 0; font: 800 50px/0.95 var(--f-display); letter-spacing: 0.05em; text-transform: uppercase; }
#guide .head p { margin: 7px 0 0; font-size: 18px; line-height: 1.35; text-wrap: pretty; }
#guide .head .btn { display: flex; align-items: center; gap: 10px; flex: none; font-size: 19px; padding: 11px 16px 10px; }
#guide .page { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 38px 26px; font-size: 17px; line-height: 1.5; scrollbar-color: var(--navy) transparent; }
#guide .page > :first-child, #guide .page section > :first-child { margin-top: 0; }
#guide section { margin: 0 0 24px; }
#guide h3 { margin: 0 0 9px; font: 800 26px/1 var(--f-display); letter-spacing: 0.07em; text-transform: uppercase; }
#guide h4 { margin: 0; font: 800 21px/1.05 var(--f-display); letter-spacing: 0.07em; text-transform: uppercase; }
#guide p { margin: 0 0 10px; text-wrap: pretty; }
#guide ul, #guide ol { margin: 0 0 10px; padding-left: 22px; }
#guide li { margin-bottom: 7px; text-wrap: pretty; }
#guide ul { list-style: none; padding-left: 20px; }
#guide ul > li { position: relative; }
#guide ul > li::before { content: ''; position: absolute; left: -19px; top: 0.56em; width: 8px; height: 8px; background: var(--mustard); }
#guide .fine { font-size: 15.5px; }
#guide .key { vertical-align: 1px; margin: 0 1px; }

/* Numbered steps, and the ten things: the numeral in the display face. */
#guide .steps, #guide .ten { list-style: none; padding: 0; counter-reset: n; }
#guide .steps > li, #guide .ten > li { position: relative; counter-increment: n; padding-left: 38px; }
#guide .steps > li::before, #guide .ten > li::before { content: counter(n); position: absolute; left: 0; top: -1px; width: 28px; text-align: center;
  font: 800 25px/1.15 var(--f-display); color: var(--vermilion); }
#guide .ten { columns: 2; column-gap: 44px; font-size: 18.5px; line-height: 1.42; margin: 4px 0 0; }
#guide .ten > li { break-inside: avoid; margin-bottom: 15px; padding-left: 50px; }
#guide .ten > li::before { width: 38px; font-size: 38px; line-height: 1; top: 0; }

/* Layouts. */
#guide .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 40px; }
#guide .split { display: grid; grid-template-columns: 300px 1fr; gap: 0 36px; align-items: start; }
#guide .split.narrow { grid-template-columns: 270px 1fr; }
#guide svg { display: block; width: 100%; height: auto; }
#guide .chart { margin-bottom: 24px; }
#guide .plain { background: var(--well); margin-bottom: 24px; }
#guide .lb { font: 600 11.5px var(--f-text); letter-spacing: 0.12em; }

/* What the race prints, quoted as it prints it. */
#guide .say { display: inline-block; padding: 5px 10px 4px; margin: 1px 0; font: 800 16.5px/1.15 var(--f-display); letter-spacing: 0.07em; vertical-align: 1px;
  background: var(--well); color: var(--navy); }
#guide .say.red { background: var(--vermilion); color: var(--paper); }
#guide .say.amber { background: var(--mustard); color: var(--navy); }
#guide .say.ink { background: var(--navy); color: var(--cream); }

/* Advice, in the advice colour. */
#guide .tip { padding: 11px 15px 10px; background: var(--mustard); color: var(--navy); }
#guide .tip .key { background: color-mix(in srgb, var(--paper) 55%, transparent); }

#guide .tbl { border-collapse: collapse; width: 100%; margin: 0 0 12px; }
#guide .tbl td, #guide .tbl th { padding: 7px 18px 6px 0; border-top: 1px solid var(--rule-ink); text-align: left; vertical-align: top; }
#guide .tbl th { border-top: 0; padding-bottom: 5px; font-size: 12px; font-weight: 600; letter-spacing: 0.18em; white-space: nowrap; }
#guide .tbl td:last-child, #guide .tbl th:last-child { padding-right: 0; }
#guide .tbl td:first-child, #guide .tbl .nw { white-space: nowrap; }
#guide .tbl.banners td:first-child { white-space: normal; width: 58%; }
#guide .tbl.banners .say { font-size: 15.5px; }
#guide .tbl.nums td + td, #guide .tbl.nums th + th { text-align: right; padding-right: 0; padding-left: 12px; }
#guide .tbl.nums td + td { font: 800 20px/1.2 var(--f-display); letter-spacing: 0.03em; }
#guide .tbl.nums th[colspan] { text-align: center; padding-left: 24px; }
#guide .tbl.nums td:nth-child(2n) { padding-left: 24px; }
#guide .tbl.nums .sub th { border-top: 1px solid var(--rule-ink); padding-top: 5px; }

#guide .defs { display: grid; grid-template-columns: max-content 1fr; gap: 0 22px; margin: 0; }
#guide .defs dt, #guide .defs dd { margin: 0; padding: 8px 0 7px; border-top: 1px solid var(--rule-ink); }
#guide .defs dt { font: 800 21px/1.2 var(--f-display); letter-spacing: 0.07em; text-transform: uppercase; }
#guide .defs dt small { display: block; font: 600 12px/1.4 var(--f-text); letter-spacing: 0.18em; }

/* The right-of-way tiles. */
#guide .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px 20px; margin-bottom: 26px; }
#guide .tile { margin: 0; }
#guide .tile svg { background: var(--well); }
#guide .tile figcaption { padding-top: 9px; }
#guide .tile h4 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 4px; }
#guide .tile h4 small { font: 600 12px var(--f-text); letter-spacing: 0.18em; white-space: nowrap; }
#guide .tile p { font-size: 16px; line-height: 1.4; margin: 0; }
#guide .tile.aside { padding: 16px 18px; background: var(--navy) var(--grain-light); color: var(--cream); }
#guide .tile.aside h4 { color: var(--mustard); margin-bottom: 8px; }
#guide .tile.aside p + p { margin-top: 10px; }

/* The start sequence. */
#guide .seq { display: grid; grid-template-columns: repeat(4, 1fr); margin-bottom: 10px; }
#guide .seq > div { padding: 12px 16px 10px 0; border-top: 5px solid var(--navy); }
#guide .seq > div + div { padding-left: 16px; border-left: 1px solid var(--rule-ink); }
#guide .seq > div:last-child { border-top-color: var(--vermilion); }
#guide .seq b { display: block; font: 800 46px/1 var(--f-display); letter-spacing: 0.02em; }
#guide .seq h4 { margin: 4px 0 6px; }
#guide .seq p { margin: 0; font-size: 16px; line-height: 1.45; }
#guide .flag { display: inline-block; width: 27px; height: 18px; margin-right: 6px; vertical-align: -3px; box-shadow: 0 0 0 1px var(--rule-ink); }
#guide .flag.off { opacity: 0.25; }

#guide .next { display: flex; justify-content: flex-end; margin-top: 4px; padding-top: 16px; border-top: 1px solid var(--rule-ink); }
#guide .next .btn { display: flex; align-items: center; gap: 10px; font-size: 19px; padding: 11px 18px 10px; }

@media (max-width: 1020px) {
  #guide .cols, #guide .split, #guide .split.narrow { grid-template-columns: 1fr; }
  #guide .tiles { grid-template-columns: repeat(2, 1fr); }
  #guide .ten { columns: 1; }
  #guide .chart, #guide .plain { max-width: 320px; }
}
@media (max-width: 760px) {
  #guide .book { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
  #guide .rail { padding: 12px 0 8px; }
  #guide .rail h1, #guide .rail .by, #guide .rail .how { display: none; }
  #guide .rail nav { flex-direction: row; overflow-x: auto; }
  #guide .rail nav button { white-space: nowrap; padding: 8px 14px; }
  #guide .tiles, #guide .seq { grid-template-columns: 1fr; }
}
`;

const KEY = 'ptm.guide';   // the chapter last read, for this tab

// onOpen, onClose: called as the book opens and shuts (main.js pauses the race under it).
// onTurn: called at each change of chapter (a tick of sound). want: asked, as the book opens
// without a chapter named, which one the moment calls for (an id, or nothing for the one last read).
export function createHandbook({ onOpen, onClose, onTurn, want } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const list = chapters();
  const el = document.createElement('div');
  el.id = 'guide';
  el.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <marker id="gd-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--vermilion)"/></marker>
      <marker id="gd-arrow-c" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--cream)"/></marker>
    </defs></svg>
    <div class="book" role="dialog" aria-modal="true" aria-label="Race handbook" tabindex="-1">
      <div class="rail">
        <div class="by">PRESS TO MECO</div>
        <h1>RACE<br>HANDBOOK</h1>
        <nav>${list.map((c, k) => `<button data-ch="${c.id}"><b>${k + 1}</b><span>${c.title}</span></button>`).join('')}</nav>
        <div class="how">${keyCap('←')} ${keyCap('→')} chapter<br>${keyCap('↑')} ${keyCap('↓')} scroll<br>${keyCap('G')} or ${keyCap('Esc')} close</div>
      </div>
      <div class="side">
        <div class="head"><div><h2></h2><p></p></div><button class="btn" data-act="close">Close${keyCap('Esc')}</button></div>
        <div class="page"></div>
      </div>
    </div>`;
  document.body.appendChild(el);
  const book = el.querySelector('.book'), page = el.querySelector('.page');

  let at = 0;
  try { at = Math.max(0, list.findIndex(c => c.id === sessionStorage.getItem(KEY))); } catch { /* fine */ }

  function show(k, quiet = false) {
    at = (k + list.length) % list.length;
    const c = list[at], next = list[(at + 1) % list.length];
    el.querySelector('.head h2').textContent = c.title;
    el.querySelector('.head p').innerHTML = c.lede;
    page.innerHTML = c.html + `<div class="next"><button class="btn" data-act="next">${at + 1 < list.length ? 'Next' : 'Back to'}: ${next.title}${keyCap('→')}</button></div>`;
    page.scrollTop = 0;
    for (const b of el.querySelectorAll('nav button')) {
      const on = b.dataset.ch === c.id;
      b.classList.toggle('on', on);
      if (on) { b.setAttribute('aria-current', 'page'); b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); } else b.removeAttribute('aria-current');
    }
    try { sessionStorage.setItem(KEY, c.id); } catch { /* fine */ }
    if (!quiet) onTurn?.();
  }

  const isOpen = () => el.classList.contains('on');
  // id: the chapter to open at (else the one last read).
  function open(id) {
    if (isOpen()) return;
    const k = list.findIndex(c => c.id === (id ?? want?.()));
    el.classList.add('on');   // first, or the page (not yet laid out) keeps the place it was last scrolled to
    show(k >= 0 ? k : at, true);
    book.focus({ preventScroll: true });
    onOpen?.();
  }
  function close() {
    if (!isOpen()) return;
    el.classList.remove('on');
    document.activeElement?.blur?.();
    onClose?.();
  }

  el.addEventListener('click', e => {
    if (e.target === el) { close(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ch) show(list.findIndex(c => c.id === b.dataset.ch));
    else if (b.dataset.act === 'next') show(at + 1);
    else if (b.dataset.act === 'close') close();
    book.focus({ preventScroll: true });
  });

  // The keys. Ahead of every other listener (capture, on the window), and while the book is open
  // nothing else hears a key go down: not the race, not the start screen's Space.
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!isOpen()) {
      if (e.code === 'KeyG' && !e.repeat) { e.stopImmediatePropagation(); e.preventDefault(); open(); }
      return;
    }
    e.stopImmediatePropagation();
    const line = 90, sheet = page.clientHeight * 0.85;
    const scroll = { ArrowDown: line, ArrowUp: -line, PageDown: sheet, PageUp: -sheet, Space: e.shiftKey ? -sheet : sheet }[e.code];
    const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    e.preventDefault();   // Tab and Enter too: neither may reach a button on the card underneath
    if (e.code === 'Escape' || (e.code === 'KeyG' && !e.repeat)) close();
    else if (e.code === 'ArrowRight' && !e.repeat) show(at + 1);
    else if (e.code === 'ArrowLeft' && !e.repeat) show(at - 1);
    else if (scroll) page.scrollBy({ top: scroll, behavior: e.repeat || e.code.startsWith('Arrow') ? 'auto' : 'smooth' });
    else if (e.code === 'Home') page.scrollTop = 0;
    else if (e.code === 'End') page.scrollTop = page.scrollHeight;
    else if (digit && +digit[2] <= list.length && !e.repeat) show(+digit[2] - 1);
  }, true);

  return { open, close, get on() { return isOpen(); }, get chapter() { return list[at].id; } };
}
