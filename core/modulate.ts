// Param bindings (SPEC "Param bindings"): a param (or a macro) an LFO, the tempo, a global or the clip envelope moves,
// prepared once and read each frame without allocating.
import type { Binding } from '../shared/schemas/look.ts';
import type { PreparedLook, Values } from './globals.ts';
import { clamp, isNum, isObj, rec, smooth, TAU } from './maths.ts';
import type { ParamSchema } from './params.ts';

const SHAPES = ['sine', 'tri', 'saw', 'square', 'hold'];
const MODS: Record<string, number> = { lfo: 0, global: 1, envelope: 2, beats: 3 };
/** Is v a binding ({ mod, … }) rather than a value? */
export const isBinding = (v: unknown): v is Binding => v !== null && typeof v === 'object' && !Array.isArray(v)
  && typeof (v as Binding).mod === 'string';

/** The bound number params, for applyMods; with `turns` (a module's picks.rot), colour params' bound rotates too,
 * 0..1 by default and wrapping rather than held. */
export function paramMods(schema: ParamSchema | undefined, overrides: unknown, turns?: Values) {
  const out: Mod[] = [];
  const o = rec(overrides);
  for (const [key, d] of Object.entries(schema || {})) {
    const own = Object.prototype.hasOwnProperty.call(o, key) ? o[key] : null;
    const turn = turns && d.type === 'color' && isObj(own) ? own.rotate : null;
    const v = d.type === 'number' ? own : turn;
    const m = d.type === 'number' ? modOf(key, v, d.min, d.max, d.value, null)
      : turn ? modOf(key, v, -1e6, 1e6, 0, turns!, 0, 1) : null;
    if (m && d.type === 'number' && d.unit === 'minute') m.per *= 60;     // a speed a minute: per × bpm
    if (m) out.push(m);
  }
  return out;
}

/** A binding prepared for modValue: `key` the param (or macro) it sets, in `into` (null: P), held to lo..hi; `from`,
 * `to` and the depth default over flo..fhi (a rotate's 0..1), the centre to `dv`. Null: not a binding. */
export function modOf(key: string, v: unknown, lo: number, hi: number, dv: number, into: Values | null, flo = lo,
  fhi = hi) {
  if (!isBinding(v) || !(v.mod in MODS)) return null;
  const b = v as Record<string, unknown>, num = (x: unknown, dflt: number) => (isNum(x) ? x : dflt);
  const name = (x: unknown) => (typeof x === 'string' ? x : '');
  return {
    key, into, kind: MODS[v.mod]!, lo, hi, from: num(b.from, flo), to: num(b.to, fhi), name: name(b.name),
    shape: Math.max(0, SHAPES.indexOf(b.shape as string)), rate: num(b.rate, 1), beats: b.unit === 'beats',
    depth: num(b.depth, (fhi - flo) / 4), center: num(b.center, dv), hold: clamp(num(b.hold, 0.5), 0, 0.95),
    per: num(b.per, 1), amount: name(b.amount), pace: name(b.pace),
  };
}

/** −1..1 at phase f (0..1): sine, triangle, saw, square, or hold: from the bottom it eases up, holds, eases down and
 * holds, `hold` the share of the cycle spent holding (half at the top, half at the bottom). */
function lfo(shape: number, f: number, hold: number) {
  switch (shape) {
    case 1: return 1 - 4 * Math.abs(f - 0.5);
    case 2: return 2 * f - 1;
    case 3: return f < 0.5 ? 1 : -1;
    case 4: {
      const r = (1 - hold) / 2, top = r + hold / 2;
      return f < r ? 2 * smooth(f / r) - 1 : f < top ? 1 : f < top + r ? 1 - 2 * smooth((f - top) / r) : -1;
    }
    default: return Math.sin(TAU * f);
  }
}

export type Mod = NonNullable<ReturnType<typeof modOf>>;
/** A bound param's value at show time t, held to its range: `g` the global it reads (0..1), `env` the clip envelope;
 * a `beats` one is per × the tempo. An LFO's `amount` scales its swing by a global (0..1); its `pace` runs its
 * phase at its rate × a fader's value, integrated, so turning the fader never jumps the wave. */
export function modValue(m: Mod, t: number, g: number, env: number, look: PreparedLook) {
  let v;
  if (m.kind === 0) {
    const per = m.rate * (m.beats ? look.bpm / 60 : 1), from = m.beats ? look.beat0 : 0;
    const ph = per * (m.pace ? look.paceAt(m.pace, t) - (from ? look.paceAt(m.pace, from) : 0) : t - from);
    const depth = m.amount ? m.depth * look.normAt(m.amount, t) : m.depth;
    v = m.center + depth * lfo(m.shape, ph - Math.floor(ph), m.hold);
  } else if (m.kind === 3) {
    v = m.per * look.bpm / 60;
  } else {
    v = m.from + (m.to - m.from) * (m.kind === 1 ? g : env);
  }
  return v < m.lo ? m.lo : v > m.hi ? m.hi : v === v ? v : m.lo;
}

/** Each bound param's value this frame into P, a rotate's into its picks (t: show time; env: the clip envelope).
 * No allocation. */
export function applyMods(mods: readonly Mod[], P: Values, t: number, env: number, look: PreparedLook) {
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    (m.into || P)[m.key] = modValue(m, t, m.kind === 1 ? look.norm(m.name) : 0, env, look);
  }
}
