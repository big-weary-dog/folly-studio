// What a page loads from the server and the work its buttons start: its data, why it failed, and busy while working.
import { useEffect, useState } from 'preact/hooks';

import { toast } from '../kit.tsx';

/** fn()'s answer (null until it comes), why it failed, reload() and set() for a change made here; fn runs again
 *  when `deps` change. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, set] = useState<T | null>(null), [error, setError] = useState('');
  const reload = () => fn().then((v) => { set(() => v); setError(''); }, (err) => setError((err as Error).message));
  useEffect(() => { void reload(); }, deps);
  return { data, error, reload, set };
}

/** busy while run(work) runs; what work throws is toasted. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); } catch (err) { toast((err as Error).message, { kind: 'error' }); } finally { setBusy(false); }
  };
  return { busy, run };
}
