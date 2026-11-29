// The core's maths, a leaf (it imports nothing): shaping curves, hashing and noise, for pattern code (SPEC "Stdlib")
// and the core alike.

/** Points as [X, Y, Z] lists (frozen where the core hands them out). */
export type Centres = readonly (readonly number[])[];

export const TAU = Math.PI * 2;
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Is v an object (an array too): what lenient reads take fields from. */
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
/** v if an object, else {}: a lenient read's fields. */
export const rec = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {});
export function clamp(v: number, lo = 0, hi = 1) { return v < lo ? lo : v > hi ? hi : v; }
export function fract(x: number) { return x - Math.floor(x); }
export function step(edge: number, x: number) { return x < edge ? 0 : 1; }
/** The smoothstep curve over 0..1: eases in and out. */
export const smooth = (t: number) => t * t * (3 - 2 * t);

export function smoothstep(e0: number, e1: number, x: number) {
  if (e0 === e1) return x < e0 ? 0 : 1;
  return smooth(clamp((x - e0) / (e1 - e0)));
}

/** soft(edge, x, width): an anti-aliased step, 0 below edge − width/2 rising smoothly to 1 above edge + width/2. */
export function soft(edge: number, x: number, width = 0) {
  if (!(width > 0)) return x < edge ? 0 : 1;
  return smooth(clamp((x - edge) / width + 0.5));
}

/** band(x, centre, halfWidth, softness): 1 within halfWidth of centre, 0 beyond, each edge soft over `softness` (a
 * band narrower than that fades rather than flickering on and off). */
export function band(x: number, centre: number, halfWidth: number, softness = 0) {
  return soft(centre - halfWidth, x, softness) - soft(centre + halfWidth, x, softness);
}

export function tri(x: number) { return 1 - Math.abs(2 * (x - Math.floor(x)) - 1); }

/** pulse(x, width): 1 at every whole number, easing to 0 at ±width (so it wraps). */
export function pulse(x: number, width = 0.1) {
  if (!(width > 0)) return 0;
  const d = Math.abs(x - Math.round(x));
  return d >= width ? 0 : smooth(1 - d / width);
}

/** dist(x1, y1, z1, x2, y2, z2), or in 2D dist(x1, y1, x2, y2). */
export function dist(x1: number, y1: number, z1: number, x2: number, y2?: number, z2?: number) {
  if (y2 === undefined) { const dx = z1 - x1, dy = x2 - y1; return Math.sqrt(dx * dx + dy * dy); }
  const dx = x2 - x1, dy = y2 - y1, dz = z2! - z1;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Hashing: stable 32-bit integer mixing (the murmur3 finaliser), the same on every platform.
function fmix(h: number) {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);
function bits(n: number) {
  n = +n;
  if (n === (n | 0)) return fmix(Math.imul(n | 0, 0x9e3779b1) ^ 0x7f4a7c15);
  F64[0] = n;
  return fmix(U32[0] ^ fmix(U32[1] ^ 0x632be5ab));
}
function combine(h: number, n: number) { return fmix(h ^ (bits(n) + 0x9e3779b9 + (h << 6) + (h >>> 2))); }
export function hash(n: number) { return bits(n) / 4294967296; }

export function rand(a: number, b?: number, c?: number) {
  let h = bits(a);
  if (b !== undefined) h = combine(h, b);
  if (c !== undefined) h = combine(h, c);
  return h / 4294967296;
}

// Gradient noise: Perlin's improved noise, with a fixed, seeded permutation table.
const PERM = new Uint8Array(512);
{
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = 0x2545f491;                       // xorshift32 shuffle: the same table everywhere
  for (let i = 255; i > 0; i--) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const j = (s >>> 0) % (i + 1);
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
function grad(h: number, x: number, y: number, z: number) { // one of Perlin's 12 edge gradients, dotted with (x, y, z)
  h &= 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function fade(t: number) { return t * t * t * (t * (t * 6 - 15) + 10); }
function perlin3(x: number, y: number, z: number) {                // about -1..1, 0 on the integer lattice
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
  const X = fx & 255, Y = fy & 255, Z = fz & 255;
  x -= fx; y -= fy; z -= fz;
  const u = x * x * x * (x * (x * 6 - 15) + 10);
  const v = y * y * y * (y * (y * 6 - 15) + 10);
  const w = z * z * z * (z * (z * 6 - 15) + 10);
  const A = PERM[X] + Y, AA = PERM[A] + Z, AB = PERM[A + 1] + Z;
  const B = PERM[X + 1] + Y, BA = PERM[B] + Z, BB = PERM[B + 1] + Z;
  const x1 = x - 1, y1 = y - 1, z1 = z - 1;
  return lerp(
    lerp(lerp(grad(PERM[AA], x, y, z), grad(PERM[BA], x1, y, z), u),
         lerp(grad(PERM[AB], x, y1, z), grad(PERM[BB], x1, y1, z), u), v),
    lerp(lerp(grad(PERM[AA + 1], x, y, z1), grad(PERM[BA + 1], x1, y, z1), u),
         lerp(grad(PERM[AB + 1], x, y1, z1), grad(PERM[BB + 1], x1, y1, z1), u), v),
    w);
}
// Missing axes sit off the lattice so 1D/2D noise never pins to 0.5 at whole numbers.
const NOISE_Y = 0.3713, NOISE_Z = 0.6289;
// perlin3 is roughly ±1 but mostly within ±0.7; stretch so noise() uses the whole 0..1.
const NOISE_GAIN = 0.7;
function noise4(x: number, y: number, z: number, w?: number) {
  if (w === undefined) return perlin3(x, y, z);
  const w0 = Math.floor(w), s = fade(w - w0);
  // Two decorrelated 3D slices, blended smoothly along w.
  const a = perlin3(x + w0 * 31.416, y - w0 * 27.183, z + w0 * 14.142);
  const b = perlin3(x + (w0 + 1) * 31.416, y - (w0 + 1) * 27.183, z + (w0 + 1) * 14.142);
  return lerp(a, b, s);
}

export function noise(x: number, y = NOISE_Y, z = NOISE_Z, w?: number) {
  return clamp(0.5 + NOISE_GAIN * noise4(+x, +y, +z, w));
}

/** fbm: octaves of noise at doubling frequency. */
export function fbm(x: number, y = NOISE_Y, z = NOISE_Z, octaves = 4) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  const n = Math.max(1, Math.min(8, octaves | 0));
  for (let o = 0; o < n; o++) {
    sum += amp * perlin3(x * f + o * 17.17, y * f - o * 9.31, z * f + o * 5.73);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return clamp(0.5 + NOISE_GAIN * 1.45 * sum / norm);
}
