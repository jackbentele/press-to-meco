// The game's sound, on Web Audio: one context, a few mixing buses, and the files listed in
// assets/audio/sounds.json. Everything here is lazy and forgiving. Browsers only let a page make
// sound after a click or key press, so nothing exists until unlock() runs from one; before that,
// and wherever audio isn't available or a file hasn't loaded, every call is silent and returns
// null. Callers never need to check.
//
//   bed    the continuous world: wind, water, sails (src/audio/soundscape.js)
//   fx     one-shots in the world: horn, gun, slaps, whistles
//   music  the title theme, the under-way music and the finish sting
//   ui     menu ticks
//
// bed and fx run through `world`, which pause() fades out; music drops back and ui carries on.
// The volume (- and =), sound on / off (V) and music on / off (B) are kept in the browser.

const VOL = 'ptm.volume', MUTE = 'ptm.muted', MUSIC = 'ptm.music';
const PAUSED_MUSIC = 0.45;   // the music's level while the race is paused
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* a private window: fine */ } };

const PAD = 0.03;     // s cut from each end of a loop: an mp3 decodes with a sliver of silence there
const BLEND = 0.4;    // s of a loop's tail blended into its head, so it comes round without a seam

export function createAudio({ base = './assets/audio/' } = {}) {
  let ctx = null, master = null, world = null;
  const buses = {};
  let defs = null, defsAsked = null, loading = null;
  const buffers = new Map();   // name → AudioBuffer (loops already made seamless)
  const pending = new Map();   // name → Promise<AudioBuffer | null>
  const starters = new Set();  // loops and music waiting for the context or their file
  const saved = parseFloat(read(VOL));
  let volume = Number.isFinite(saved) ? clamp(saved, 0, 1) : 0.8;
  let muted = read(MUTE) === '1', musicOn = read(MUSIC) !== '0', paused = false;

  const level = () => (muted ? 0 : volume * volume);   // squared: even steps sound even
  const musicLevel = () => (musicOn ? 1 : 0) * (paused ? PAUSED_MUSIC : 1);
  const ramp = (param, v, tau = 0.05) => { param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(v, ctx.currentTime, tau); };

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.onstatechange = () => { if (ctx.state === 'running') kick(); };
    // A soft limiter on the way out, so a gun over a gust over a slap doesn't clip.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9; limit.knee.value = 9; limit.ratio.value = 8;
    limit.attack.value = 0.004; limit.release.value = 0.22;
    limit.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = level();
    master.connect(limit);
    world = ctx.createGain();
    world.gain.value = paused ? 0 : 1;
    world.connect(master);
    for (const [name, into] of [['bed', world], ['fx', world], ['music', master], ['ui', master]]) {
      buses[name] = ctx.createGain();
      buses[name].connect(into);
    }
    buses.music.gain.value = musicLevel();
  }

  // Call from a click or key press. Safe to call on every one, and once at boot too: the context
  // it makes then stays suspended until the first click or key, but the files load meanwhile.
  function unlock() {
    try {
      if (!ctx) build();
      if (ctx.state !== 'running' && !document.hidden) ctx.resume();   // Safari also has 'interrupted'
    } catch { ctx = null; }
    if (ctx) { load(); kick(); }
    return !!ctx;
  }

  // A hidden tab makes no sound (the race pauses itself there too).
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  const fetchDefs = () => (defsAsked ??= fetch(`${base}sounds.json`).then(r => r.json()).then(d => (defs = d.sounds)));

  // A loop's tail is blended into its head (equal power: the two are unrelated noise), so the
  // buffer's last sample runs straight on into its first.
  function seamless(buf) {
    const sr = buf.sampleRate, skip = Math.round(PAD * sr), n = buf.length - 2 * skip;
    const x = Math.min(Math.round(BLEND * sr), n >> 2), len = n - x;
    const out = ctx.createBuffer(buf.numberOfChannels, len, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const a = buf.getChannelData(c), o = out.getChannelData(c);
      for (let i = 0; i < len; i++) o[i] = a[skip + i];
      for (let i = 0; i < x; i++) {
        const k = (i / x) * Math.PI / 2;
        o[i] = a[skip + i] * Math.sin(k) + a[skip + len + i] * Math.cos(k);
      }
    }
    return out;
  }

  function fetchBuffer(name) {
    if (pending.has(name)) return pending.get(name);
    const p = fetch(`${base}${name}.mp3`)
      .then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(buf => {
        const made = defs[name]?.kind === 'loop' ? seamless(buf) : buf;
        buffers.set(name, made);
        kick();
        return made;
      })
      .catch(err => { console.warn(`sound ${name} didn't load`, err); return null; });
    pending.set(name, p);
    return p;
  }

  // Fetch and decode every loop and one-shot (music waits until it's asked for).
  function load() {
    if (!ctx) return Promise.resolve();
    loading ??= fetchDefs()
      .then(d => Promise.all(Object.keys(d).filter(n => d[n].kind !== 'music').map(fetchBuffer)))
      .catch(err => console.warn("the sound list didn't load", err));
    return loading;
  }

  // Loops and music start as soon as the context and their file are both there.
  function kick() { for (const start of [...starters]) if (start()) starters.delete(start); }

  const trimOf = name => defs?.[name]?.trim ?? 1;

  // Play a one-shot now (or `at` seconds from now). Returns its source, or null if it can't play.
  function play(name, { bus = 'fx', gain = 1, rate = 1, pan = 0, at = 0 } = {}) {
    const buf = ctx && buffers.get(name);
    if (!buf || ctx.state !== 'running') return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain * trimOf(name);
    src.connect(g);
    let tail = g;
    if (pan && ctx.createStereoPanner) {
      tail = ctx.createStereoPanner();
      tail.pan.value = clamp(pan, -1, 1);
      g.connect(tail);
    }
    tail.connect(buses[bus]);
    src.start(ctx.currentTime + at);
    return src;
  }

  // A loop that runs for good at a gain you keep setting. It starts silent, from a random point
  // (so layered loops never line up), once its file is in.
  function loop(name, { bus = 'bed' } = {}) {
    let src = null, g = null, want = 0, rate = 1;
    const start = () => {
      const buf = ctx && buffers.get(name);
      if (!buf) return false;
      src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(buses[bus]);
      src.start(0, Math.random() * buf.duration);
      ramp(g.gain, want * trimOf(name), 0.3);
      return true;
    };
    if (!start()) starters.add(start);
    return {
      name,
      get playing() { return !!src; },
      get level() { return want; },
      // gain 0..1 (before the file's trim); tau: seconds to get most of the way there.
      set(v, tau = 0.12) { want = v; if (g) ramp(g.gain, v * trimOf(name), tau); },
      rate(r, tau = 0.2) { rate = r; if (src) ramp(src.playbackRate, r, tau); },
      stop() { starters.delete(start); if (src) { try { src.stop(); } catch { /* never started */ } src.disconnect(); src = null; g = null; } },
    };
  }

  // A piece of music: loaded when first asked for, played once, or over and over with `gap`
  // seconds of quiet between plays. stop(fade) fades it out for good.
  function music(name, { gain = 1, gap = null, fadeIn = 0.02 } = {}) {
    let g = null, src = null, stopped = false, again = 0;
    const playOnce = () => {
      const buf = buffers.get(name);
      src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(g);
      src.start();
      // The next play is timed from this one's real end, not from a wall-clock timer: a hidden
      // tab or a pause suspends the context mid-piece, and a timer would start a second copy
      // over the first.
      const mine = src;
      src.onended = () => { if (!stopped && gap !== null && src === mine) again = setTimeout(() => { if (!stopped) playOnce(); }, gap * 1000); };
    };
    const start = () => {
      if (stopped) return true;
      if (!ctx || !defs) return false;
      if (!buffers.has(name)) { fetchBuffer(name); return false; }
      if (ctx.state !== 'running') return false;
      g = ctx.createGain();
      g.gain.value = 0;
      g.connect(buses.music);
      g.gain.linearRampToValueAtTime(gain * trimOf(name), ctx.currentTime + fadeIn);
      playOnce();
      return true;
    };
    if (ctx) fetchDefs().then(kick);
    if (!start()) starters.add(start);
    return {
      get playing() { return !!src && !stopped; },
      // A new level (before the file's trim), reached over about `tau` seconds.
      set(v, tau = 0.5) { gain = v; if (g && !stopped) ramp(g.gain, v * trimOf(name), tau); },
      stop(fade = 1.5) {
        stopped = true;
        clearTimeout(again);
        starters.delete(start);
        if (!g) return;
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(0, t + fade);
        try { src.stop(t + fade + 0.05); } catch { /* already over */ }
      },
    };
  }

  return {
    get ctx() { return ctx; },
    get defs() { return defs; },
    get volume() { return volume; },
    get muted() { return muted; },
    get musicOn() { return musicOn; },
    get running() { return !!ctx && ctx.state === 'running'; },
    has: name => buffers.has(name),
    bus: name => buses[name] ?? null,
    unlock, load, play, loop, music,
    // Have a piece of music decoded ahead of time, so it starts on the beat it's asked for.
    preload(name) { if (ctx) fetchDefs().then(() => fetchBuffer(name)).catch(() => {}); else starters.add(() => { if (!ctx || !defs) return false; fetchBuffer(name); return true; }); },
    // The world's sound stops with its clock; the music drops back, and menu ticks carry on.
    pause(on) {
      paused = on;
      if (!world) return;
      ramp(world.gain, on ? 0 : 1, on ? 0.06 : 0.25);
      ramp(buses.music.gain, musicLevel(), 0.3);
    },
    setMusic(on) {
      musicOn = on;
      write(MUSIC, on ? '1' : '0');
      if (buses.music) ramp(buses.music.gain, musicLevel(), 0.3);
      return musicOn;
    },
    setVolume(v) {
      volume = clamp(v, 0, 1);
      write(VOL, volume.toFixed(2));
      if (master) ramp(master.gain, level());
      return volume;
    },
    setMuted(on) {
      muted = on;
      write(MUTE, on ? '1' : '0');
      if (master) ramp(master.gain, level());
      return muted;
    },
  };
}
