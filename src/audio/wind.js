// The wind in your ears, made in Web Audio from noise so it never repeats and follows the
// apparent wind exactly: a low rush that grows and brightens with the breeze, a hiss of air on
// top once it's fresh, and a thin note in the rigging when it blows. It leans to the side the
// wind is on, so you can hear a tack go through. Runs on the engine's bed bus.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// What the synth plays for an apparent wind (kn, and signed degrees: + on the starboard side).
// gust is a slow wander of about ±1 so a steady breeze still breathes. Pure, for the tests.
export function windVoice(aws, awa = 0, gust = 0) {
  const k = clamp(aws / 28, 0, 1.3), breath = 1 + 0.16 * gust;
  return {
    rush: 0.55 * k ** 1.4 * breath,          // gain of the low body
    cutoff: 200 + 950 * k * breath,          // Hz: its low-pass opens as the wind builds
    hiss: 0.13 * k * k * breath,
    whistle: 0.035 * sstep(15, 30, aws) * breath,
    note: 760 + 34 * aws,                    // Hz: the rigging's note rises with the wind
    pan: 0.32 * Math.sin(awa * Math.PI / 180),
  };
}

export function createWindSynth(audio) {
  let n = null, t = Math.random() * 100;

  function build() {
    const ctx = audio.ctx;
    if (!ctx) return false;
    // Six seconds of pink-ish noise per ear, looped: noise has no seam to hear.
    const len = ctx.sampleRate * 6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filt = (type, f, q) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const gain = () => { const g = ctx.createGain(); g.gain.value = 0; return g; };
    n = {
      body: filt('lowpass', 300, 0.4), rush: gain(),
      air: filt('bandpass', 2600, 0.5), hiss: gain(),
      rig: filt('bandpass', 1100, 11), whistle: gain(),
      pan: ctx.createStereoPanner ? ctx.createStereoPanner() : gain(),
    };
    if (!n.pan.pan) n.pan.gain.value = 1;
    src.connect(n.body).connect(n.rush).connect(n.pan);
    src.connect(n.air).connect(n.hiss).connect(n.pan);
    src.connect(n.rig).connect(n.whistle).connect(n.pan);
    n.pan.connect(audio.bus('bed'));
    src.start();
    n.src = src;
    return true;
  }

  return {
    stop() { if (n) { n.src.stop(); n.pan.disconnect(); n = null; } },
    get voice() { return n && { rush: n.rush.gain.value, hiss: n.hiss.gain.value, whistle: n.whistle.gain.value, cutoff: n.body.frequency.value }; },
    // Every frame: the apparent wind at the boat. level scales the whole thing (0 = silent).
    update(dt, aws, awa, level = 1) {
      if (!n && !build()) return;
      t += dt;
      const gust = (Math.sin(t * 0.83) + Math.sin(t * 2.3 + 1.7) * 0.6 + Math.sin(t * 0.31 + 4)) / 2.2;
      const v = windVoice(aws, awa, gust), now = audio.ctx.currentTime;
      n.rush.gain.setTargetAtTime(v.rush * level, now, 0.25);
      n.body.frequency.setTargetAtTime(v.cutoff, now, 0.25);
      n.hiss.gain.setTargetAtTime(v.hiss * level, now, 0.25);
      n.whistle.gain.setTargetAtTime(v.whistle * level, now, 0.4);
      n.rig.frequency.setTargetAtTime(v.note, now, 0.5);
      n.pan.pan?.setTargetAtTime(v.pan, now, 0.4);
    },
  };
}
