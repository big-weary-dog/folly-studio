// The look's globals as G (SPEC "Globals"): its palette, tempo and macros, and their automation per frame; the
// macros' own bindings are modulate.ts's.
import type { Automation, Globals, Range } from '../shared/schemas/look.ts';
import { clamp, isNum, isObj } from './maths.ts';
import { isBinding, type Mod, modOf, modValue } from './modulate.ts';
import { DEFAULT_PALETTE, type PaletteColours, type PaletteHex, paletteColours } from './palette.ts';
import type { Picture } from './picture.ts';
import { RUN } from './stdlib.ts';

/** G: the look's tempo, palette and macros by name (SPEC "Globals"). */
export type G = { bpm: number, palette: PaletteColours, [macro: string]: number | PaletteColours };
/** P: a module's param values (colours as [r, g, b], choices as their name). */
export type Values = Record<string, number | boolean | number[] | string | Picture>;
type Points = readonly (readonly number[])[];
type MacroMod = NonNullable<NonNullable<Globals['macros']>[string]['mod']>;

export const MAX_MACROS = 16;
export const MAX_LANES = 16;
export const MAX_POINTS = 256;
/** Globals looks once had: still read (energy becomes a macro), never kept. */
export const OLD_GLOBALS: readonly string[] = Object.freeze(['speed', 'level', 'hue', 'saturation', 'energy']);
const MACRO_NAME = /^[a-z][A-Za-z0-9_]{0,31}$/;
/** May `name` be a macro: not one of G's own, nor anything every object has? */
export const macroNameOk = (name: unknown): name is string => typeof name === 'string' && MACRO_NAME.test(name)
  && name !== 'palette' && name !== 'bpm' && !(name in Object.prototype);

type Loaded = { globals?: Globals | null, automation?: Automation | null, layers?: unknown };
/** Does anything in v follow energy: a binding (or a macro's), or code reading G.energy? */
const followsEnergy = (v: unknown): boolean => (typeof v === 'string' ? /\bG\.energy\b/.test(v)
  : Array.isArray(v) ? v.some(followsEnergy) : isObj(v) && ((isBinding(v)
    && (v.mod === 'global' ? v.name === 'energy' : v.mod === 'lfo' && (v.amount === 'energy' || v.pace === 'energy')))
    || Object.values(v).some(followsEnergy)));

/** A look as it plays now: the old globals dropped, and energy, once a global, a macro on the looks that depend on it
 * (store, automate or follow it; its stored value, else 0.5). Looks are read this way, never rewritten. */
export function upgradeGlobals<T extends Loaded>(look: T): T {
  const src = isObj(look.globals) ? look.globals as Globals & Record<string, unknown> : null;
  const lanes = isObj(look.automation) ? look.automation : null;
  if (!OLD_GLOBALS.some((k) => (src && k in src) || (lanes && k !== 'energy' && k in lanes))
    && (src?.macros?.energy || !(lanes?.energy || followsEnergy(src?.macros) || followsEnergy(look.layers)))) {
    return look;
  }
  const { speed: _s, level: _l, hue: _h, saturation: _t, energy, ...g } = src ?? {};
  const { speed: _a, level: _b, hue: _c, saturation: _d, ...automation } = lanes ?? {};
  const wants = isNum(energy) || !!lanes?.energy || followsEnergy(g.macros) || followsEnergy(look.layers);
  const macros = isObj(g.macros) ? g.macros : {};
  if (wants && !macros.energy && Object.keys(macros).length < MAX_MACROS) {
    g.macros = { energy: { value: isNum(energy) ? clamp(energy) : 0.5, min: 0, max: 1 }, ...macros };
  }
  return { ...look, ...src ? { globals: g } : g.macros ? { globals: g } : {},
    ...lanes ? { automation: Object.keys(automation).length ? automation : null } : {} };
}

/** Lenient: a palette, macros: [{ name, value, min, max }]. */
export function normalizeGlobals(g?: Globals | null) {
  const src: Globals = isObj(g) ? g : {};
  const palette: PaletteHex = isObj(src.palette) ? src.palette : DEFAULT_PALETTE;
  const macros: (Range & { name: string, value: number, mod?: MacroMod })[] = [];
  const given = isObj(src.macros) ? src.macros : {};
  for (const [name, m] of Object.entries(given)) {
    if (macros.length >= MAX_MACROS || !macroNameOk(name) || !isObj(m)) continue;
    const min = isNum(m.min) ? m.min : 0, max = isNum(m.max) && m.max > min ? m.max : min + 1;
    const mod = fader(m.mod, given);
    macros.push({ name, min, max, value: isNum(m.value) ? clamp(m.value, min, max) : min, ...mod ? { mod } : {} });
  }
  return { palette, macros };
}

/** A macro's own binding, if it makes it a modulator: an LFO, the tempo or a global, never the clip envelope, and
 * naming only faders (macros without a binding), so a modulator never follows a modulator. */
function fader(b: unknown, macros: Record<string, { mod?: unknown } | undefined>): MacroMod | undefined {
  if (!isBinding(b) || !['lfo', 'beats', 'global'].includes(b.mod)) return undefined;
  const ok = (n: unknown) => typeof n === 'string' && Object.hasOwn(macros, n) && !isBinding(macros[n]?.mod);
  if (b.mod === 'global' && !ok(b.name)) return undefined;
  if (b.mod !== 'lfo') return b as MacroMod;
  const { amount, pace, ...rest } = b;
  return { ...rest, ...ok(amount) ? { amount } : {}, ...ok(pace) ? { pace } : {} };
}

/** A lane's value at t: linear between [t, v] points, held at the ends. */
export function automationAt(points: Points | null | undefined, t: number) {
  if (!points?.length) return NaN;
  const n = points.length;
  if (!(t > points[0][0])) return points[0][1];
  if (t >= points[n - 1][0]) return points[n - 1][1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid][0] <= t) lo = mid; else hi = mid; }
  const a = points[lo], b = points[hi];
  return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
}

/** ∫ from 0 to t of a lane (exact: it is piecewise linear). */
function integral(points: Points, t: number) {
  if (!(t > 0)) return 0;
  let sum = 0, a = 0, fa = automationAt(points, 0);
  for (let i = 0; i < points.length; i++) {
    const b = points[i][0];
    if (b <= a) continue;
    if (b >= t) break;
    sum += (fa + points[i][1]) * (b - a) / 2;
    a = b; fa = points[i][1];
  }
  return sum + (fa + automationAt(points, t)) * (t - a) / 2;
}

/** Playable lanes: known names, finite points sorted by time (ties dropped), values in range. */
function lanesOf(automation: Automation | null | undefined, g: ReturnType<typeof normalizeGlobals>) {
  const lanes: (Range & { name: string, points: Points })[] = [];
  const src = isObj(automation) ? automation : {};
  for (const [name, pts] of Object.entries(src)) {
    const range = g.macros.find((m) => m.name === name);
    if (lanes.length >= MAX_LANES || !range || !Array.isArray(pts)) continue;
    const points = pts.filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1])).slice(0, MAX_POINTS)
      .map((p) => Object.freeze([p[0], clamp(p[1], range.min, range.max)])).sort((a, b) => a[0] - b[0])
      .filter((p, i, all) => i === 0 || p[0] > all[i - 1][0]);
    if (points.length) lanes.push({ name, points: Object.freeze(points), min: range.min, max: range.max });
  }
  return lanes;
}

/** A look's globals and automation for renderFrame (upgradeGlobals: as it plays now). */
export function prepareLook(look?: Loaded & { bpm?: number | null } | null) {
  const now = look ? upgradeGlobals(look) : look, g = normalizeGlobals(now?.globals);
  const lanes = lanesOf(now?.automation, g), bpm = isNum(look?.bpm) && look.bpm > 0 ? look.bpm : 120;
  const G: G = { bpm, palette: paletteColours(g.palette) || paletteColours(DEFAULT_PALETTE)! };
  for (const m of g.macros) G[m.name] = m.value;
  Object.seal(G);
  const ranges = new Map<string, Range>(g.macros.map((m) => [m.name, m] as const));
  const fixed = new Map<string, number>(g.macros.map((m) => [m.name, m.value] as const));
  const laneOf = new Map(lanes.map((l) => [l.name, l.points]));
  // Modulators: macros a binding moves (SPEC "Globals"), unless a lane does.
  const moving = g.macros.flatMap((m) => (m.mod && !laneOf.has(m.name)
    ? [[m.name, modOf(m.name, m.mod, m.min, m.max, m.value, null)!] as const] : []));
  const movingOf = new Map(moving);
  const L = {
    G, g, lanes, bpm, palette: G.palette, beat0: 0, moving,
    norm(name: string) {
      const r = ranges.get(name);
      return r ? clamp(((G[name] as number) - r.min) / (r.max - r.min)) : 0;
    },
    /** A macro at show time t, 0..1 of its range: its lane there, its modulator's value, else its value
     * (integrated clocks). */
    normAt(name: string, t: number): number {
      const r = ranges.get(name), lane = laneOf.get(name), m = lane ? undefined : movingOf.get(name);
      if (!r) return 0;
      return clamp(((lane ? automationAt(lane, t) : m ? L.modAt(m, t) : fixed.get(name)!) - r.min) / (r.max - r.min));
    },
    /** A modulator's binding at show time t. */
    modAt(m: Mod, t: number): number { return modValue(m, t, m.kind === 1 ? L.normAt(m.name, t) : 0, 1, L); },
    /** ∫ from 0 to t of a fader's value, what a `pace` multiplies an LFO's phase by: exact on a lane. */
    paceAt(name: string, t: number): number {
      const lane = laneOf.get(name), f = fixed.get(name);
      return lane ? integral(lane, t) : f !== undefined ? f * t : t;
    },
  };
  return L;
}

export type PreparedLook = ReturnType<typeof prepareLook>;

/** Frame t: G (statics, then automation), RUN. No allocation. */
export function lookFrame(L: PreparedLook, t: number) {
  const G = L.G, g = L.g;
  G.bpm = L.bpm; G.palette = L.palette;
  for (let i = 0; i < g.macros.length; i++) G[g.macros[i].name] = g.macros[i].value;
  for (let i = 0; i < L.lanes.length; i++) G[L.lanes[i].name] = automationAt(L.lanes[i].points, t);
  for (let i = 0; i < L.moving.length; i++) G[L.moving[i][0]] = L.modAt(L.moving[i][1], t);
  RUN.G = G;
  RUN.palette = L.palette;
  RUN.t = t; RUN.look = L;
}
