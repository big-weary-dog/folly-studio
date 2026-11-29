// Named versions (spec/looks "Named versions"): "Save a named version…" saves the work and names the version it
// is; Rename names a past one, which keeps it (at most 50). An empty name unnames it, and the next save may prune it.
import type { VersionListed } from '../../../../shared/schemas/api.ts';
import { api } from '../../api.ts';
import { askText } from '../kit/dialog.tsx';
import { toast } from '../kit/toast.ts';
import type { Studio } from '../studio/store.ts';

/** Ask for a name: the trimmed name, '' to unname (when `clear`), or undefined when cancelled. */
const askName = ({ title, ok, value, text, clear = false }: { title: string, ok: string, value?: string,
  text: string, clear?: boolean }) => askText({ title, ok, value, text, label: 'Name', line: true, min: clear ? 0 : 1,
  max: 80, placeholder: 'Before the drop rework' });

/** "Save a named version…": saves now (a version if what plays changed) and names the version the look is. */
export async function saveNamed(st: Studio) {
  const name = await askName({ title: 'Save a named version', ok: 'Save', text: 'Saves your work now and names this '
    + 'version.' });
  return !!name && st.save({ versionName: name });
}

/** Rename (or name) version `v`; an empty name unnames it. Resolves with the version as listed now. */
export async function rename(st: Studio, v: VersionListed) {
  const id = st.look.peek().id, name = await askName({ title: `Name version ${v.n}`, ok: 'Name it', value: v.name,
    clear: !!v.name, text: v.name ? 'Leave it empty to unname it.' : 'A named version is kept until you unname it.' });
  if (!id || name === undefined || (!name && !v.name)) return null;
  try { return (await api.nameVersion(id, v.n, name || null)).version; }
  catch (err) { toast.fail(err); return null; }
}
