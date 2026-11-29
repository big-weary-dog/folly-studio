// The side column on a wide screen: Layers over Settings, each folding to its head by its title, and the divider
// sizing the split.
import { Splitter } from './splitter.tsx';
import type { SideView } from './panels.ts';
import type { Studio } from './store.ts';

type Panel = 'layers' | 'params';
const NAMES: Record<Panel, string> = { layers: 'Layers', params: 'Settings' };
const other = (p: Panel): Panel => (p === 'layers' ? 'params' : 'layers');

/** What a click on a panel's title does: fold it, or unfold it back to the split. */
const folding = (side: SideView, p: Panel): SideView => (side === other(p) ? 'split' : other(p));

/** A panel's title: on a wide screen, the button that folds it to its head or unfolds it. */
export function SideFold({ st, panel }: { st: Studio; panel: Panel }) {
  const side = st.side.value, name = NAMES[panel], folded = side === other(panel);
  if (st.narrow.value) return <>{name}</>;
  return <button type="button" class="side-fold" aria-expanded={!folded}
    title={folded ? `Show ${name}` : `Collapse ${name} to its header`}
    onClick={() => st.showSide(folding(side, panel))}>{name}</button>;
}

/** The divider between them sizes Layers (a share of the column); a double click resets. */
export const SideDivider = ({ box }: { box: { current: HTMLDivElement | null } }) => (
  <Splitter box={box} pane=".pane-layers" prop="--layers-h" keep="studio.sideSplit" min={15} max={85} rest={50}
    grows={1} class="side-divider" label="Resize layers and settings" title="Drag to resize; double-click to reset"
    reset />);
