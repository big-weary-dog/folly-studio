// The Studio's light view on a phone (spec/studio "Phones"): the tabs under the 3D view, a layer's settings
// opened from its row in the same panel, and More: the 3D view's options.
import '../../../css/phone.css';

import { signal } from '@preact/signals';

import { closeOnPick, placeMenu } from '../studio/menu.ts';
import { cx, humanize, useDomId } from '../kit/format.ts';
import { Switch } from '../kit/field.tsx';
import { Segments } from '../kit/segments.tsx';
import type { Preview } from '../studio/preview.ts';
import { TABS } from '../studio/panels.ts';
import type { Studio } from '../studio/store.ts';
import { LayerName } from '../layers/layers.tsx';

/** The layer whose settings Layers shows; the Studio clears it as it closes. */
export const drill = signal<string | null>(null);

/** The Studio's attributes for the light view: settings show while their layer stays the selected one. */
export const phoneAttrs = (st: Studio) => ({
  'data-drill': drill.value && drill.value === st.selectedId.value ? '' : undefined });

/** The tabs. */
export function PhoneTabs({ st }: { st: Studio }) {
  const tab = st.tab.value;
  return (
    <Segments label="Studio panels" class="studio-tabs" btn="tab" value={tab} attrs={(id) => ({ 'data-tab': id })}
      options={TABS.map((id) => [id, humanize(id)] as const)}
      set={(id) => { if (id === 'layers' && tab === 'layers') drill.value = null; st.setTab(id); }} />);
}

/** Tapping a layer's name (which selects it first) opens its settings. */
export const openOnTap = (st: Studio) => (e: MouseEvent) => {
  if ((e.target as Element).closest('.layer-name')) drill.value = st.selectedId.peek();
};

/** Over a layer's settings: back, name, mute, and a menu for solo. */
export function SettingsHead({ st }: { st: Studio }) {
  const l = st.selected.value, menu = useDomId('menu-');
  if (!l) return null;
  const toggle = (set: typeof st.muted, word: string) => <button type="button"
    class={cx('ms-btn', word.toLowerCase())} aria-pressed={set.value.has(l.id)} aria-label={`${word} ${l.title}`}
    title={`${word} in the preview`}
    onClick={() => st.toggle(set, l.id)}>{word}</button>;
  return (
    <div class="phone-head">
      <button type="button" class="btn small ghost phone-back" onClick={() => { drill.value = null; }}>
        ‹ Layers</button>
      <LayerName st={st} l={l} class="phone-title" show={(rename) => <h2 class="phone-title" tabIndex={0} {...rename}>
        {l.title || 'Layer'}</h2>} />
      <div class="phone-ms" role="group" aria-label="Layer actions">
        {toggle(st.muted, 'Mute')}
        <button type="button" class="phone-layer-menu" popovertarget={menu} aria-haspopup="menu"
          aria-label="Layer menu">•••</button>
        <div class="menu phone-layer-actions" id={menu} popover="auto" onBeforeToggle={(e) => placeMenu(e, 'right')}
          onClick={closeOnPick}>{toggle(st.solo, 'Solo')}</div></div>
    </div>);
}

/** More: what the light view keeps out of the way. */
export function MorePane({ pv }: { pv: Preview }) {
  const leds = pv.mode.value === 'points';
  return (
    <section class="pane pane-more" data-pane="more" aria-label="More"><div class="pane-body more-body">
      <h3 class="look-h">3D view</h3>
      <Switch label="Show unlit: unlit LEDs, faintly" class="more-row" checked={pv.ghost.value}
        onChange={(on) => pv.setGhost(on)} />
      <Switch label="LEDs: every LED a dot in its exact colour, the lightest view" class="more-row" checked={leds}
        onChange={(on) => pv.setMode(on ? 'points' : 'playa')} />
    </div></section>);
}
