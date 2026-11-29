// The History drawer beside the 3D view (spec/looks "The History drawer"): one list, this session's steps above and
// the look's saved versions below, each a click from being the work. Undo and Redo sit in its head.
import '../../../css/history.css';

import { Drawer, type DrawerHandle } from '../studio/drawer.tsx';
import type { Studio } from '../studio/store.ts';
import { StepsList } from './steps-list.tsx';
import { hasVersions, Versions } from './versions.tsx';

export function HistoryDrawer({ d, st }: { d: DrawerHandle, st: Studio }) {
  const at = st.history.at.value, last = st.history.list.value.length - 1;
  return <Drawer d={d} title="History" class="history-drawer" actions={<>
    <button type="button" class="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={at <= 0} data-tour="undo"
      onClick={() => st.undo()}>↶</button>
    <button type="button" class="icon-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={at >= last}
      onClick={() => st.redo()}>↷</button></>}>
    <StepsList st={st} />
    {hasVersions(st) && <Versions st={st} open={d.open} />}
  </Drawer>;
}
