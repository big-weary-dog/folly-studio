// A collection's file: its documents read at start, and every change written whole (atomic-file.ts), the writes
// serialized and coalesced, a failed one tried again until it lands.
import { promises as fsp } from 'node:fs';

import { writeFileAtomic } from './atomic-file.ts';
import type { Log } from './log.ts';

/** The documents in `file` (none when it is missing or blank), each with a string id. */
export async function readDocs<T extends { id: string }>(file: string): Promise<T[]> {
  const text = await fsp.readFile(file, 'utf8').catch((err) => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (text === undefined || !text.trim()) return [];
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`store: ${file} is not valid JSON (${(err as Error).message})`, { cause: err });
  }
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
  if (!items) throw new Error(`store: ${file} does not hold an array`);
  return items.filter((item: { id?: unknown } | null) => item && typeof item.id === 'string');
}

/** Writes `docs()` (each document's JSON) to `file` on schedule(): one write at a time, the changes made while one
 * runs joined in the next. */
export function collectionWriter(file: string, docs: () => string[], log: Pick<Log, 'error'>) {
  let chain = Promise.resolve(), queued = false, lastError: unknown = null;
  // A failed write stays due: tried again after a backoff (1 s doubling to a minute), or at once by flush().
  let retry: NodeJS.Timeout | undefined, backoff = 0;

  function schedule() {
    if (queued) return chain;
    queued = true;
    clearTimeout(retry);
    chain = chain.then(async () => {
      queued = false; // anything changed from here on schedules another write
      const items = docs();
      const text = items.length ? `[\n${items.join(',\n')}\n]\n` : '[]\n';
      try {
        await writeFileAtomic(file, text);
        lastError = null; backoff = 0;
      } catch (err) {
        lastError = err;
        log.error(`store: could not write ${file}:`, err);
        backoff = Math.min(backoff * 2 || 1000, 60_000);
        if (!queued) retry = setTimeout(schedule, backoff).unref();
      }
    });
    return chain;
  }

  return { schedule, pending: () => chain, queued: () => queued, lastError: () => lastError,
    retry: () => (lastError ? schedule() : chain), stop: () => clearTimeout(retry) };
}
