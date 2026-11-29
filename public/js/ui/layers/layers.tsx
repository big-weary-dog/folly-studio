// The layer stack, top of the list = top of the composite (index 0 is the bottom); what the Studio does to layers:
// add from the library, duplicate, delete (with undo), move (by the buttons, or a row's grip dragged), rename (a
// double-click on its name, or F2).
import type { JSX } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { useDragOrder } from './drag-order.ts';
import { cx } from '../kit/format.ts';
import { loadFailed } from '../kit/lazy.ts';
import { Scrub } from '../kit/scrub.tsx';
import { toast } from '../kit/toast.ts';
import {
  blendOptions, cleanLayer, isPreset, type Layer, layerFromPattern, makeLayer, presetLayers, withPresetGlobals,
} from '../studio/model.ts';
import type { Preview } from '../studio/preview.ts';
import { SideFold } from '../studio/side-panels.tsx';
import type { Entry } from '../shelf/shelf.tsx';
import { heavyText, STATE_TEXT } from '../studio/layer-status.ts';
import type { Studio } from '../studio/store.ts';
import { tourName } from '../tour/view.ts';

type Props = { st: Studio; pv: Preview };
type EditOptions = Parameters<Studio['edit']>[1];

/** Put a layer in the stack (by default above the selected one) and select it. */
function insertLayer(st: Studio, layer: Layer, at?: number, o?: EditOptions) {
  st.edit((L) => {
    const layers = L.layers.slice(), sel = st.selected.peek();
    layers.splice(at ?? (sel ? layers.indexOf(sel) + 1 : layers.length), 0, layer);
    return { layers };
  }, o);
  st.select(layer.id);
}

/** New look (spec/studio.md): the Start a look picker; what is picked becomes the look, in one step. */
export const startLook = (st: Studio, pv: Preview) => import('../shelf/shelf.tsx').then(({ openShelf }) => {
  const made = (e: Entry) => (isPreset(e) ? presetLayers(e, st.data.library, st.data.rig)
    : [layerFromPattern(e, st.data.rig)]);
  return openShelf({ mode: 'look', library: st.data.library, audition: { pv, layer: {}, layers: made, replace: true },
    onPick: (e) => {
      const layers = made(e);
      if (!layers) return toast(`${e.title} needs a module this library lacks.`, { kind: 'warn' });
      st.edit((L) => ({ title: e.title || L.title, layers, ...(isPreset(e) && e.globals
        ? { globals: withPresetGlobals(L.globals, e) } : {}) }), { step: `Started from “${e.title}”`, kind: 'add' });
      st.select(layers.at(-1)!.id);
    } });
}).catch(loadFailed);

export function LayersPane({ st, pv }: Props) {
  const layers = st.look.value.layers, l = st.selected.value, i = l ? layers.indexOf(l) : -1;
  const icon = (label: string, title: string, text: string, disabled: boolean, onClick: () => void) =>
    <button type="button" class="icon-btn" aria-label={label} title={title} disabled={disabled} onClick={onClick}
      data-tour={tourName(label)}>
      {text}</button>;
  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= layers.length) return;
    const next = layers.slice();
    next.splice(to, 0, next.splice(from, 1)[0]);
    st.edit(() => ({ layers: next }));
  };
  const move = (dir: number) => { if (l) reorder(i, i + dir); };
  // The list shows the top first: a row's place there is n - 1 - its index.
  const n = layers.length, listRef = useRef<HTMLOListElement>(null);
  const order = useDragOrder(listRef, (from, to) => reorder(n - 1 - from, n - 1 - to));
  function remove() {
    if (!l) return;
    st.edit((L) => ({ layers: L.layers.filter((x) => x !== l) }));
    for (const set of [st.muted, st.solo]) if (set.peek().has(l.id)) st.toggle(set, l.id);
    const left = st.look.peek().layers;
    st.select(left[Math.min(i, left.length - 1)]?.id ?? null);
    const step = st.step();
    toast(`Deleted “${l.title}”.`, { action: { label: 'Undo', onClick: () => st.undoStep(step) } });
  }
  // Add a layer (shelf.tsx): one source, or a preset's layers above the selected one, with the globals it
  // needs; each where the selected layer plays (none selected: the whole rig).
  const made = (e: Entry) => (isPreset(e) ? presetLayers(e, st.data.library, st.data.rig) : null);
  const placed = (x: Layer): Layer => (l ? { ...x, groups: [...(l.groups ?? [])],
    ...(l.tags?.length ? { tags: [...l.tags] } : {}) } : x);
  const add = () => import('../shelf/shelf.tsx').then(({ openShelf }) => openShelf({
    mode: 'layer', library: st.data.library, audition: { pv, layer: l || {}, layers: made },
    onPick: (e) => {
      if (isPreset(e)) {
        const list = made(e)?.map(placed);
        if (!list) return toast(`${e.title} needs a module this library lacks.`, { kind: 'warn' });
        const at = st.selected.peek() ? st.look.peek().layers.indexOf(st.selected.peek()!) + 1 : undefined;
        const o = { step: `Added the preset “${e.title}”`, kind: 'add', merge: `preset:${Date.now()}` } as const;
        if (e.globals) st.edit((L) => ({ globals: withPresetGlobals(L.globals, e) }), o);   // one step, all of it
        list.forEach((layer, i) => insertLayer(st, layer, at === undefined ? undefined : at + i, o));
        return;
      }
      insertLayer(st, placed(layerFromPattern(e, st.data.rig)));
    } })).catch(loadFailed);
  return (
    <section class="pane pane-layers" data-pane="layers" aria-label="Layers" data-tour="layers">
      <div class="pane-head"><h2 class="pane-title"><SideFold st={st} panel="layers" /></h2>
        <div class="pane-tools">
          {icon('Move layer up', 'Move up (toward the top)', '↑', !l || i >= layers.length - 1, () => move(+1))}
          {icon('Move layer down', 'Move down (toward the bottom)', '↓', !l || i <= 0, () => move(-1))}
          {icon('Duplicate layer', 'Duplicate layer', '⧉', !l, () => {
            if (l) insertLayer(st, makeLayer({ ...cleanLayer(l), title: `${l.title} copy` }, st.data.rig), i + 1);
          })}
          {icon('Delete layer', 'Delete layer', '🗑', !l, remove)}
          <button type="button" class="btn small primary" title="Add a layer from the library" onClick={add}
            data-tour="layers-add">
            + Add</button>
        </div></div>
      <div class="pane-body">
        <ol class="layer-list" aria-label="Layers, top first" ref={listRef}>
          {layers.map((x, k) => <LayerRow key={x.id} l={x} st={st} grip={order.grip(n - 1 - k)}
            drop={order.drop(n - 1 - k, n)} dragging={order.dragging === n - 1 - k} />).reverse()}</ol>
      </div>
    </section>);
}

function LayerRow({ l, st, grip, drop, dragging }: { l: Layer; st: Studio;
  grip: ReturnType<ReturnType<typeof useDragOrder>['grip']>; drop?: string; dragging: boolean }) {
  const id = l.id, status = st.status.of(id), title = l.title || 'Layer';
  const said = STATE_TEXT[status.kind];
  // A failing layer adds nothing while the rest play on; its line says why, in place of its groups (the same height,
  // so an error that comes and goes never moves the panel).
  const failing = status.kind === 'compile' || status.kind === 'runtime';
  const muted = st.muted.value.has(id), soloed = st.solo.value.has(id), selected = id === st.selectedId.value;
  const ms = st.heavy.value.get(id), blendId = useId(), select = () => st.select(id);
  return (
    <li class={cx('layer', selected && 'selected', st.silent(id) && 'silent', dragging && 'dragging')}
      data-status={status.kind} data-blend={l.blend} data-drop={drop}
      data-tour={`layer:${tourName(title)}`} onClick={(e) => {   // its empty space selects it
        const t = e.target as HTMLElement;
        if (t === e.currentTarget || t.matches('.layer-groups, .layer-top, .layer-bottom')) select();
      }}>
      <div class="layer-top"><span class="grip" title="Drag to reorder" aria-hidden="true"
        data-tour={`layer-grip:${tourName(title)}`} {...grip} />
        <div class="ms" role="group" aria-label="Mute and solo">
          <button type="button" class="ms-btn mute" aria-pressed={muted} aria-label={`Mute ${title}`}
            title="Mute in the preview"
            data-tour={`mute:${tourName(title)}`} onClick={() => st.toggle(st.muted, id)}>M</button>
          <button type="button" class="ms-btn solo" aria-pressed={soloed} aria-label={`Solo ${title}`}
            title="Solo in the preview"
            data-tour={`solo:${tourName(title)}`} onClick={() => st.toggle(st.solo, id)}>S</button></div>
        <LayerName st={st} l={l} class="layer-name" show={(rename) => <button type="button" class="layer-name"
          aria-current={selected} onClick={select} {...rename}
          title={`${title} — ${said}${status.message ? `: ${status.message}` : ''}${ms ? `. ${heavyText(ms)}` : ''}`}>
          {title}</button>} />
        <span class="sr-only">{`, ${said}`}</span></div>
      <div class="layer-bottom" data-tour={`level:${tourName(title)}`}>
        <label for={blendId} class="sr-only">Blend for {title}</label>
        <select id={blendId} class="blend-select" value={l.blend} data-tour={`blend:${tourName(title)}`}
          onChange={(e) => {
            const blend = e.currentTarget.value as Layer['blend'];
            st.editLayer(id, () => ({ blend }));
          }}>
          {blendOptions().map(([v, label, help]) => <option value={v} title={help}>{label}</option>)}</select>
        <Scrub label={`Level for ${title}`} min={0} max={100} step={1} unit="%" value={Math.round(l.level * 100)}
          set={(v) => st.editLayer(id, () => ({ level: v / 100 }))} /></div>
      <span class={cx('layer-groups', failing && 'layer-issue')}>
        {failing ? `${said}${status.message ? `: ${status.message}` : ''}` : st.groupNames(l.groups, l.tags)}</span>
    </li>);
}

/** What starts a rename on a layer's name: a double-click, or F2 with it focused. */
type Rename = { 'aria-keyshortcuts': string; 'data-layer-name': string; onDblClick: () => void;
  onKeyDown: (e: KeyboardEvent) => void };

/** A layer's name, renamed in place: `show` draws it, spreading `rename` on it; Enter or leaving the field keeps the
 * new name, Escape the old. The row's and a phone's settings head's. The field is uncontrolled, so a redraw while it
 * is open (a status, a heavy layer) keeps what is typed. */
export function LayerName({ st, l, show, class: cls }: { st: Studio; l: Layer; class: string;
  show: (rename: Rename) => JSX.Element }) {
  const [renaming, setRenaming] = useState(false), ref = useRef<HTMLInputElement>(null), kept = useRef(false);
  useLayoutEffect(() => { if (renaming) { ref.current?.focus(); ref.current?.select(); } }, [renaming]);  // keys go in
  if (!renaming) {
    return show({ 'aria-keyshortcuts': 'F2', 'data-layer-name': l.id, onDblClick: () => setRenaming(true),
      onKeyDown: (e) => { if (e.key === 'F2') { e.preventDefault(); setRenaming(true); } } });
  }
  return <input type="text" class={`${cls} layer-rename`} aria-label="Layer name" maxlength={80} spellcheck={false}
    ref={ref} defaultValue={l.title} onBlur={(e) => {
      const to = e.currentTarget.value.trim();
      setRenaming(false);
      if (!kept.current && to !== l.title) st.editLayer(l.id, () => ({ title: to || 'Layer' }));
      kept.current = false;
    }} onKeyDown={(e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      kept.current = e.key === 'Escape';         // the name stays as it was
      e.currentTarget.blur();
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-layer-name="${l.id}"]`)?.focus());
    }} />;
}
