// The selected module's params as the Settings pane edits them (SPEC "Pattern code"): the values it shows, one look
// edit per change, which rows share a line or fold under More settings, and a macro as a number param.
import type { Module, ParamValue } from '../../../../shared/schemas/look.ts';
import { type Param, upgradedOf } from './param-model.ts';
import type { Studio } from '../studio/store.ts';

type Values = Record<string, ParamValue>;
export type SetParams = (fn: (p: Values) => void) => void;

/** Module m's values as shown, and `set`, one edit of them; params saved for an earlier version show (and are
 * written on an edit) as its upgrade() reads them. */
export function paramEdits(st: Studio, layer: string, m: Module, upgraded: unknown,
  schema: Record<string, unknown> | null) {
  const fresh = (saved: Values = {}) => ({ ...saved, ...upgradedOf(upgraded, schema, saved) });
  const set: SetParams = (fn) => st.editModule(layer, m.id, (mod) => {
    const params = fresh(mod.params);
    fn(params);
    return { params };
  });
  return { values: fresh(m.params), set };
}

/** Param `name`'s edits: a value; a value or (undefined) its default; its default. */
export const paramPuts = (set: SetParams, name: string) => ({
  put: (v: ParamValue) => set((q) => { q[name] = v; }),
  putOr: (v: ParamValue | undefined) => set((q) => { if (v === undefined) delete q[name]; else q[name] = v; }),
  reset: () => set((q) => { delete q[name]; }),
});

type Entry = readonly [string, Param];
/** The params' rows: a `cells` param just after a `petals` one shares its row (SPEC "Pattern code"); on a phone the
 * first row shows and the rest go under More settings. */
export function groupRows(entries: readonly Entry[], narrow: boolean) {
  const rows: Entry[][] = [];
  entries.forEach((e, i) => {
    if (entries[i - 1]?.[1].petals && e[1].cells) rows.at(-1)!.push(e);
    else rows.push([e]);
  });
  return narrow ? { primary: rows.slice(0, 1), more: rows.slice(1) } : { primary: rows, more: [] };
}

/** Macro `name` as a number param over its range, a hundredth a step. */
export const macroParam = (name: string, m: { value: number; min: number; max: number }): Param => ({
  kind: 'number', label: name, value: m.value, min: m.min, max: m.max, step: (m.max - m.min) / 100, options: [] });
