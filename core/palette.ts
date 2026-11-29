// The look's palette (SPEC "Globals", spec/library "Palettes"): colours by role, and the ramps that walk them in OKLab.
import { type Centres, isObj } from './maths.ts';
import { hex, type RGB } from './colour.ts';
import { fadeInto, lightInto, toLight, valueWithin } from './oklab.ts';

export const PALETTE_ROLES = Object.freeze(['low', 'body', 'accent', 'high'] as const);
export type PaletteRole = (typeof PALETTE_ROLES)[number];
/** A palette as a look holds it: '#rrggbb' lists by role. */
export type PaletteHex = { name?: string } & Partial<Record<PaletteRole, readonly string[]>>;
/** G.palette: frozen [r, g, b] lists by role, and `all` of them low to high. */
export type PaletteColours = { readonly name: string } & Readonly<Record<PaletteRole | 'all', Centres>>;
/** `chapel` from data/palettes.json: what a look without a palette plays in. */
export const DEFAULT_PALETTE: PaletteHex = Object.freeze({ name: 'chapel', low: ['#a30066', '#d40063'],
  body: ['#ff333c', '#fd7f40', '#fcae5c', '#fbd182'], accent: ['#2a39ff', '#2380ff', '#50b3ff'], high: ['#f9e5c4'] });
const MAX_PER_ROLE = 16;
const HEX6 = /^#[0-9a-f]{6}$/i;
const rgbOf = (s: string) => Object.freeze(hex(s));

/** A palette ({ name?, low: ['#hex'], … }) as G.palette: frozen [r, g, b] lists by role, and `all` low to high. */
export function paletteColours(palette?: PaletteHex | null): PaletteColours | null {
  const src = isObj(palette) ? palette : DEFAULT_PALETTE;
  const out: Record<string, unknown> = { name: typeof src.name === 'string' ? src.name.slice(0, 64) : '' };
  const all: (readonly number[])[] = [];
  for (const role of PALETTE_ROLES) {
    const list = Array.isArray(src[role]) ? src[role].filter((c) => typeof c === 'string' && HEX6.test(c)) : [];
    all.push(...(out[role] = Object.freeze(list.slice(0, MAX_PER_ROLE).map(rgbOf))));
  }
  if (!all.length) return src === DEFAULT_PALETTE ? null : paletteColours(DEFAULT_PALETTE);
  out.all = Object.freeze(all);
  return Object.freeze(out) as PaletteColours;
}

function fadeAlong(list: Centres, t: number): RGB {
  const n = list.length;
  if (n === 1 || !(t > 0)) return [list[0][0], list[0][1], list[0][2]];
  const f = (t < 1 ? t : 1) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  return fadeInto(list[i], list[i + 1], f - i, [0, 0, 0]);
}
// A ramp that cannot change (frozen, as each of its colours) is read from a table of its fades' light, unclamped,
// RAMP_STEP even steps a pair of colours: light runs smoothly along a fade, so straight between steps and then clamped
// is within a small fraction of a byte of the fade's light, at a fraction of its cost. Others fade each time.
const RAMP_STEP = 64, RAMPS = new WeakMap<Centres, Float64Array | null>(), FADE = [0, 0, 0];
function rampTable(list: Centres) {
  if (!Object.isFrozen(list) || !list.every(Object.isFrozen)) return null;
  const last = (list.length - 1) * RAMP_STEP, T = new Float64Array(3 * (last + 2));
  for (let j = 0; j <= last; j++) {
    const i = Math.min(list.length - 2, Math.floor(j / RAMP_STEP)), w = j / RAMP_STEP - i, s = list[i + w];
    const c = Number.isInteger(w) ? [toLight(s[0]), toLight(s[1]), toLight(s[2])]
      : lightInto(list[i], list[i + 1], w, FADE);
    T[3 * j] = c[0]; T[3 * j + 1] = c[1]; T[3 * j + 2] = c[2];
  }
  T.copyWithin(3 * (last + 1), 3 * last);            // t = 1 reads one step past the end
  return T;
}
/** The colour t (0..1, clamped) along list, each pair of colours faded in OKLab. */
export function ramp(list: Centres, t: number): RGB {
  const n = list.length;
  if (n === 1 || !(t > 0)) return [list[0][0], list[0][1], list[0][2]];
  let T = RAMPS.get(list);
  if (T === undefined) RAMPS.set(list, T = rampTable(list));
  if (!T) return fadeAlong(list, t);
  const x = (t < 1 ? t : 1) * (n - 1) * RAMP_STEP, j = x | 0, w = x - j, o = 3 * j;
  const at = j / RAMP_STEP, i = Math.min(n - 2, at | 0);
  if (w === 0 && j % RAMP_STEP === 0) { const c = list[at]; return [c[0], c[1], c[2]]; }   // a colour, exact
  return valueWithin([T[o] + (T[o + 3] - T[o]) * w, T[o + 1] + (T[o + 4] - T[o + 1]) * w,
    T[o + 2] + (T[o + 5] - T[o + 2]) * w], list[i], list[i + 1]);
}
