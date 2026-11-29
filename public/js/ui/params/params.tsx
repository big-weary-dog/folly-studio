// Controls for the selected module's `params` (SPEC "Pattern code"): numbers become scrub fields, `type: 'color'`
// colour picks (picks.tsx), `type: 'toggle'` switches, `petals` text a rose to click (petal-pick.tsx), a row each
// (param-fields.tsx). A number, or a pick's rotate, can be modulated (SPEC "Param bindings"): an LFO or a global
// (energy, a macro…) moves it every frame instead of its field; a speed's beat clock counts it per beat at the look's
// BPM.
import type { ParamValue } from '../../../../shared/schemas/look.ts';
import type { Picture } from '../../../../core/picture.ts';
import { DEFAULT_PALETTE } from '../../../../core/palette.ts';
import { automate } from './automation-edit.ts';
import { normaliseParam, type Param, shownValue, visibleParams } from './param-model.ts';
import { groupRows, paramEdits, paramPuts, type SetParams } from './param-edits.ts';
import { ChoiceField, MOD_TITLE, NumberRow, TextField, ToggleField } from './param-fields.tsx';
import { addModulator } from '../globals/look-globals-edit.ts';
import { openCard } from '../globals/open-card.ts';
import { ModButton, type ModCtx } from './modulate.tsx';
import { modCtx } from './mod-live.tsx';
import { ParamRow, useHelp } from './param-row.tsx';
import { type Colours, PickRow } from './picks.tsx';
import { PictureRow } from './picture-row.tsx';
import type { Studio } from '../studio/store.ts';

export function ParamsPanel({ st }: { st: Studio }) {
  const l = st.selected.value, m = st.module.value;
  const hint = (text: string) => <div class="params"><p class="pane-hint">{text}</p></div>;
  if (!l || !m) return hint('Select a layer to see its settings.');
  const { schema, note, upgraded } = st.status.params(l.id, m);
  const all = Object.entries(schema || {}).map(([k, raw]) => [k, normaliseParam(k, raw)] as const)
    .filter((e): e is [string, Param] => !!e[1]);
  if (note) return hint(note);
  if (!all.length) return hint('This pattern has no settings.');
  const { values, set } = paramEdits(st, l.id, m, upgraded, schema);
  const colours = { palette: st.look.value.globals?.palette ?? DEFAULT_PALETTE };
  const ctx = modCtx(st, { clips: () => st.selected.peek()?.clips,
    share: (mod, hint) => addModulator(st, mod, l.groups?.length ? st.groupNames(l.groups).split(',')[0]
      : l.title ?? '', hint),
    card: (name) => openCard(st, name) });
  const row = ([key, p]: readonly [string, Param]) => <div key={`${l.id}/${m.id}/${key}`}><Control name={key} p={p}
    values={values} set={set} colours={colours} ctx={{ ...ctx, automate: (range, now, self) =>
      automate(st, range, now, self ? { macro: self } : { layer: l.id, module: m.id, key,
        hint: l.title ?? m.title, colour: p.kind === 'color' ? { value: p.value, blend: p.blend ?? 'step' }
          : undefined }) }} />
  </div>;
  const { primary, more } = groupRows(visibleParams(all, values), st.narrow.value);
  const rows = (list: typeof primary) => list.map((r) => (r.length > 1
    ? <div key={`${l.id}/${m.id}/${r[0][0]}+`} class="rose-pickers">{r.map(row)}</div> : row(r[0])));
  return (
    <div class="params">
      {rows(primary)}
      {!!more.length && <details class="phone-more-settings" key={`${l.id}/${m.id}`}>
        <summary>More settings</summary>{rows(more)}</details>}
    </div>);
}

/** A param's row: its label, then its field (param-fields.tsx), a pick, or a picture. */
function Control({ name, p, values, set, ctx, colours }: { name: string; p: Param; values: Record<string, ParamValue>;
  set: SetParams; ctx: ModCtx; colours: Colours }) {
  const narrow = ctx.narrow(), help = useHelp(p.label, p.help, narrow), { put, putOr, reset } = paramPuts(set, name);
  if (p.kind === 'color') {
    const turn = { ...p, label: `${p.label}: rotate`, value: 0, min: 0, max: 1, step: 0.01 };
    return <PickRow label={p.label} value={values[name]} dflt={p.value as string} blend={p.blend ?? 'step'}
      colours={colours} narrow={narrow} help={help} tour={`param:${name}`}
      put={putOr} turn={(now, put) => <ModButton p={turn} value={now} now={typeof now === 'number' ? now : 0} ctx={ctx}
        put={put} label={`Turn ${p.label}`} title={MOD_TITLE} />} />;
  }
  if (p.kind === 'picture') {
    return <PictureRow label={p.label} value={values[name]} dflt={p.value as Picture} palette={colours.palette}
      help={help} put={putOr} />;
  }
  const { has, bound, value } = shownValue(p, values, name);
  const row = { help, tour: `param:${name}`, unused: !has || value === p.value, reset };
  if (p.kind === 'number') {
    return <NumberRow p={p} own={values[name]} bound={bound} value={value as number} put={put} putOr={putOr} ctx={ctx}
      row={{ ...row, name }} />;
  }
  return <ParamRow label={p.label} class={p.kind === 'toggle' ? 'toggle' : undefined} {...row}>{(id) => (p.kind
    === 'text' ? <TextField id={id} p={p} value={value as string} put={put} />
    : p.kind === 'choice' ? <ChoiceField id={id} p={p} value={value as string} put={put} />
    : <ToggleField id={id} p={p} value={value as boolean} put={put} />)}</ParamRow>;
}
