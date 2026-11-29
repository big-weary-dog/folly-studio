// A visitor's work (spec/http "Visitors"): the Studio's look as saved, kept in this browser as it changes; Save asks
// them to sign in, and the first account to open a blank Studio here takes it, the copy here going once that account
// saves or discards it.
import { effect } from '@preact/signals';

import type { Look } from '../../../../shared/schemas/api.ts';
import { confirmDialog } from '../kit/dialog.tsx';
import { navigate, user } from '../session.ts';
import type { Studio } from './store.ts';

const KEY = 'folly-guest-work';

/** The work kept here, as a look to open (never one of the server's: no id), or null. */
export function guestWork(): Look | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!kept || typeof kept !== 'object' || !Array.isArray(kept.layers)) return null;
    return { ...kept, id: '', owner: user.peek()?.id } as Look;
  } catch { return null; }
}

/** An account's Studio opened the work: it is unsaved there, and the copy here goes once it is saved or discarded. */
export function adoptGuestWork(st: Pick<Studio, 'saved' | 'dirty' | 'ready'>) {
  st.saved.value = '';
  const stop = effect(() => {
    if (!st.ready.value || st.dirty.value) return;
    try { localStorage.removeItem(KEY); } catch { /* storage off: nothing kept */ }
    queueMicrotask(() => stop());
  });
}

const write = (st: Pick<Studio, 'body'>) => {
  try { localStorage.setItem(KEY, JSON.stringify(st.body.peek())); } catch { /* storage off: kept for this visit */ }
};

/** Keeps a visitor's edits here, half a second after each: the returned function stops (and writes what is due). */
export function keepGuestWork(st: Pick<Studio, 'body' | 'dirty'>) {
  let due = 0;
  const flush = () => { if (due) { clearTimeout(due); due = 0; write(st); } };
  const stop = effect(() => {
    void st.body.value;
    if (!st.dirty.value) return;
    clearTimeout(due);
    due = window.setTimeout(() => { due = 0; write(st); }, 500);
  });
  addEventListener('pagehide', flush);
  return () => { stop(); flush(); removeEventListener('pagehide', flush); };
}

/** Save, for a visitor: saving is for accounts, so offer to sign in, the work coming along. */
export async function guestSave(st: Pick<Studio, 'body'>) {
  const go = await confirmDialog('Saving is for accounts. Log in or sign up and this look comes with you to save; '
    + 'until then it stays in this browser.', { title: 'Log in to save', ok: 'Log in or sign up' });
  if (!go) return false;
  write(st);
  await navigate('/login?mode=signup&next=/studio', { force: true, replace: true });
  return false;
}
