// Pure: number params' bindings (SPEC "Param bindings"): a binding in a few words, the modulate dialog's form and the
// binding it makes, the beat clock's sums, and an LFO shared out as a modulator.
import type { Binding } from '../../../../shared/schemas/look.ts';
import type { Param } from './param-model.ts';

type Shape = NonNullable<Extract<Binding, { mod: 'lfo' }>['shape']>;
export type BindingForm = { mod: '' | Binding['mod']; shape: Shape; rate: string; unit: string; lo: string;
  hi: string; hold: string; amount: string; pace: string; name: string; from: string; to: string; eFrom: string;
  eTo: string; per: string };
export const SHAPES: Shape[] = ['sine', 'tri', 'saw', 'square', 'hold'];

/** A number as the popover writes it: 3 decimals, or 3 significant digits below 1 (0.0025 stays 0.0025). */
export const fmt = (v: number) => String(Math.abs(v) >= 1 ? Math.round(v * 1000) / 1000 : Number(v.toPrecision(3)));
/** Rates in beats with names, cycles a beat for a period of ¼ beat … 4 bars (4 beats a bar). */
const RATES: [string, number][] = [['¼ beat', 4], ['½ beat', 2], ['1 beat', 1], ['1 bar', 0.25],
  ['2 bars', 0.125], ['4 bars', 0.0625]];
/** A rate in beats in words: its name, else "every n beats". */
const rateText = (rate: number) => RATES.find((r) => r[1] === rate)?.[0] ?? `every ${fmt(1 / rate)} beats`;

export const GLYPHS: Record<Shape, string> = { sine: '∿', tri: '⋀', saw: '⟋', square: '⊓', hold: '⌒' };
/** A binding in a few words, with the range it moves through (`r`, the param's; a rotate's is 0..1):
 * "∿ sine ½ beat · −55…95", "◆ storm · 20…160", "⌂ clip envelope · 0…1", "♩ 0.5 a beat". */
export function bindingText(b: Binding, r = { min: 0, max: 1 }) {
  const span = (a: number, z: number) => ` · ${fmt(a)}…${fmt(z)}`;
  if (b.mod === 'lfo') {
    const shape = b.shape || 'sine', c = b.center ?? (r.min + r.max) / 2, d = b.depth ?? (r.max - r.min) / 4;
    const rate = b.unit === 'beats' ? rateText(b.rate ?? 1) : `${fmt(b.rate ?? 1)} Hz`;
    return `${GLYPHS[shape]} ${shape} ${rate}${b.pace ? ` × ${b.pace}` : ''}${span(c - d, c + d)}`;
  }
  if (b.mod === 'beats') return `♩ ${fmt(b.per ?? 1)} a beat`;
  const ends = span(b.from ?? r.min, b.to ?? r.max);
  return b.mod === 'global' ? `◆ ${b.name}${ends}` : `⌂ clip envelope${ends}`;
}

/** The popover's fields for a param's binding (or none yet). An LFO is From/To (stored as centre ± depth); a new one
 * swings a quarter of the range each side of `now` (the field's value), and a beat binding keeps `now` at `bpm`.
 * Global and envelope keep their ends apart. */
export function bindingForm(b: Partial<Binding>, p: Param, globals: string[], now = Number(p.value), bpm = 120)
  : BindingForm {
  const o = b as Record<string, unknown>, ends = (mod: string) => (b.mod === mod
    ? [fmt(Number(o.from ?? p.min)), fmt(Number(o.to ?? p.max))] : [fmt(p.min), fmt(p.max)]);
  const [from, to] = ends('global'), [eFrom, eTo] = ends('envelope'), q = (p.max - p.min) / 4;
  const centre = Number(o.center ?? p.value), depth = Number(o.depth ?? q);
  const [lo, hi] = b.mod === 'lfo' ? [centre - depth, centre + depth]
    : [Math.max(p.min, now - q), Math.min(p.max, now + q)];
  const hz = b.mod === 'lfo' && o.unit !== 'beats', rate = Number(o.rate ?? 0.25);
  return { mod: b.mod || '', shape: SHAPES.includes(o.shape as Shape) ? o.shape as Shape : 'sine',
    rate: hz ? fmt(rate) : String(rate), unit: hz ? 'hz' : 'beats', // in beats exact: 4 bars is 1/16 a beat
    lo: fmt(lo), hi: fmt(hi), hold: fmt(Number(o.hold ?? 0.5)), amount: String(o.amount ?? ''),
    pace: String(o.pace ?? ''),
    name: globals.includes(o.name as string) ? o.name as string : globals[0], from, to, eFrom, eTo,
    per: fmt(Number(o.per ?? now * 60 / bpm)) };
}

/** The binding the popover's fields make (null: its field sets it); a number that does not parse takes its default. */
export function makeBinding(f: BindingForm, p: Param): Binding | null {
  const n = (s: string, d: number) => { const v = parseFloat(s); return Number.isFinite(v) ? v : d; };
  if (f.mod === 'lfo') {
    const lo = n(f.lo, p.min), hi = n(f.hi, p.max);
    return { mod: 'lfo', shape: f.shape, rate: n(f.rate, 1), unit: f.unit === 'beats' ? 'beats' : 'hz',
      center: (lo + hi) / 2, depth: (hi - lo) / 2,
      ...(f.shape === 'hold' ? { hold: Math.min(0.95, Math.max(0, n(f.hold, 0.5))) } : {}),
      ...(f.amount ? { amount: f.amount } : {}), ...(f.pace ? { pace: f.pace } : {}) };
  }
  if (f.mod === 'global') {
    return f.name ? { mod: 'global', name: f.name, from: n(f.from, p.min), to: n(f.to, p.max) } : null;
  }
  if (f.mod === 'beats') return { mod: 'beats', per: n(f.per, 1) };
  return f.mod === 'envelope' ? { mod: 'envelope', from: n(f.eFrom, p.min), to: n(f.eTo, p.max) } : null;
}

/** Does a param take the beat clock: a speed (things a second, or a spin's turns), or a rate a minute. */
export const keepsTime = (key: string, p: Param) => p.kind === 'number'
  && (p.unit === 'minute' || /speed|spin/i.test(key));
/** A clocked speed's label: its count a beat, not a second or a minute ("Speed (clouds a beat)"). */
export const perBeat = (label: string) => label.replace(/\ba (second|minute)\b/, 'a beat');
/** The beats a second at `bpm` (a minute, on a `unit: 'minute'` param): a beat binding is `per` × this. */
export const beatsAt = (bpm: number, p: Param) => (p.unit === 'minute' ? bpm : bpm / 60);

/** A modulator's LFO shared out of a param's (SPEC "Globals"): the macro's 0..1 swing, and the param's binding to it
 * through the same ends, so the param moves exactly as before. */
export function shareLfo(b: Extract<Binding, { mod: 'lfo' }>, p: Param, name: string) {
  const c = b.center ?? Number(p.value), d = b.depth ?? (p.max - p.min) / 4;
  return { mod: { ...b, center: 0.5, depth: 0.5 } as Binding,
    binding: { mod: 'global', name, from: c - d, to: c + d } as Binding };
}
