// The committee boat's horn and gun. The horn is made in Web Audio (no sound file), so its
// blasts can be any length; the gun is a recorded shot (assets/audio/gun.mp3), with a synthesized
// one behind it for when the file isn't there. Both play on the game's audio engine
// (src/audio/engine.js), which is silent until the first click or key press.

export function createHorn(audio) {
  let out = null;
  // The horn's own level, into the world's one-shot bus.
  function live() {
    const ctx = audio.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    if (!out) {
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(audio.bus('fx'));
    }
    return ctx;
  }

  // An air horn: two detuned sawtooths a minor third apart through a low-pass, with a quick
  // attack and release. Heard from the start area, so it's soft and a little muffled.
  function blast(seconds, at = 0) {
    const ctx = live();
    if (!ctx) return;
    const t0 = ctx.currentTime + at;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1300;
    filter.Q.value = 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(0.32, t0 + 0.04);
    env.gain.setValueAtTime(0.32, t0 + seconds - 0.12);
    env.gain.linearRampToValueAtTime(0, t0 + seconds);
    filter.connect(env).connect(out);
    for (const f of [233, 277.5, 234.2]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      o.start(t0);
      o.stop(t0 + seconds + 0.05);
    }
  }

  // The synthesized gun: a burst of filtered noise with a fast decay.
  function synthGun(at = 0) {
    const ctx = live();
    if (!ctx) return;
    const t0 = ctx.currentTime + at, n = Math.round(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.16));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const env = ctx.createGain();
    env.gain.value = 0.9;
    src.connect(filter).connect(env).connect(out);
    src.start(t0);
  }
  const gun = () => { if (!audio.play('gun', { gain: 0.9 })) synthGun(); };

  return {
    blast, synthGun, gun,
    // A race signal from race.js: { horns, long, gun }.
    signal(s) {
      if (s.gun) gun();
      for (let k = 0; k < (s.horns || 1); k++) blast(s.long ? 1.6 : 0.75, (s.gun ? 0.05 : 0) + k * 1.1);
    },
    recall() { blast(0.75, 1.3); },   // the X flag's second horn, just after the gun
    finish() { blast(0.5); },          // a short toot as you cross the line
  };
}
