// The Look panel (SPEC "Globals"): a palette picker showing its roles, and one list of the look's macros (you set
// them; their range as the look gave it) and modulators (they move by themselves; look-mods.tsx) to add, rename and
// set, each saying what it drives. Wide: a tab of the bottom dock; phones: the Look tab, macros only.
// Loaded when the Look tab first shows.
import { PALETTE_ROLES } from '../../../../core/palette.ts';
import type { Globals, Palette } from '../../../../shared/schemas/look.ts';
import { Field } from '../kit/field.tsx';
import { humanize, useDomId } from '../kit/format.ts';
import { IconButton } from '../kit/icon-button.tsx';
import { onSpan } from '../kit/range.ts';
import { Scrub } from '../kit/scrub.tsx';
import { freeName, modulatorEdits, renameMacro } from './look-globals-edit.ts';
import { Drives, ModulatorCard, NameBox } from './look-mods.tsx';
import { type ModCtx, normNow, useFollow } from '../params/mod-live.tsx';
import { macroUses, type Use } from './mod-uses.ts';
import { macroParam } from '../params/param-edits.ts';
import type { Studio } from '../studio/store.ts';

type Macro = NonNullable<Globals['macros']>[string];

export function GlobalsPanel({ st, palettes }: { st: Studio; palettes: (Palette & { theme: string })[] }) {
  const L = st.look.value, g: Globals = L.globals || {}, lanes = L.automation || {};
  const set = (fn: (g: Globals) => void) => st.editGlobals((x) => { fn(x); return x; });
  const house = palettes.find((p) => p.name === g.palette?.name);
  const pal = g.palette || palettes.find((p) => p.name === 'chapel');
  const uses = macroUses(L), edit = modulatorEdits(st);
  const all = Object.entries(g.macros || {}).filter(([, m]) => !m.mod || !st.narrow.value);
  function addMacro() {
    const macros = { ...g.macros };
    macros[freeName(macros, 'macro')] = { value: 0.5, min: 0, max: 1 };
    set((x) => { x.macros = macros; });
  }
  return (
    <div class="look-globals">
      <section class="globals-palette" aria-label="Palette" data-tour="palette">
        <Field label="Palette">{(id) => <select class="palette-select" id={id} value={g.palette?.name ?? 'chapel'}
          onChange={(e) => {     // none set plays Chapel, so it shows as Chapel
            const p = palettes.find((x) => x.name === e.currentTarget.value);
            if (!p) return;
            const roles = PALETTE_ROLES.map((r: string) => [r, [...p[r as 'low'] || []]]);
            set((x) => { x.palette = { name: p.name, ...Object.fromEntries(roles) } as Palette; });
          }}>
          {palettes.map((p) => <option value={p.name} title={p.theme}>{humanize(p.name)}</option>)}</select>}</Field>
        {house && <span class="field-hint">{house.theme}</span>}
        {!st.narrow.value && PALETTE_ROLES.map((r: string) => <Field label={humanize(r)}>
          {(pal?.[r as 'low'] || []).map((c, i) =>
          <span class="swatch" title={`${r}${i + 1} · ${c}`} style={{ backgroundColor: c }} />)}</Field>)}
      </section>
      <section class="globals-macros" aria-label="Macros and modulators">
        <div class="globals-h-row"><h3 class="globals-h">Macros and modulators</h3>
          {!st.narrow.value && <button type="button" class="btn small" data-tour="macro-add" onClick={addMacro}>
            + Macro</button>}</div>
        <ul class="macro-list">{all.map(([name, m]) => m.mod
          ? <ModulatorCard key={name} st={st} name={name} m={m} uses={uses.get(name) ?? []} edit={edit} />
          : <MacroRow name={name} m={m} key={`${name}:${!!lanes[name]}`} automated={!!lanes[name]}
            uses={uses.get(name) ?? []} st={st} edit={edit}
            set={(value) => set((x) => { x.macros = { ...x.macros, [name]: { ...m, value } }; })} />)}</ul>
      </section>
    </div>);
}

/** An automated macro's value at show time t, from its lane, to a thousandth of its range. */
export function laneNow(look: ReturnType<ModCtx['look']>, name: string, m: Macro, t: number) {
  const span = m.max - m.min || 1;
  return onSpan(m.min + normNow({ look: () => look, t: () => t }, name) * span, span);
}

function MacroRow({ name, m, automated, set, edit, uses, st }: { name: string; m: Macro; automated: boolean;
  set: (v: number) => void; edit: ReturnType<typeof modulatorEdits>; uses: Use[]; st: Studio }) {
  const id = useDomId();
  // An automated macro shows its lane's value as it plays, not the stored one the lane overrides (its key holds
  // `automated`, so a row whose lane comes or goes mounts again and follows the clock from then).
  useFollow(() => automated && st.clock.t);
  const value = automated ? laneNow(st.look.peek(), name, m, st.clock.t) : m.value, p = macroParam(name, m);
  return (   // a field whose label is its name, to edit
    <li class="field macro" data-tour={`macro:${name}`}>
      {st.narrow.value ? <label for={id}>{name}</label> : <NameBox name={name} label="macro" edit={edit} />}
      <div class="field-control"><label for={id} class="sr-only">{name} value</label>
        {automated && <span class="globals-auto">automated</span>}
        <Scrub id={id} min={p.min} max={p.max} step={p.step} value={value} set={set}
          disabled={automated} />
        <IconButton text="×" label={`Delete ${name}`} class="icon-btn wide-only"
          onClick={() => st.edit((L) => renameMacro(L, name, null))} /></div>
      <Drives st={st} uses={uses} />
    </li>);
}
