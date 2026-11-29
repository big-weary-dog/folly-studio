// Layer settings and the module chain (spec/studio "Composition"). Composites nest their sub-layers in
// chain/tree.tsx; selected-module settings open under its row, or after the chain on phones.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { standardTitle } from '../../../../shared/standard-modules.ts';
import type { Module } from '../../../../shared/schemas/look.ts';
import { flatModules } from '../../../../shared/tree.ts';
import { Field } from '../kit/field.tsx';
import { ChainList, isLone, SubWhere, type TreeCtx } from './tree.tsx';
import { useChainEdits } from './chain-edits.ts';
import { editSub, placeOf } from './composite-model.ts';
import { nudge, rowOf, useTreeDrag } from './tree-drag.ts';
import { PlaysOn } from '../shelf/groups-drawer.tsx';
import { ParamsPanel } from '../params/params.tsx';
import type { Preview } from '../studio/preview.ts';
import { SideFold } from '../studio/side-panels.tsx';
import type { Studio } from '../studio/store.ts';

type Props = { st: Studio; pv: Preview };

export function ChainPane({ st, pv }: Props) {
  const narrow = st.narrow.value;
  const [choosing, setChoosing] = useState(false);
  return (
    <section class="pane pane-params" data-pane="params" aria-label="Layer settings">
      <div class="pane-head"><h2 class="pane-title"><SideFold st={st} panel="params" /></h2></div>
      <div class="pane-body params-wrap">
        <PlaysOn st={st} />
        {narrow && <button class="btn phone-module-picker" type="button" aria-expanded={choosing}
          onClick={() => setChoosing(!choosing)}><span>Module: {st.module.value
            ? standardTitle(st.module.value, st.data.library) || st.module.value.title : 'Choose module'}</span>
          <span aria-hidden="true">▾</span></button>}
        {(!narrow || choosing) && <div class="chain-host"><Chain st={st} pv={pv} /></div>}
        {narrow && <div class="params-host"><ModuleSettings st={st} /></div>}
      </div>
    </section>);
}

/** The module's lone sub-layer's groups, and its params. */
function ModuleSettings({ st }: { st: Studio }) {
  const l = st.selected.value, m = st.module.value, at = l && m ? placeOf(l.modules, m.id) : null;
  const comp = at?.box && at.index === 0 ? at.box : null;
  const s = comp && l ? flatModules(l.modules).find((x) => x.id === comp.comp)?.layers?.[comp.sub] : undefined;
  return <>
    {l && comp && s && isLone(s) && <Field label="Plays on" class="sub-plays">{() => <SubWhere st={st} s={s}
      edit={(p) => st.editLayer(l.id, (x) => ({ modules: editSub(x.modules, comp.comp, comp.sub, p) }))} />}</Field>}
    <ParamsPanel st={st} />
  </>;
}

function Chain({ st, pv }: Props) {
  const l = st.selected.value, edits = useChainEdits(st, pv), { mods, sel, single } = edits;
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useTreeDrag(rootRef, edits.move, edits.moveIn, edits.moveSub);
  // Clicking the selected row toggles its settings until another module is picked.
  const [shut, setShut] = useState<{ layer: string; picked: object } | null>(null);
  const open = !st.narrow.value && !(shut && shut.layer === l?.id && shut.picked === st.picked.value);
  // Composites shut, their sub-layers out of sight.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  // The clicked row stays under the pointer while the settings above it close.
  const keep = useRef<{ id: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const k = keep.current, row = k && rowOf(rootRef.current, k.id), pane = row?.closest('.pane-body');
    keep.current = null;
    if (row && pane) pane.scrollTop += row.getBoundingClientRect().top - k.top;
  });
  const click = (m: Module, e: MouseEvent) => {
    if (st.narrow.peek() && m === sel) return;      // no settings under rows to open or close
    keep.current = { id: m.id, top: (e.currentTarget as Element).closest('.chain-row')!.getBoundingClientRect().top };
    if (l && m === sel) setShut(open ? { layer: l.id, picked: st.picked.peek() } : null);
    else st.pickModule(m.id);
  };
  const ctx: TreeCtx = { ...edits, st, layerId: l?.id ?? '', drag, settingsOpen: open,
    settings: () => <ModuleSettings st={st} />, click,
    nudge: (id, e) => nudge(rootRef.current, mods, id, e, edits.land),
    isOpen: (id) => !closed.has(id),
    toggle: (id) => setClosed((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; }),
  };
  return (
    <section class="chain" aria-label="Module chain" ref={rootRef}>
      <div class="chain-head"><h3 class="chain-title">Chain</h3>
        <span class="chain-acts">
          <button type="button" class="btn small chain-group wide-only" disabled={!sel || !!sel.on}
            title={single ? 'Put the composite\'s modules back in its place' : 'Put the selected module in a composite'}
            onClick={edits.group}>
            {single ? 'Ungroup' : '⧉ Composite'}</button>
          <button type="button" class="btn small chain-add wide-only" data-tour="chain-add"
            title="Add a module after the selected one"
            disabled={!l} onClick={edits.add}>+ Module</button></span></div>
      <p class="pane-hint" hidden={!!l}>Select a layer to see its modules.</p>
      {l && <div data-tour="chain"><ChainList ctx={ctx} mods={mods} box={null} depth={0} /></div>}
    </section>);
}
