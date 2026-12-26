// What you hear while sailing, mixed every frame from your boat's state so the sound tells you
// what the instruments do: how fast the water's going by, how much wind there is and which side
// it's on, a sail that's luffing or flogging, a rig that's loaded up.
//
//   always on   the wind (synthesized: wind.js), the open sea, water along the hull (a slow lap
//               that gives way to a fast rush), luffing and flogging sailcloth, the rig's hum in
//               a breeze, the winch while a sheet comes in
//   as they     a sail cracking full after a tack, the boom coming across in a gybe, the
//   happen      spinnaker filling and coming down, waves on the bow, creaks when she's pressed.
//               (A sheet running out had a sound too, a second and a half of bright hiss on
//               every tack and bear-away: taken out on 2026-12-25, and the winch turned down.
//               Spray hissed across the deck with every burst, a dozen times in half a minute
//               of beating: taken out on 2026-12-26, and the slaps and thumps halved.)
//   the race    the committee boat's horn and gun (horn.js), a bell as you round a mark, the
//               umpire's whistle, a cheer at the finish
//   music       none before the start, so the sequence is all wind and horns. As you cross the
//               line the under-way music comes in, quietly, under the boat; it plays through,
//               leaves a stretch of plain sailing, and comes round again. At the finish it gives
//               way to the finish sting, and the title theme follows under the results.
//   the venue   gulls everywhere, and each venue's own sounds far off (VENUE_SOUNDS)
//
// mix() and windVoice() are the whole mapping from boat to sound and are pure, so the tests and
// the soundboard (sound.html) use them without a race. Levels here are the mix; each file's own
// loudness is evened out by its trim (tools/sound_levels.py).

import { createWindSynth } from './wind.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const rand = (a, b) => a + Math.random() * (b - a);

// Displacement hull speed (kn) from the boat's length: the speed the water sounds are scaled to.
export const hullSpeed = C => 1.34 * Math.sqrt(C.loa * 3.281 * 0.88);
// Small boats sound lighter and quicker, the Cup boat deeper: a playback rate for her sounds.
export const pitchOf = C => clamp(1.25 - C.loa / 60, 0.85, 1.15);

// Far-off sounds that place each venue, and how often (seconds, a range) each one comes.
const GULLS = [{ name: 'gull_1', every: [14, 34], gain: 0.16 }, { name: 'gull_2', every: [22, 50], gain: 0.2 }];
const WINCH = 0.2;   // the winch at full click (it was 0.3: bright, and heard on every turn toward the wind)
// Music levels (before each file's trim) and timings (s).
const MUSIC = {
  underWay: { gain: 0.4, gap: 35, fadeIn: 5 },   // gap: plain sailing between plays
  sting: { gain: 0.8 },
  after: { gain: 0.38, gap: 8, fadeIn: 3, wait: 9 },   // the theme under the results, `wait` after the sting starts
};

export const VENUE_SOUNDS = {
  nantucket: [{ name: 'bell_buoy', every: [26, 50], gain: 0.3 }, { name: 'ferry_horn', every: [95, 160], gain: 0.22 }],
  galveston: [{ name: 'ship_horn', every: [85, 150], gain: 0.2 }, { name: 'boardwalk', every: [45, 80], gain: 0.14 }],
  sf: [{ name: 'foghorn', every: [32, 48], gain: 0.28 }, { name: 'sea_lions', every: [70, 120], gain: 0.14 }, { name: 'ship_horn', every: [130, 210], gain: 0.16 }],
  auckland: [{ name: 'ferry_horn', every: [90, 150], gain: 0.2 }, { name: 'helicopter', every: [75, 130], gain: 0.3 }],
};

// The continuous mix for one boat: every value is a gain 0..1 unless it says otherwise.
// b: the sim's boat (bsp, aws, twa, heel, trim); view: its boatView (sails' luff and flog); C: its
// class. A luffing sail is loud when it's costing speed (b.trim, the share of polar speed the trim
// is giving, has dropped) and only a murmur when the crew is feathering the main on purpose in a
// blow: then the luffing is right, and the sound shouldn't nag.
export function mix(b, view, C, chop = 1) {
  const s = b.bsp / hullSpeed(C);                 // 0 stopped .. about 1 at hull speed
  const aws = b.aws ?? 0, air = clamp(aws / 22, 0, 1.4);
  const luff = Math.max(view.main.luff, view.jib.luff), flog = Math.max(view.main.flog, view.jib.flog);
  const upwind = 0.25 + 0.75 * sstep(120, 55, Math.abs(b.twa ?? 0));
  const cost = clamp((1 - (b.trim ?? 1)) / 0.12, 0, 1);
  return {
    sea: 0.4,
    hullSlow: 0.55 * sstep(0.04, 0.3, s) * (1 - 0.75 * sstep(0.45, 0.95, s)),
    hullFast: 0.6 * sstep(0.35, 1.05, s),
    hullRate: (0.86 + 0.3 * clamp(s, 0, 1.3)) * pitchOf(C),      // the rush rises in pitch with speed
    luff: 0.5 * luff * (1 - flog) * (0.2 + 0.8 * cost) * (0.25 + 0.75 * Math.min(1, air)),
    flog: 0.55 * flog * (0.3 + 0.7 * Math.min(1, air)),
    rig: 0.35 * sstep(9, 26, aws),
    // Not gains: how hard she's pressed (creaks), and how hard she's hitting the waves (slaps).
    load: clamp(Math.abs(b.heel) / C.heelDepower, 0, 1.4),
    slam: clamp(s, 0, 1.2) * (0.35 + 0.65 * Math.min(1, air)) * chop * upwind,
  };
}

// audio: the engine; horn: the committee boat's (horn.js); cls: your boat's class; venue: where.
export function createSoundscape(audio, { cls, venue, horn }) {
  const L = {
    sea: audio.loop('sea_bed'), hullSlow: audio.loop('hull_slow'), hullFast: audio.loop('hull_fast'),
    luff: audio.loop('sail_luff'), flog: audio.loop('sail_flog'), rig: audio.loop('rig_hum'), winch: audio.loop('winch'),
  };
  const wind = createWindSynth(audio);
  const chop = venue?.sea?.steep ?? 1, pitch = pitchOf(cls);
  // The venue's own sounds come early in a race, then at their own pace.
  const far = [...GULLS, ...(VENUE_SOUNDS[venue?.id] ?? [])].map((s, i) => ({ ...s, left: i < GULLS.length ? rand(5, 20) : rand(8, 26) }));
  for (const name of ['under_way', 'finish_sting']) audio.preload(name);
  let underWay = null, after = null, afterTimer = 0;

  let prev = null, snap = false, pop = false, winch = 0, slap = rand(2, 5), creak = rand(4, 9), slamQuiet = 0;
  let last = null;   // the latest mix, for the soundboard and the tests in the browser

  function update(dt, b, view, live = true) {
    if (!live || dt <= 0) return;
    const m = last = mix(b, view, cls, chop);
    wind.update(dt, b.aws ?? 0, b.awa ?? 0);
    L.sea.set(m.sea, 0.5);
    L.hullSlow.set(m.hullSlow, 0.4);
    L.hullFast.set(m.hullFast, 0.4);
    L.hullSlow.rate(pitch);
    L.hullFast.rate(m.hullRate);
    L.luff.set(m.luff, 0.15);
    L.flog.set(m.flog, 0.08);
    L.rig.set(m.rig, 0.6);

    const air = clamp((b.aws ?? 0) / 22, 0, 1);
    if (prev) {
      // The sails cross: a tack ends with the jib cracking full as it's sheeted home; in a gybe
      // the boom comes over with a thump.
      if (b.mainSide !== prev.mainSide) {
        if (Math.abs(b.awa ?? 0) < 90) snap = true;
        else audio.play('boom_gybe', { gain: 0.4 + 0.35 * air, rate: pitch });
      }
      if (snap && b.jibCross >= 0.8) { snap = false; audio.play('tack_snap', { gain: 0.35 + 0.4 * air, rate: pitch * rand(0.94, 1.06) }); }

      // The spinnaker: it fills with a pop near the top of the hoist, and rustles down.
      if (b.kiteTarget > prev.kiteTarget) pop = true;
      if (b.kiteTarget < prev.kiteTarget) { pop = false; if (b.kite > 0.3) audio.play('kite_drop', { gain: 0.55 }); }
      if (pop && b.kite >= 0.7) { pop = false; audio.play('kite_hoist', { gain: 0.4 + 0.3 * air, rate: pitch }); }

      // Sheets: the winch clicks, quietly, while one comes in (yours or the crew's). Easing one
      // makes no sound.
      const dMain = (b.main - prev.main) / dt, dJib = (b.jib - prev.jib) / dt;
      winch += (sstep(0.04, 0.14, Math.max(-dMain, -dJib)) - winch) * Math.min(1, dt / 0.08);
      L.winch.set(WINCH * winch, 0.04);

      // Waves on the bow: light slaps here, one every ten seconds or so on a beat; the heavy
      // ones come with the spray you can see (slam()).
      if (m.slam > 0.12) {
        slap -= dt * m.slam;
        if (slap <= 0) {
          slap = rand(4.5, 9.5);
          audio.play('bow_slap_1', { gain: 0.15 + 0.3 * Math.min(1, m.slam), rate: pitch * rand(0.9, 1.1), pan: (b.awa >= 0 ? 1 : -1) * 0.25 });
        }
      }

      // Creaks: now and then while she's pressed, and when the heel changes fast (a gust, a tack).
      const dHeel = Math.abs(b.heel - prev.heel) / dt;
      creak -= dt * (Math.max(0, m.load - 0.3) + Math.min(2, dHeel / 6));
      if (creak <= 0) {
        creak = rand(4, 10);
        audio.play(Math.random() < 0.5 ? 'creak_1' : 'creak_2', { gain: 0.16 + 0.26 * Math.min(1, m.load), rate: pitch * rand(0.9, 1.1), pan: rand(-0.2, 0.2) });
      }
    }
    slamQuiet -= dt;
    prev = { mainSide: b.mainSide, kiteTarget: b.kiteTarget, main: b.main, jib: b.jib, heel: b.heel };

    for (const s of far) {
      s.left -= dt;
      if (s.left > 0) continue;
      s.left = rand(...s.every);
      audio.play(s.name, { gain: s.gain * rand(0.7, 1.2), rate: rand(0.96, 1.04), pan: rand(-0.7, 0.7) });
    }
  }

  return {
    wind, loops: L,
    get mix() { return last; },
    update,
    stop() {
      wind.stop();
      for (const l of Object.values(L)) l.stop();
      clearTimeout(afterTimer);
      underWay?.stop(0.3);
      after?.stop(0.3);
    },
    // Your bow goes into a wave and throws spray (src/render/spray.js says when, and how hard).
    // The spray itself is silent; the thump of the bow comes with one burst in every few, so a
    // long beat doesn't turn into a drum.
    slam(strength) {
      const k = Math.min(1, strength / 1.4);
      if (slamQuiet <= 0) { slamQuiet = rand(7, 12); audio.play('bow_slap_2', { gain: 0.2 + 0.3 * k, rate: pitch * rand(0.92, 1.08) }); }
    },
    // A race event (src/sim/race.js). near: 1 for a boat alongside you .. 0 for one out of
    // earshot, for the events that are about somebody else.
    event(e, near = 0) {
      const me = e.id === 0;
      switch (e.type) {
        case 'signal': horn.signal(e); break;
        case 'recall': horn.recall(); break;
        case 'start': if (me && !underWay) underWay = audio.music('under_way', MUSIC.underWay); break;
        case 'round': if (me) audio.play('ship_bell', { gain: 0.45 }); break;
        case 'finish':
          if (!me) break;
          horn.finish();
          audio.play('cheer', { gain: 0.4, at: 0.5 });
          underWay?.stop(1.2);
          audio.music('finish_sting', MUSIC.sting);
          clearTimeout(afterTimer);
          afterTimer = setTimeout(() => { after = audio.music('title_theme', MUSIC.after); }, MUSIC.after.wait * 1000);
          break;
        case 'penalty':
          if (me || e.other === 0) audio.play('hull_thud', { gain: 0.7 });
          if (me || near > 0.05) audio.play('whistle', { gain: me ? 0.5 : 0.3 * near, at: me ? 0.35 : 0, pan: me ? 0 : rand(-0.5, 0.5) });
          break;
        case 'penaltyDone': if (me) audio.play('whistle_done', { gain: 0.35 }); break;
        case 'cleared': if (me) audio.play('whistle_done', { gain: 0.3 }); break;
        case 'missed': if (me) audio.play('knock', { gain: 0.6 }); break;
        default:
      }
    },
  };
}
