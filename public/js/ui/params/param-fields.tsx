// A param's field by its kind (SPEC "Pattern code"): a number's scrub field (or its binding's chip), its beat clock
// and ∿; text as a line, stacked lines, or a rose to click (petal-pick.tsx); a choice; a toggle's switch.
import type { Binding, ParamValue } from '../../../../shared/schemas/look.ts';
import { readText, TEXT_MAX } from '../../../../core/params.ts';
import { BeatClock } from './beat-clock.tsx';
import { beatsAt, fmt, keepsTime, perBeat } from './binding-model.ts';
import { optionText, type Param } from './param-model.ts';
import { Check } from '../kit/inputs.tsx';
import { Scrub } from '../kit/scrub.tsx';
import { BoundChip, ModButton, type ModCtx } from './modulate.tsx';
import { type Help, ParamRow, Slot } from './param-row.tsx';
import { CellPick, PetalPick } from './petal-pick.tsx';

export const MOD_TITLE = 'Modulate: an LFO, a global or a macro moves it';

type Row = { help: Help; tour: string; unused: boolean; reset: () => void };
type Field<V> = { id: string; p: Param; value: V; put: (v: V) => void };

/** A number's row: its field, or what modulates it; a speed's beat clock; its ∿. */
export function NumberRow({ p, own, bound, value, put, putOr, ctx, row }: { p: Param; own: ParamValue | undefined;
  bound: boolean; value: number; put: (v: ParamValue) => void; putOr: (v: ParamValue | undefined) => void;
  ctx: ModCtx; row: Row & { name: string } }) {
  const b = own as Binding, beats = bound && b.mod === 'beats', k = beatsAt(ctx.look().bpm || 120, p);
  const label = beats ? perBeat(p.label) : p.label;
  const clock = keepsTime(row.name, p) && (!bound || beats) && <BeatClock on={beats} label={label}
    set={(on) => put(on ? { mod: 'beats', per: Number(fmt(value / k)) }
      : Math.min(p.max, Math.max(p.min, Number(fmt((b.mod === 'beats' ? b.per ?? 1 : 0) * k)))))} />;
  return <ParamRow label={label} {...row}>{(id) => <>
    {beats ? <Scrub id={id} min={p.min / k} max={p.max / k} step={0.01} value={b.per ?? 1} unit="/beat"
      soft={p.soft && [p.soft[0] / k, p.soft[1] / k]} set={(per) => put({ mod: 'beats', per })} />
      : bound ? <BoundChip b={b} p={p} ctx={ctx} />
      : <Scrub id={id} min={p.min} max={p.max} soft={p.soft} step={p.step} value={value} set={put} />}
    {clock || <Slot />}
    <ModButton p={p} value={own} now={bound ? p.value as number : value} ctx={ctx} put={putOr}
      label={`Modulate ${label}`} title={MOD_TITLE} /></>}</ParamRow>;
}

/** A text param: a rose's petals or cells to click, stacked lines, or a line. */
export function TextField({ id, p, value, put }: Field<string>) {
  if (p.petals) return <PetalPick id={id} value={value} put={put} />;
  if (p.cells) return <CellPick id={id} value={value} put={put} />;
  if (p.lines) return <Lines id={id} value={value} put={put} />;
  return <input type="text" id={id} class="param-text" value={value} maxLength={TEXT_MAX} spellcheck={false}
    autocomplete="off" onChange={(e) => {
      const v = readText(e.currentTarget.value);
      if (v === null) e.currentTarget.value = value; else put(v);
    }} />;
}

/** A text param with `lines` (SPEC "Pattern code"): its words stacked a line each, in monospace so steps line up;
 *  line breaks are stored as the spaces between them. */
function Lines({ id, value, put }: Omit<Field<string>, 'p'>) {
  const shown = value.split(/\s+/).filter(Boolean).join('\n');
  return <textarea id={id} class="param-text param-lines" data-kept rows={Math.max(2, shown.split('\n').length + 1)}
    value={shown} maxLength={TEXT_MAX} spellcheck={false} autocomplete="off" wrap="off" onChange={(e) => {
      const v = readText(e.currentTarget.value.split(/\s+/).filter(Boolean).join(' '));
      if (v === null) e.currentTarget.value = shown; else put(v);
    }} />;
}

export const ChoiceField = ({ id, p, value, put }: Field<string>) => <><select id={id} class="param-choice"
  value={value} onChange={(e) => put(e.currentTarget.value)}>
  {p.options.map((o) => <option value={o}>{optionText(o, p.options)}</option>)}</select><Slot /><Slot /></>;

export const ToggleField = ({ id, value, put }: Field<boolean>) =>
  <Check id={id} class="switch" checked={value} set={put} />;
