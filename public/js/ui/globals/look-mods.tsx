// The Look panel's modulators and what each macro drives (SPEC "Composition"): a card per modulator (its name to
// rename, how it moves, its value now, ∿ to edit it, × to delete it) and a chip per param it drives, which selects
// that layer and module and opens the param's ∿; a macro's name box is the card's.
import type { Globals } from '../../../../shared/schemas/look.ts';
import { flatModules } from '../../../../shared/tree.ts';
import { fmt, GLYPHS } from '../params/binding-model.ts';
import { normaliseParam } from '../params/param-model.ts';
import { macroParam } from '../params/param-edits.ts';
import { automate } from '../params/automation-edit.ts';
import { humanize } from '../kit/format.ts';
import { IconButton } from '../kit/icon-button.tsx';
import { CommitInput } from '../kit/inputs.tsx';
import { type modulatorEdits, renameMacro } from './look-globals-edit.ts';
import { ModButton } from '../params/modulate.tsx';
import { modCtx, NowBar } from '../params/mod-live.tsx';
import { moveText, type Use, useText } from './mod-uses.ts';
import type { Studio } from '../studio/store.ts';

type Macro = NonNullable<Globals['macros']>[string];

/** Where a use is: "Rose › Speed" (the layer's title, the param's label), or the macro it moves; the label. */
function placeOf(st: Studio, u: Use) {
  if (u.macro) return { place: u.macro, label: '' };
  const l = st.look.peek().layers.find((x) => x.id === u.layer);
  const m = l && flatModules(l.modules).find((x) => x.id === u.module);
  const p = l && m ? normaliseParam(u.key!, st.status.params(l.id, m).schema?.[u.key!]) : null;
  const label = p?.label ?? humanize(u.key!);
  return { place: `${l?.title || 'Layer'} › ${label}`, label };
}

/** Selects the use's layer and module, shows its params and opens the param's ∿ (wide screens: Drives links). */
export function jump(st: Studio, u: Use, label: string) {
  if (!u.layer || !u.module) return;
  st.select(u.layer);
  st.pickModule(u.module);
  if (st.side.peek() === 'layers') st.showSide('split');
  const name = (l: string) => `.pane-params .param-mod[aria-label="${CSS.escape(l)}"]`;
  st.reveal(`${name(`Modulate ${label}`)}, ${name(`Turn ${label}`)}`, (mod) => mod.click());
}

/** A chip per use: a param's jumps to it; another macro's (its swing or pace) just says so. */
export function Drives({ st, uses }: { st: Studio; uses: Use[] }) {
  if (!uses.length) return null;
  return <div class="mod-drives" role="group" aria-label="What it drives">{uses.map((u) => {
    const { place, label } = placeOf(st, u), text = useText(u, place), b = u.b;
    const range = u.how === 'follows' && b.mod === 'global' && b.from !== undefined && b.to !== undefined
      ? `${fmt(b.from)}…${fmt(b.to)}` : '';
    return u.layer && !st.narrow.value ? <button type="button" class="mod-tag" title={`Open ${text}`}
      onClick={() => jump(st, u, label)}>{text}{range && <span class="mod-tag-range">{range}</span>}</button>
      : <span class="mod-tag">{text}</span>;
  })}</div>;
}

type Edits = ReturnType<typeof modulatorEdits>;

/** A macro's or modulator's name, to rename it (a name taken or not allowed puts the old one back). */
export function NameBox({ name, label, edit }: { name: string; label: string; edit: Edits }) {
  return <CommitInput class="macro-name" value={name} maxlength={32} spellcheck={false}
    aria-label={`Name of ${label} ${name}`} commit={(to) => to !== name && edit.rename(name, to)} />;
}

/** A modulator's card. */
export function ModulatorCard({ st, name, m, uses, edit }: { st: Studio; name: string; m: Macro; uses: Use[];
  edit: Edits }) {
  const ctx = modCtx(st, { self: name, automate: (range, now) => automate(st, range, now, { macro: name }) });
  const p = macroParam(name, m);
  const mod = m.mod!;
  return <li class="mod-card" data-name={name}>
    <div class="mod-card-head">
      <NameBox name={name} label="modulator" edit={edit} />
      <span class="mod-glyph" aria-hidden="true">{mod.mod === 'lfo' ? GLYPHS[mod.shape ?? 'sine'] : '♩'}</span>
      <span class="mod-how">{moveText(mod).replace(/^\S+ /, '')}</span>
      <NowBar ctx={ctx} name={name} />
      <ModButton p={p} value={mod} now={m.value} ctx={ctx} put={(v) => edit.mod(name, v)} label={`Edit ${name}`}
        title={`How ${name} moves, for every setting that follows it`} />
      <IconButton text="×" label={`Delete ${name}`} class="icon-btn wide-only"
        title="Delete it: the settings that follow it go back to their fields"
        onClick={() => st.edit((L) => renameMacro(L, name, null))} /></div>
    {uses.length ? <Drives st={st} uses={uses} /> : <p class="mod-note">Drives nothing yet: on a setting,
      ∿ › Modulator follows it.</p>}
  </li>;
}
