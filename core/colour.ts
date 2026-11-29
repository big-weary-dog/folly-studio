// Colours as pattern code and the core make them (SPEC "Stdlib"): [r, g, b] each 0..1, from '#rrggbb', hsv or a
// grey level; mixed in OKLab (oklab.ts). Each call returns a new array: the stdlib's contract.
import { clamp, TAU } from './maths.ts';
import { fadeInto } from './oklab.ts';

/** A colour: [r, g, b] each 0..1; what patterns may give one as: an array, '#rrggbb' or a grey level. */
export type RGB = [number, number, number];
export type Colour = readonly number[] | string | number;

const HEX_CACHE = new Map<string, RGB>();
export function hex(s: string): RGB {
  let c = HEX_CACHE.get(s);
  if (!c) {
    let h = String(s).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`hex(): not a colour: ${JSON.stringify(s)}`);
    const v = parseInt(h, 16);
    c = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    if (HEX_CACHE.size < 1024) HEX_CACHE.set(s, c);
  }
  return [c[0], c[1], c[2]];
}
/** An [r, g, b] colour (0..1) as '#rrggbb': hex's inverse. */
export const hexOfRgb = (c: readonly number[]) => `#${c.slice(0, 3).map((v) => Math.round(clamp(Number(v) || 0) * 255)
  .toString(16).padStart(2, '0')).join('')}`;
function col(c: Colour): readonly number[] {
  if (typeof c === 'string') return hex(c);
  if (typeof c === 'number') return [c, c, c];
  return c;
}

export function rgb(r: number, g?: number, b?: number): RGB { return g === undefined ? [r, r, r] : [r, g, b!]; }
/** luma(c, o = 0): the Rec. 709 luminance of the rgb at c[o] (alpha aside), so a buffer's pixel reads in place. */
export function luma(c: ArrayLike<number>, o = 0) { return 0.2126 * c[o] + 0.7152 * c[o + 1] + 0.0722 * c[o + 2]; }

export function hsv(h: number, s = 1, v = 1): RGB {
  h = (h - Math.floor(h)) * 6;
  const i = Math.floor(h), f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  switch (i % 6) {
    case 0: return [v, t, p]; case 1: return [q, v, p]; case 2: return [p, v, t];
    case 3: return [p, q, v]; case 4: return [t, p, v]; default: return [v, p, q];
  }
}

export function mix(a: Colour, b: Colour, t: number): number | RGB {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  return fadeInto(col(a), col(b), t, [0, 0, 0] as RGB);   // colours fade in OKLab
}

export function scale(c: Colour, k: number): RGB { c = col(c); return [c[0] * k, c[1] * k, c[2] * k]; }
export function add(a: Colour, b: Colour): RGB {
  a = col(a); b = col(b);
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function gradient(t: number, stops: readonly Colour[]) {
  const n = stops ? stops.length : 0;
  if (n === 0) return [0, 0, 0];
  if (n === 1) return col(stops[0]).slice(0, 3);
  const f = clamp(t) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  return mix(stops[i], stops[i + 1], f - i);
}

/** Inigo Quilez's a + b·cos(2π(c·t + d)), per channel. */
type Channels = number | readonly number[];
export function cosPalette(t: number, a: Channels, b: Channels, c: Channels, d: Channels): RGB {
  const out: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const ai = typeof a === 'number' ? a : a[i], bi = typeof b === 'number' ? b : b[i];
    const ci = typeof c === 'number' ? c : c[i], di = typeof d === 'number' ? d : d[i];
    out[i] = ai + bi * Math.cos(TAU * (ci * t + di));
  }
  return out;
}
