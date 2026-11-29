// Pure: a module's params as controls (SPEC "Pattern code"): the schema entry a control shows, which rows show, and
// what upgrade() changed.
import type { ParamValue } from '../../../../shared/schemas/look.ts';
import { isBinding } from '../../../../core/modulate.ts';
import { hexOfRgb } from '../../../../core/colour.ts';
import { paramControls, type ParamControls, readText } from '../../../../core/params.ts';
import { type Picture, readPicture } from '../../../../core/picture.ts';
import { humanize } from '../kit/format.ts';

export interface Param extends ParamControls { kind: 'number' | 'color' | 'toggle' | 'choice' | 'picture' | 'text';
  value: number | string | boolean | Picture;
  label: string; min: number; max: number; step: number; options: string[]; blend?: 'smooth' | 'step'; help?: string;
  unit?: 'minute'; soft?: [number, number]; lines?: boolean; petals?: boolean; cells?: boolean }

/** A choice option as the UI says it: the library's directions (SPEC "Directions") with arrows, else humanized. */
const DIRECTION_TEXT: Record<string, string> = { up: 'Up ↑', down: 'Down ↓', right: 'Across →', left: 'Across ←',
  back: 'Front → back', front: 'Back → front', out: 'Out from the centre', in: 'In to the centre',
  clockwise: 'Clockwise ↻', counterclockwise: 'Counterclockwise ↺', along: 'Along the strands',
  'orbit-clockwise': 'Orbit, clockwise from above', 'orbit-counterclockwise': 'Orbit, counterclockwise from above' };
export const optionText = (key: string, options: string[]) => (options.every((o) => o in DIRECTION_TEXT)
  ? DIRECTION_TEXT[key] : humanize(key));

/** A conditional row reads the same defaults and validated choices as the controls themselves. */
export function visibleParams(entries: [string, Param][], values: Record<string, ParamValue>) {
  const specs = new Map(entries);
  return entries.filter(([, p]) => !p.showWhen || Object.entries(p.showWhen).every(([name, allowed]) => {
    const other = specs.get(name);
    if (!other) return false;
    const { bound, value } = shownValue(other, values, name);
    return bound || allowed.includes(value as string | number | boolean);
  }));
}

const HEX = /^#[0-9a-f]{6}$/i;

/** One entry of the core's schema (normalizeParams) as a control, or null. */
export function normaliseParam(key: string, raw: unknown): Param | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>, label = typeof r.label === 'string' ? r.label : humanize(key), v = r.value;
  const base = { ...paramControls(r), label, min: 0, max: 1, step: 1, options: [],
    ...typeof r.help === 'string' && r.help ? { help: r.help } : {} };
  if (r.type === 'color') {
    return { ...base, kind: 'color', value: typeof v === 'string' ? v : toHex(v),
      ...(r.blend === 'smooth' || r.blend === 'step' ? { blend: r.blend } : {}) };
  }
  if (r.type === 'toggle') return { ...base, kind: 'toggle', value: !!v };
  if (r.type === 'picture') {
    const pic = readPicture(v);
    return pic && { ...base, kind: 'picture', value: pic };
  }
  if (r.type === 'text') {
    return { ...base, kind: 'text', value: readText(v) ?? '', ...r.lines === true ? { lines: true } : {},
      ...r.petals === true ? { petals: true } : {}, ...r.cells === true ? { cells: true } : {} };
  }
  if (r.type === 'choice' && Array.isArray(r.options) && r.options.length) {
    const options = r.options.map(String);
    return { ...base, kind: 'choice', value: options.includes(v as string) ? v as string : options[0], options };
  }
  if (typeof v !== 'number') return null;
  const min = Number.isFinite(r.min) ? r.min as number : 0, max = Number(r.max) > min ? r.max as number : min + 1;
  const x = (max - min) / 200, p = 10 ** Math.floor(Math.log10(x)), nice = (x / p < 2 ? 1 : x / p < 5 ? 2 : 5) * p;
  return { ...base, kind: 'number', value: v, min, max, step: Number(r.step) > 0 ? r.step as number : nice,
    ...(Array.isArray(r.soft) && r.soft.length === 2 && r.soft.every(Number.isFinite)
      && r.soft[0] >= min && r.soft[1] <= max && r.soft[0] < r.soft[1]
      ? { soft: [r.soft[0], r.soft[1]] as [number, number] } : {}),
    ...(r.unit === 'minute' ? { unit: 'minute' as const } : {}) };
}

/** A colour value ('#rrggbb' or [r, g, b] 0..1) as '#rrggbb'. */
function toHex(v: unknown) {
  if (typeof v === 'string' && HEX.test(v)) return v.toLowerCase();
  return Array.isArray(v) && v.length >= 3 ? hexOfRgb(v) : '#ffffff';
}

/** What a control shows for a module's value: its own, the code's default, or none while a binding moves it. */
export function shownValue(p: Param, values: Record<string, ParamValue>, key: string) {
  const has = Object.hasOwn(values, key), v = values[key];
  if (p.kind === 'number') {
    const bound = has && isBinding(v);
    return { has, bound, value: bound ? NaN : has && Number.isFinite(Number(v)) ? Number(v) : p.value };
  }
  if (!has) return { has, bound: false, value: p.value };
  if (p.kind === 'picture') return { has, bound: false, value: readPicture(v) ?? p.value };
  if (p.kind === 'text') return { has, bound: false, value: readText(v) ?? p.value as string };
  const own = p.kind === 'color' ? toHex(v) : p.kind !== 'choice' ? !!v : p.options.includes(v as string) ? v : p.value;
  return { has, bound: false, value: own as string | boolean };
}

/** What upgrade() changed (spec/library "Pattern code"), for the params the schema declares whose saved value is
 * still what it changed (an edit since wins): the sandbox's report, so untrusted. */
export function upgradedOf(up: unknown, schema: Record<string, unknown> | null, saved: Record<string, unknown>) {
  const json = (v: unknown) => JSON.stringify(v);
  return Object.fromEntries(Object.entries(up && typeof up === 'object' ? up : {})
    .filter(([k, v]) => schema && k in schema && Array.isArray(v) && json(v[0]) === json(saved[k]))
    .map(([k, v]) => [k, v[1]])) as Record<string, ParamValue>;
}
