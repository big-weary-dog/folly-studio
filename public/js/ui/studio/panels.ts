// The Studio's panels: a phone's or a laptop's, the bottom dock's tab and fold, the phone's tab and the side column,
// each kept in this browser as it is chosen (a bug report's replay sets the signals alone, leaving them).
import { signal } from '@preact/signals';

import { choice, flag } from '../kit/prefs.ts';
import { phoneQuery } from '../phone/viewport.ts';

export const TABS = ['layers', 'look', 'more'] as const;
export type Tab = typeof TABS[number];
export const DOCKS = ['timeline', 'look'] as const;
export type Dock = typeof DOCKS[number];
/** The side column, wide: Layers over Settings (split), or one taking it all and the other down to its head. */
export const SIDES = ['split', 'layers', 'params'] as const;
export type SideView = typeof SIDES[number];

export function createPanels() {
  const kept = { dock: choice('studio.dock', DOCKS, 'timeline'), tab: choice('studio.tab', TABS, 'layers'),
    folded: flag('studio.dockFolded', false), side: choice('studio.side', SIDES, 'split') };
  const narrow = signal(phoneQuery().matches);
  const dock = signal(kept.dock.get()), tab = signal(kept.tab.get()), folded = signal(kept.folded.get());
  const side = signal(kept.side.get());
  const onNarrow = () => { narrow.value = phoneQuery().matches; };
  phoneQuery().addEventListener('change', onNarrow);
  const panels = {
    narrow, dock, tab, folded, side,
    setTab(id: Tab) { tab.value = id; kept.tab.set(id); },
    showDock(id: Dock, unfold = true) {
      dock.value = id;
      kept.dock.set(id);
      if (unfold) panels.fold(false);
    },
    fold(on: boolean) { folded.value = on; kept.folded.set(on); },
    showSide(v: SideView) { side.value = v; kept.side.set(v); },
    disposePanels: () => phoneQuery().removeEventListener('change', onNarrow),
  };
  return panels;
}
