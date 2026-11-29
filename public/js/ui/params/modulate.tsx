// Modulation in place (SPEC "Param bindings", "Globals"): ∿ opens a drawer beside the 3D view, not a modal: every
// change applies as you make it, so the view shows it, and Revert puts back what was there when it opened. A param
// can follow a modulator (a macro that moves) or a macro, or share its own LFO as a new modulator; the modulator
// it follows is edited on its card in the Look panel, which the drawer closes to show (an LFO, which may follow
// macros: one level only). A speed keeps time with the beat by the clock on its field, not here; a binding to the clip
// envelope or a tempo pulse from before still plays, and Off clears it.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

import type { Binding, ParamValue } from '../../../../shared/schemas/look.ts';
import { isBinding } from '../../../../core/modulate.ts';
import {
  type BindingForm, bindingForm, bindingText, fmt, GLYPHS, makeBinding, SHAPES, shareLfo,
} from './binding-model.ts';
import type { Param } from './param-model.ts';
import { BeatClock } from './beat-clock.tsx';
import { Drawer, useDrawer } from '../studio/drawer.tsx';
import { Field } from '../kit/field.tsx';
import { boundValue, type ModCtx, normNow, NowBar, Wave } from './mod-live.tsx';

export { BoundChip, type ModCtx } from './mod-live.tsx';

/** The ∿ button and its drawer. `put` sets the param's value (a binding, a number, or undefined: its default). */
export function ModButton({ p, value, now, ctx, put, label, title }: { p: Param; value: ParamValue | undefined;
  now: number; ctx: ModCtx; put: (v: ParamValue | undefined) => void; label: string; title: string }) {
  const d = useDrawer(), [at, setAt] = useState({ n: 0, start: value });   // what was there when it opened
  const restart = (start: ParamValue | undefined) => setAt({ n: at.n + 1, start });
  if (ctx.narrow) return <span class="param-slot" aria-hidden="true" />;
  return <>
    <button type="button" class="param-mod" aria-pressed={isBinding(value) && value.mod !== 'beats'}
      aria-expanded={d.open} aria-label={label} title={title}
      onClick={() => { if (!d.open) restart(value); d.toggle(); }}>∿</button>
    <Drawer d={d} title={label} class="mod-drawer" actions={<button type="button" class="btn small ghost"
      onClick={() => { put(at.start); restart(at.start); }}>Revert</button>}>
      <ModPanel key={at.n} p={p} start={at.start} now={now} ctx={ctx} put={put}
        card={ctx.card ? (name) => { d.hide(); ctx.card!(name); } : undefined}
        automate={ctx.automate ? () => {
          const v = ctx.self ? p.min + normNow(ctx, ctx.self) * (p.max - p.min)
            : isBinding(value) ? boundValue(value, p, ctx, ctx.t(), p.kind === 'color') : now;
          if (ctx.automate!(p, v, ctx.self)) d.hide();
        } : undefined} /></Drawer></>;
}

const KINDS: [BindingForm['mod'], string][] = [['lfo', 'LFO'], ['global', 'Macro'], ['', 'Off']];
const SELF_KINDS: [BindingForm['mod'], string][] = [['lfo', 'LFO'], ['global', 'Macro'], ['', 'Off: you set it']];

/** What a look offers to follow: its modulators (macros that move) and macros (without a mod). */
function follows(ctx: ModCtx) {
  const all = Object.entries(ctx.look().globals?.macros ?? {}).filter(([n]) => n !== ctx.self);
  return { modulators: ctx.self ? [] : all.filter(([, m]) => m.mod), macros: all.filter(([, m]) => !m.mod)
    .map(([n]) => n) };
}

/** The popover's body: what moves the param, each kind's fields, applied as they change. */
function ModPanel({ p, start, now, ctx, put, automate, card }: { p: Param; start: ParamValue | undefined;
  now: number; ctx: ModCtx; put: (v: ParamValue | undefined) => void; automate?: () => void;
  card?: (name: string) => void }) {
  const bpm = ctx.look().bpm || 120, { modulators, macros } = follows(ctx);
  const names = [...modulators.map(([n]) => n), ...macros];
  const fresh = () => bindingForm(isBinding(start) ? start : {}, p, names, now, bpm);
  const [f, setF] = useState(fresh);
  const set = (patch: Partial<BindingForm>) => {
    const next = { ...f, ...patch };
    setF(next);
    put(makeBinding(next, p) ?? (isBinding(start) ? undefined : start));
  };
  const seg = (k: keyof BindingForm, opts: [string, string][]) => opts.map(([v, t]) => <button type="button"
    class="btn small mod-seg" aria-pressed={f[k] === v} onClick={() => set({ [k]: v })}>{t}</button>);
  const num = (k: keyof BindingForm, name: string) => <input type="number" step="any" class="mod-num"
    aria-label={name} value={f[k]} onInput={(e) => set({ [k]: e.currentTarget.value })} />;
  const macro = (k: 'amount' | 'pace', name: string) => <select class="mod-macro" aria-label={name} value={f[k]}
    onChange={(e) => set({ [k]: e.currentTarget.value })}><option value="">none</option>
    {macros.map((g) => <option value={g}>{g}</option>)}</select>;
  const range = <span class="mod-note">of {fmt(p.min)}…{fmt(p.max)}</span>;
  const beats = f.unit === 'beats', rate = parseFloat(f.rate) || 1;
  const picked = modulators.some(([n]) => n === f.name);
  function share() {
    const b = makeBinding(f, p);
    if (b?.mod !== 'lfo' || !ctx.share) return;
    const s = shareLfo(b, p, ''), name = ctx.share(s.mod, p.label);
    const binding = { ...s.binding, name } as Binding;
    setF(bindingForm(binding, p, [name], now, bpm));
    put(binding);
  }
  return <div class="mod-panel">
    <div class="mod-kinds mod-segs" role="group" aria-label="Moved by" data-tour="mod-kinds">
      {seg('mod', ctx.self ? SELF_KINDS : KINDS)}
      {automate && <button type="button" class="btn small mod-seg" onClick={automate}
        title="Create a lane in the timeline for this setting">Automate</button>}</div>
    {f.mod === 'beats' && !ctx.self && <p class="mod-note">In time with the beat: the clock beside its field sets
      it per beat.</p>}
    {f.mod === '' && <p class="mod-note">{ctx.self ? 'Nothing moves it: you or a lane set it.'
      : 'Nothing moves it: its field sets it.'}</p>}
    {f.mod === 'lfo' && <>
      <Wave f={f} p={p} ctx={ctx} />
      <Field label="Shape" tour="mod-shape">
        <span class="mod-segs">{seg('shape', SHAPES.map((s) => [s, `${GLYPHS[s]} ${s}`]))}</span></Field>
      {f.shape === 'hold' && <Field label="Hold">{num('hold', 'Hold: the share of each cycle held')}
        <span class="mod-note">of each cycle, half at each end</span></Field>}
      <Field label="Rate" tour="mod-rate">{beats ? <input type="number" step="any" class="mod-num"
        aria-label="Beats a cycle" value={fmt(1 / rate)}
        onInput={(e) => { const n = parseFloat(e.currentTarget.value); if (n > 0) set({ rate: String(1 / n) }); }} />
        : num('rate', 'Cycles a second')}
        <BeatClock on={beats} label="Rate" set={(on) => set(on ? { unit: 'beats', rate: String(rate * 60 / bpm) }
          : { unit: 'hz', rate: fmt(rate * bpm / 60) })} />
        <span class="mod-note">{beats ? `beats a cycle at ${bpm} BPM` : 'cycles a second (Hz)'}</span></Field>
      {macros.length > 0 && <>
        <Field label="Rate ×">{macro('pace', 'Rate times a macro')}
          <span class="mod-note">speeds it up or slows it</span></Field>
        <Field label="Swing ×">{macro('amount', 'Swing times a macro')}<span class="mod-note">scales its swing; 0
          holds it</span></Field></>}
      <Field label="Between" tour="mod-between">{num('lo', 'From')}<span class="mod-note">and</span>{num('hi', 'To')}
        {range}</Field>
      {ctx.share && <button type="button" class="btn small mod-share" onClick={share}
        title="A new modulator moves this setting; bind others to it to keep them in step">
        ⇪ Share this LFO as a modulator…</button>}</>}
    {f.mod === 'global' && <>
      {modulators.length > 0 && <List title="Modulators">{modulators.map(([n, m]) => <Pick f={f} n={n} set={set}
        glyph={m.mod?.mod === 'lfo' ? GLYPHS[m.mod.shape ?? 'sine'] : '♩'}
        text={`${n} · ${bindingText(m.mod!, { min: 0, max: 1 }).replace(/ · [^·]*$/, '').replace(/^\S+ /, '')}`}
        ctx={ctx} />)}</List>}
      {picked && card && <button type="button" class="btn small ghost mod-card-link"
        onClick={() => card(f.name)}>Edit {f.name} on the Look panel</button>}
      {macros.length > 0 && <List title="Macros">{macros.map((n) => <Pick f={f} n={n} set={set} glyph="◆"
        text={n} ctx={ctx} />)}</List>}
      {!names.length && <p class="mod-note">The look has no macros yet: add one in the Look panel.</p>}
      <Field label="Between" title="The setting at the macro's lowest, and at its highest">
        {num('from', 'At its lowest')}
        <span class="mod-note">and</span>{num('to', 'At its highest')}{range}</Field></>}
  </div>;
}

function List({ title, children }: { title: string; children: ComponentChildren }) {
  return <div class="mod-list" role="group" aria-label={title}><div class="mod-list-h">{title}</div>{children}</div>;
}

/** A modulator or macro to follow: its name and how it moves, and its value now. */
function Pick({ f, n, set, glyph, text, ctx }: { f: BindingForm; n: string; set: (p: Partial<BindingForm>) => void;
  glyph: string; text: string; ctx: ModCtx }) {
  return <button type="button" class="mod-pick" aria-pressed={f.name === n} onClick={() => set({ name: n })}>
    <span class="mod-glyph">{glyph}</span><span class="mod-pick-text">{text}</span><NowBar ctx={ctx} name={n} />
  </button>;
}
