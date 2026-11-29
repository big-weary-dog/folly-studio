// What a Studio opens: the rig, the library and a look, which is a bug report's moment (?report=<id>, admins), the
// tutorial's practice look (?tour=<path>), the look at /studio/<id>, or, blank, a visitor's work kept in this browser
// (guest-work.ts), an account taking it unsaved, and with none New look: the Start a look picker over a blank look.
import { batch } from '@preact/signals';

import { api, statusOf } from '../../api.ts';
import { replaceUrl, user } from '../session.ts';
import { toast } from '../kit/toast.ts';
import { startLook } from '../layers/layers.tsx';
import { loadReport } from '../bug-report/report-studio.ts';
import type { TimelineState } from '../timeline/state.ts';
import { loadLibrary, loadRig } from './data.ts';
import { adoptGuestWork, guestWork } from './guest-work.ts';
import type { Preview } from './preview.ts';
import type { Studio } from './store.ts';

type Ctx = { st: Studio; pv: Preview; tl: TimelineState; els: Record<'canvas' | 'viewer', HTMLElement> };

/** The look to open (null: a new one); one that fails says so and opens a new one, if the Studio is still `live`. */
async function loadLook(id: string | undefined, live: () => boolean) {
  try {
    return id ? (await api.look(id)).look : null;
  } catch (err) {
    if (!live()) return null;
    toast(statusOf(err) === 404 ? 'That look was not found (or is not shared). Starting a new one.'
      : (err as Error).message, { kind: 'error' });
    replaceUrl('/studio');
    return null;
  }
}

/** Loads and sets the Studio up while `alive`. */
export async function openLook({ st, pv, tl, els }: Ctx, lookId: string | undefined, query: URLSearchParams,
  alive: () => boolean) {
  const visitor = !user.peek();
  const library = loadLibrary().catch((err) => {
    toast.fail(err, 'Library unavailable: ');
    return [];
  });
  const replay = query.get('report') ? loadReport(query.get('report')!) : null, practice = query.get('tour');
  const blank = !replay && !lookId && !practice, kept = blank ? guestWork() : null;
  const look = replay ? replay.then((r) => r.look) : kept ? Promise.resolve(kept)
    : loadLook(lookId, st.request('load'));
  try {
    const [rig, lib, loaded] = await Promise.all([loadRig(), library, look]);
    let from = loaded, view: string | null = null;
    // The tutorial's practice look: an unsaved one made from library presets (tour/practice.ts).
    if (practice && !from) ({ look: from, view } = await (await import('../tour/practice.ts'))
      .loadPractice(practice, lib, rig));
    if (!alive()) return;
    batch(() => {   // ready with its preview and view set, so a tutorial step never starts on a view still changing
      st.setup(rig, lib, from);
      pv.start(els.canvas as HTMLCanvasElement, els.viewer, rig, lib);
      if (view) pv.viewer?.setView(view);
    });
    if (replay) await (await replay).apply(st, pv, tl);
    else if (kept && !visitor) adoptGuestWork(st);
    else if (blank && !kept) void startLook(st, pv);
  } catch (err) {
    if (!alive()) return;
    pv.msg.value = { text: `Could not open the Studio: ${(err as Error).message}`, error: true };
    toast.fail(err);
  }
}
