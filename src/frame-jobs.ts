// The encoder: one worker thread at nice 10 (src/frames-worker.ts), started on demand and stopped when it has been
// idle a while, one job at a time.
import { Worker } from 'node:worker_threads';

import type { Jobs } from './frames-worker.ts';
import { createLane } from './lane.ts';
import type { Logger } from './log.ts';

export function createFrameJobs({ nice = 10, idleMs = 30_000, log = console }: { nice?: number, idleMs?: number,
  log?: Logger } = {}) {
  const lane = createLane();
  type Progress = (p: { done: number, chunks: number }) => void;
  type Waiting = { resolve(r: unknown): void, reject(e: Error): void, onProgress?: Progress };
  // Each thread has its own jobs (id → { resolve, reject, onProgress }): a stopped thread's exit, which can come
  // after its replacement took a job, fails only its own.
  type Thread = { w: Worker, waiting: Map<number, Waiting> };
  let worker: Thread | null = null, seq = 0;
  let timer: NodeJS.Timeout | undefined;

  function start(): Thread {
    if (worker) return worker;
    const w = new Worker(new URL('./frames-worker.ts', import.meta.url), { workerData: { nice } });
    w.unref(); // never keeps the process alive
    const waiting = new Map<number, Waiting>(), thread = { w, waiting };
    const fail = (err: Error) => {
      if (worker === thread) worker = null;
      for (const job of waiting.values()) job.reject(err);
      waiting.clear();
    };
    w.on('message', ({ id, progress, ok, result, error }) => {
      const job = waiting.get(id);
      if (!job) return;
      if (progress) return job.onProgress?.(progress);
      waiting.delete(id);
      if (ok) job.resolve(result);
      else job.reject(new Error(error));
    });
    w.on('error', (err) => {
      log.error?.('[frames] the encoder thread failed:', err);
      fail(err);
    });
    w.on('exit', (code) => fail(new Error(`the encoder thread stopped (exit ${code})`)));
    return (worker = thread);
  }

  function stop() {
    clearTimeout(timer);
    const w = worker?.w;
    worker = null;
    return w ? w.terminate().then(() => {}, () => {}) : Promise.resolve();
  }

  function run<K extends keyof Jobs>(kind: K, args: Parameters<Jobs[K]>[0], onProgress?: Progress) {
    clearTimeout(timer);
    return lane.run(() => new Promise<Awaited<ReturnType<Jobs[K]>>>((resolve, reject) => {
      const id = ++seq;
      const { w, waiting } = start();
      waiting.set(id, { resolve: resolve as Waiting['resolve'], reject, onProgress });
      w.postMessage({ id, kind, args });
    })).finally(() => {
      if (!lane.size) (timer = setTimeout(stop, idleMs)).unref();
    });
  }

  return { run, close: stop };
}
