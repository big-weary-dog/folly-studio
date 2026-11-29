// The stdlib pattern code sees as globals (SPEC "Stdlib"), and RUN, what the frame being rendered shares with pattern
// code. The names live by concern (maths.ts, colour.ts, palette.ts, directions.ts, place.ts, links.ts); here they
// are gathered, with those that read the frame.
import { add, cosPalette, gradient, hex, hsv, luma, mix, rgb, scale } from './colour.ts';
import { DIRECTIONS, toward } from './directions.ts';
import type { G, PreparedLook } from './globals.ts';
import { links, rowOrder, waveStep, wireDistance } from './links.ts';
import {
  band, type Centres, clamp, dist, fbm, fract, hash, noise, pulse, rand, smoothstep, soft, step, TAU, tri,
} from './maths.ts';
import { DEFAULT_PALETTE, type PaletteColours, type PaletteRole, paletteColours, ramp } from './palette.ts';
import { move, slide, turn } from './place.ts';

const ORIGIN: Centres = Object.freeze([Object.freeze([0, 0, 0]), Object.freeze([0, 0, 0])]);
/** Set by renderFrame for pal(), palette(), centres(), extent() and clock(): the frame's show time t (which
 * is pattern time) and the look (a PreparedLook); dt, the running module's pixel's time offset (an instance's p.dt). */
export const RUN: { G: G | null, palette: PaletteColours,
  scene: { centresOf(tag: string): Centres, extent: Centres } | null, extent: Centres, t: number, dt: number,
  look: PreparedLook | null, frame: number } = {
  G: null, palette: paletteColours(DEFAULT_PALETTE)!, scene: null, extent: ORIGIN, t: 0, dt: 0, look: null,
  frame: 0 };

/** pal(role, t): t 0..1 across a role's colours (unknown or empty: body). */
export function pal(role: string, t = 0) {
  const p = RUN.palette;
  let list = p[role as PaletteRole];
  if (!list || !list.length) list = p.body.length ? p.body : p.all;
  return ramp(list, t);
}

export function palette(t: number) { return ramp(RUN.palette.all, t); }

/** The beat's phase 0..1 at show time t, counted from the look's downbeat (beat0). */
function beat(t: number, bpm = 120) { const x = (t - (RUN.look?.beat0 ?? 0)) * bpm / 60; return x - Math.floor(x); }

/** centres(tag): [X, Y, Z] of each of the rig's groups tagged `tag` (frozen; [] before the first frame). */
const NONE: Centres = Object.freeze([]);
function centres(tag: string) { return RUN.scene ? RUN.scene.centresOf(String(tag)) : NONE; }
/** extent(): the running layer's pixels' bounds in metres, [[X0, Y0, Z0], [X1, Y1, Z1]] (frozen; lx ly lz map them
 * to 0..1), so a pattern can place a point from centres() in its layer and size itself to it; extent('rig'): the
 * whole rig's (x y z map them). */
function extent(of?: string) { return of === 'rig' ? RUN.scene?.extent ?? ORIGIN : RUN.extent; }

/** Everything pattern code sees as globals. */
export const STDLIB = Object.freeze({
  PI: Math.PI, TAU, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  atan2: Math.atan2, abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil,
  round: Math.round, sqrt: Math.sqrt, pow: Math.pow, exp: Math.exp, log: Math.log, hypot: Math.hypot, sign: Math.sign,
  clamp, fract, mix, step, smoothstep, soft, band, tri, pulse, hash, rand, noise, fbm,
  hsv, rgb, hex, luma, scale, add, gradient, cosPalette, pal, palette, centres, extent, beat, dist, DIRECTIONS, toward,
  move, turn, slide, links, waveStep, wireDistance, rowOrder,
});
export const STDLIB_NAMES = Object.freeze(Object.keys(STDLIB));
