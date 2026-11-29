// A module's params (SPEC "Pattern code"): the schema its code declares, read into a JSON-safe one with its controls'
// presentation hints (which runtime resolution ignores, spec/library.md); its values P from saved overrides; and
// saved params as the code's own upgrade() reads them now.
import type { Compiled } from './compile.ts';
import type { Values } from './globals.ts';
import { isNum, isObj, rec } from './maths.ts';
import { isBinding } from './modulate.ts';
import { type PickBlend, pickColour, pickText, readPick } from './picks.ts';
import { EMPTY_PICTURE, type Picture, pictureProblem, readPicture } from './picture.ts';

// Presentation hints, JSON-safe; runtime resolution ignores them (spec/library.md).
type Conditions = Record<string, (string | boolean | number)[]>;
export type ParamControls = { showWhen?: Conditions };
const scalar = (v: unknown) => typeof v === 'string' || typeof v === 'boolean' || isNum(v);

/** A param's hints: showWhen, up to 16 params each with up to 16 values it shows for; dropped whole if any is off. */
export function paramControls(raw: Record<string, unknown>): ParamControls {
  const w = raw.showWhen, entries = isObj(w) && !Array.isArray(w) ? Object.entries(w) : [];
  if (!entries.length || entries.length > 16 || !entries.every(([, v]) => Array.isArray(v) && v.length
    && v.length <= 16 && v.every(scalar))) return {};
  return { showWhen: Object.fromEntries(entries.map(([k, v]) => [k, [...v as Conditions[string]]])) };
}

/** A pattern's params as its controls show them (SPEC "Pattern code"). */
type ParamSpec = { label?: string, help?: string } & ParamControls & (
  { type: 'number', value: number, min: number, max: number, soft?: [number, number], step?: number, unit?: 'minute' }
  | { type: 'toggle', value: boolean } | { type: 'color', value: string, blend?: PickBlend }
  | { type: 'choice', value: string, options: string[] } | { type: 'picture', value: Picture }
  | { type: 'text', value: string, lines?: true, petals?: true, cells?: true });
export type ParamSchema = Record<string, ParamSpec>;
/** The longest `help` a param keeps (SPEC "Pattern code"). */
const HELP_MAX = 300;
/** The params every source has, which the core applies to what pixel() returns (SPEC "Pattern code"); a source that
 * declares one of its own name applies its own. */
export const SOURCE_PARAMS: Readonly<ParamSchema> = Object.freeze({ brightness: { type: 'number', value: 1, min: 0,
  max: 1, step: 0.01, label: 'Brightness',
  help: 'How bright the source is, its colours scaled toward black. 1 is as drawn; lower dims it under the rest.' } });
/** A source's params and then the SOURCE_PARAMS it does not declare itself. */
export const withSourceParams = <T extends object>(params: T): T & ParamSchema => ({ ...params, ...Object.fromEntries(
  Object.entries(SOURCE_PARAMS).filter(([n]) => !(n in params)).map(([n, d]) => [n, { ...d }])) });

const CHOICE = /^[a-z][a-z0-9-]{0,31}$/;
/** A text param's longest value (SPEC "Pattern code"). */
export const TEXT_MAX = 256;
/** A text param's value: printable ASCII, at most TEXT_MAX characters, else null. */
export const readText = (v: unknown) => (typeof v === 'string' && v.length <= TEXT_MAX && /^[ -~]*$/.test(v) ? v
  : null);

/** A pattern's `params` as a JSON-safe schema: { name: { type, value, min?, max?, step?, label?, help? } }. */
export function normalizeParams(raw: unknown): ParamSchema {
  const out: ParamSchema = {};
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('params must be an object of { value, ... }');
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    const d = (typeof v === 'number' ? { value: v } : typeof v === 'boolean' ? { value: v, type: 'toggle' }
      : typeof v === 'string' ? { value: v, type: 'color' } : v) as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') throw new Error(`param "${key}" must be { value, ... }`);
    let type = String(d.type || '').toLowerCase();
    if (type === 'colour') type = 'color';
    if (type === 'bool' || type === 'boolean' || type === 'checkbox') type = 'toggle';
    if (!type || type === 'range' || type === 'slider') {
      type = typeof d.value === 'boolean' ? 'toggle'
        : typeof d.value === 'string' || Array.isArray(d.value) ? 'color' : 'number';
    }
    let p: ParamSpec;
    if (type === 'color') {
      const pick = readPick(d.value === undefined ? '#ffffff' : d.value);
      if (!pick) throw new Error(`param "${key}": not a colour or a pick: ${JSON.stringify(d.value)?.slice(0, 40)}`);
      const blend = d.blend ?? pick.blend;
      p = { type, value: pickText(pick.groups), ...(blend === 'smooth' || blend === 'step' ? { blend } : {}) };
    } else if (type === 'toggle') {
      p = { type, value: !!d.value };
    } else if (type === 'choice') {
      const options = (Array.isArray(d.options) ? d.options : [])
        .filter((o): o is string => typeof o === 'string' && CHOICE.test(o)).slice(0, 16);
      if (!options.length) throw new Error(`param "${key}": a choice needs options, short lowercase names`);
      p = { type, value: options.find((o) => o === d.value) ?? options[0], options };
    } else if (type === 'picture') {
      const value = d.value === undefined ? EMPTY_PICTURE : readPicture(d.value);
      if (!value) throw new Error(`param "${key}": ${pictureProblem(d.value)}`);
      p = { type, value };
    } else if (type === 'text') {
      const value = d.value === undefined ? '' : readText(d.value);
      if (value === null) throw new Error(`param "${key}": text is at most ${TEXT_MAX} printable characters`);
      p = { type, value, ...(d.lines === true ? { lines: true as const } : {}),
        ...(d.petals === true && { petals: true as const }), ...(d.cells === true && { cells: true as const }) };
    } else if (type === 'number') {
      const value = d.value === undefined ? 0 : Number(d.value);
      if (!Number.isFinite(value)) throw new Error(`param "${key}": value must be a number`);
      p = { type, value, min: isNum(d.min) ? d.min : Math.min(0, value),
        max: isNum(d.max) ? d.max : Math.max(1, value) };
      if (!(p.min <= value && value <= p.max)) throw new Error(`param "${key}": value must be within min..max`);
      if (isNum(d.step) && d.step > 0) p.step = d.step;
      if (Array.isArray(d.soft) && d.soft.length === 2 && d.soft.every(isNum)
        && d.soft[0] >= p.min && d.soft[1] <= p.max && d.soft[0] < d.soft[1]) p.soft = [d.soft[0], d.soft[1]];
      if (d.unit === 'minute') p.unit = d.unit;
    } else {
      throw new Error(`param "${key}": unknown type "${d.type}" (number, toggle, color, choice, picture or text)`);
    }
    if (typeof d.label === 'string') p.label = d.label;
    Object.assign(p, paramControls(d));
    if (typeof d.help === 'string' && d.help.trim()) p.help = d.help.trim().slice(0, HELP_MAX);
    out[key] = p;
  }
  return out;
}

/** Values P from a schema and overrides (colours, from picks, as [r, g, b]; a binding starts at the default; a number
 * held to min..max, so no saved value runs a pattern past its range). */
export function resolveParams(schema: ParamSchema | undefined, overrides: unknown) {
  const P: Values = {};
  const o = rec(overrides);
  for (const [key, d] of Object.entries(schema || {})) {
    const has = Object.prototype.hasOwnProperty.call(o, key) && o[key] !== null && o[key] !== undefined
      && !isBinding(o[key]);
    const v = has ? o[key] : d.value;
    if (d.type === 'color') {
      P[key] = pickColour(d, v);
    } else if (d.type === 'toggle') {
      P[key] = !!v;
    } else if (d.type === 'choice') {
      // round, saved before clockwise, stays for the code saved with it (toward() reads it as clockwise)
      const old = v === 'round' && d.options.includes('clockwise');
      P[key] = typeof v === 'string' && (d.options.includes(v) || old) ? v : d.value;
    } else if (d.type === 'picture') {
      P[key] = readPicture(v) ?? d.value;
    } else if (d.type === 'text') {
      P[key] = readText(v) ?? d.value;
    } else {
      const n = Number(v);
      P[key] = Number.isFinite(n) ? Math.min(d.max, Math.max(d.min, n)) : d.value;
    }
  }
  return P;
}

/** A module's saved params as its code reads them now: its upgrade() of a copy (SPEC "Pattern code"), or as saved
 * when it has none, or it throws or returns no object. */
export function upgradeParams(c: Compiled, saved: unknown) {
  if (!c.upgrade || !isObj(saved)) return saved;
  try {
    const v = c.upgrade({ ...saved });
    return v && typeof v === 'object' && !Array.isArray(v) ? v : saved;
  } catch {
    return saved;
  }
}

/** The params a module's upgrade() changes, each as [saved, upgraded] (none without one): the Settings panel shows,
 * and edits from, the upgraded value while the saved one is still what it changed. */
export function upgradedParams(c: Compiled, saved: unknown): Record<string, [unknown, unknown]> | undefined {
  const s = rec(saved);
  const up = upgradeParams(c, s) as Record<string, unknown>, json = (v: unknown) => JSON.stringify(v);
  const changed = Object.keys(up).filter((k) => up[k] !== undefined && json(up[k]) !== json(s[k]));
  return changed.length ? Object.fromEntries(changed.map((k) => [k, [s[k], up[k]]])) : undefined;
}
