// The chain's edits as the Settings pane makes them (spec/studio "Composition"): add, replace, remove, move and land,
// group and ungroup, and a composite's sub-layers; each one look edit, or a warning when it is not one.
import type { Module, SubLayer } from '../../../../shared/schemas/look.ts';
import { standardTitle } from '../../../../shared/standard-modules.ts';
import { flatModules, mapEvery } from '../../../../shared/tree.ts';
import { loadFailed } from '../kit/lazy.ts';
import { toast } from '../kit/toast.ts';
import { moduleFromLibrary } from '../studio/model.ts';
import type { Preview } from '../studio/preview.ts';
import type { Studio } from '../studio/store.ts';
import type { Entry } from '../shelf/shelf.tsx';
import { removalTitle } from './row.tsx';
import { addAfter, addSub, type Box, editSub, groupModule, listOf, moveModule, moveSub, moveToSub, placeOf,
  removeModule, ungroup, withList } from './composite-model.ts';
import { isSubSlot, parseSlot } from './tree-drag.ts';

const MAX_MODULES = 8;
const KEEP_ONE = 'A layer keeps at least one module and a composite one source (four at most), a composite cannot '
  + 'go inside itself, and only a warp or filter attaches to a module.';

/** mods with module `id` made the library's `m`, keeping its id, blend, input, attachment, enable and params. */
const swap = (mods: Module[], id: string, m: Module) => mapEvery(mods, (x) => (x.id !== id ? x
  : { ...x, title: m.title, ref: m.ref, code: m.code }));

/** The selected layer's chain edits, which take module ids; the shelf auditions a pick in `pv`. */
export function useChainEdits(st: Studio, pv: Preview) {
  const l = st.selected.value, mods = l?.modules || [], sel = st.module.value;
  /** An edit of the chain; fn says null when it is not one (`why` then says so). */
  const setMods = (fn: (mods: Module[]) => Module[] | null, why?: string) => {
    const next = l && fn(l.modules);
    if (next && next !== l.modules) st.editLayer(l.id, () => ({ modules: next }));
    else if (l && why) toast(why, { kind: 'warn' });
  };
  /** Where the selected module sits (the layer's chain's end when none is). */
  const here = () => (sel && placeOf(mods, sel.id)) || { box: null, index: mods.length - 1 };
  const insert = (list: Module[], m: Module) => withList(list, here().box, (x) => addAfter(x, m, sel?.id));
  /** The module shelf: Add a module, + Source in composite `comp` (sources only), or replacing module `was`. */
  const shelf = (onPick: (e: Entry) => void, { comp, was }: { comp?: string; was?: Module } = {}) =>
    void import('../shelf/shelf.tsx').then(({ openShelf }) => openShelf({
      mode: 'module', library: st.data.library, onPick, only: comp ? 'source' : was?.kind, replacing: !!was,
      audition: { pv, layer: l || undefined, insert: was ? (list, m) => swap(list, was.id, m)
        : comp ? (list, m) => addSub(list, comp, m) : insert } }))
      .catch(loadFailed);
  const move = (id: string, box: Box, i: number, on?: string) => setMods((list) => moveModule(list, id, box, i, on),
    KEEP_ONE);
  const moveIn = (id: string, comp: string, i: number) => setMods((list) => moveToSub(list, id, comp, i), KEEP_ONE);
  const single = sel?.kind === 'composite' && sel.layers?.length === 1;
  return {
    mods, sel, move, moveIn, single,
    /** A library module, after the selected module in its list (model.ts insertModule). */
    add: () => shelf((entry) => {
      if (!st.selected.peek() || ('kind' in entry && entry.kind === 'preset')) return;
      if (listOf(mods, here().box).length >= MAX_MODULES) {
        return toast(`A chain has at most ${MAX_MODULES} modules.`, { kind: 'warn' });
      }
      const m = moduleFromLibrary(entry);
      setMods((list) => insert(list, m));
      st.pickModule(m.id);
    }),
    remove: (m: Module) => {
      const next = removeModule(mods, m.id);
      if (!next || !l) return;
      setMods(() => next);
      const count = flatModules(mods).length - flatModules(next).length - 1;
      const title = standardTitle(m, st.data.library) ?? m.title;
      st.toastUndo(`Deleted ${removalTitle(title, count)}.`, () => st.pickModule(m.id));
    },
    replace: (was: Module) => shelf((entry) => {
      if (entry.kind !== was.kind) return;
      setMods((list) => swap(list, was.id, moduleFromLibrary(entry)));
      st.pickModule(was.id);
    }, { was }),
    /** Module id to the slot keyed `key`: a list's, or (a source) between a composite's sub-layers. */
    land: (id: string, key: string) => {
      if (!isSubSlot(key)) return move(id, ...parseSlot(key));
      const [comp, i] = key.split(' ');
      moveIn(id, comp, Number(i));
    },
    /** The selected module into a composite, or a composite of one sub-layer's modules back in its place. */
    group: () => sel && setMods((list) => (single ? ungroup(list, sel.id) : groupModule(list, sel.id))),
    set: (id: string, patch: Partial<Module>) => l && st.editModule(l.id, id, () => patch),
    editSub: (comp: string, k: number, p: Partial<SubLayer> | null) => setMods((list) => editSub(list, comp, k, p)),
    moveSub: (comp: string, k: number, i: number) => setMods((list) => moveSub(list, comp, k, i)),
    addSub: (comp: string) => shelf((entry) => {
      if (entry.kind !== 'source') return;
      const m = moduleFromLibrary(entry);
      setMods((list) => addSub(list, comp, m));
      st.pickModule(m.id);
    }, { comp }),
  };
}
export type ChainEdits = ReturnType<typeof useChainEdits>;
