// Seeded randomness for the sim. Everything random in a race comes from here, so the same
// ?seed= gives the same wind, puffs and AI on every machine. Pure integer hashing plus a
// little float maths: no Math.random, no DOM.

// String or number seed → 32-bit unsigned int.
export function seedOf(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0) || 1;
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) || 1;
}

// mulberry32: small, fast, good enough for gameplay. next() is in [0, 1).
export function makeRng(seed) {
  let s = seedOf(seed);
  const next = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: n => Math.floor(next() * n),
    sign: () => (next() < 0.5 ? -1 : 1),
  };
}

// Stateless hash of a seed and up to three integers → [0, 1). Used for lattice noise and for
// anything that must be a pure function of (seed, index), such as the n-th puff's spawn point.
export function hash(seed, a = 0, b = 0, c = 0) {
  let h = seed ^ Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9E3779B1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = t => t * t * t * (t * (t * 6 - 15) + 10);   // quintic smoothstep: C2, no grid seams

// 3D value noise in [-1, 1]. x, y are space and z is usually slow time, so the field evolves.
export function noise3(seed, x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const n = (i, j, k) => hash(seed, xi + i, yi + j, zi + k);
  const x00 = l(n(0, 0, 0), n(1, 0, 0), u), x10 = l(n(0, 1, 0), n(1, 1, 0), u);
  const x01 = l(n(0, 0, 1), n(1, 0, 1), u), x11 = l(n(0, 1, 1), n(1, 1, 1), u);
  return 2 * l(l(x00, x10, v), l(x01, x11, v), w) - 1;
}

// Layered noise: octaves of noise3 at doubling frequency and halving amplitude, normalised
// back to roughly [-1, 1].
export function fbm3(seed, x, y, z, octaves = 3) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(seed + o * 1013, x * f, y * f, z * f);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}
