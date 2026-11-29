// Parts of the app loaded on first use, and what happens when one fails to load.
import { useEffect, useState } from 'preact/hooks';

import { reloadIfIdle } from '../updates.ts';
import { toast } from './toast.ts';

let loadToast = false;
/** A new build (SPEC "Updates"), or a lazy part of the app failed to load (most likely a deploy replaced its file):
 *  the page reloads onto it when nothing is unsaved, else says so, one toast however many parts fail. */
export async function loadFailed(err?: unknown) {
  if (err) console.error(err);
  if (await reloadIfIdle().catch(() => false) || loadToast) return;
  loadToast = true;
  toast('Folly Studio was updated. Reload to carry on.',
    { kind: 'error', timeout: 0, action: { label: 'Reload', onClick: () => location.reload() } });
}

/** A lazy part's loader: one that fails says so (loadFailed) and never settles, so nothing waits on it half-done. */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  return () => load().catch((err) => { void loadFailed(err); return new Promise<T>(() => {}); });
}

/** A module loaded on first use, once `when` holds (null until it has loaded). */
export function useLazy<T>(load: () => Promise<T>, when = true): T | null {
  const [mod, setMod] = useState<T | null>(null);
  useEffect(() => { if (when && !mod) lazy(load)().then((m) => setMod(() => m)); }, [when]);
  return mod;
}
