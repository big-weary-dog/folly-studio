// A lane runs its tasks one at a time: bakes and frame encoding share one, the low-priority lane.

/** A queue that runs one task at a time, in order: run(fn) → fn()'s result; size: tasks queued or running. */
export function createLane() {
  let tail: Promise<unknown> = Promise.resolve(), size = 0;
  const run = <T>(fn: () => T | Promise<T>) => {
    size++;
    const p = tail.then(fn).finally(() => { size--; });
    tail = p.catch(() => {});
    return p;
  };
  return { run, get size() { return size; } };
}
