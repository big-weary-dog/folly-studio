// What the server keeps beside baked frames so they travel small (SPEC "Baked frames"), in
// <framesDir>/<hash>/ with <hash> = wireHash(look.bake.frames.sha256): <n>.br chunks and manifest.json
// (written last) after a bake; <n>.gz chunks on first request. Looks
// with the same frames share a folder; prune() removes folders no bake names. The encoding runs in a
// low-priority worker thread, one job at a time (frame-jobs.ts), wire encodes in the lane bakes use. The folder stays
// under a disk cap (frames-disk.ts); frames it evicted are baked again on demand.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { createFailures } from './failures.ts';
import { framesPath, MAX_FRAMES_BYTES } from './frame-files.ts';
import { createFrameJobs } from './frame-jobs.ts';
import { createFramesDisk, shaOf } from './frames-disk.ts';
import { WIRE_QUALITY, wireHash } from './frames-wire.ts';
import { createLane } from './lane.ts';
import type { Logger } from './log.ts';
import type { Store, StoredLook } from './store.ts';

/** A wire folder's name (wireHash). */
export const HASH = /^[0-9a-f]{32}$/;
const unbrotli = promisify(zlib.brotliDecompress);
const exists = (file: string) => fs.stat(file).then((st) => st.isFile(), () => false);

/** `lane` is shared with the bake queue; `rebake(look)` → true when it queued a bake for frames that are gone. */
export function createFramesCache({ framesDir, store, log = console, quality = WIRE_QUALITY, maxBytes,
  lane = createLane(), jobs = createFrameJobs({ log }), rebake = async () => false }: { framesDir: string,
  store: Pick<Store, 'looks'>, log?: Logger, quality?: number, maxBytes?: number,
  lane?: ReturnType<typeof createLane>, jobs?: ReturnType<typeof createFrameJobs>,
  rebake?: (look: StoredLook) => Promise<boolean> }) {
  quality = Math.min(11, Math.max(1, Math.round(Number(quality) || WIRE_QUALITY))); // brotli's 1..11
  type Job = { promise?: Promise<unknown>, sha: string | null, done?: number, chunks?: number };
  const encoding = new Map<string, Job>(); // hash → { promise, done, chunks, sha }: encodes queued or running
  const failed = createFailures();       // hashes whose frames could not be encoded (retried after a while)
  const making = new Map<string, Job>();  // file → { promise, sha }: gzip chunks being made
  const dir = (hash: string) => path.join(framesDir, hash);
  const hashOf = (look: StoredLook | null | undefined) => (shaOf(look) ? wireHash(shaOf(look)!) : null);
  const busy = () => new Set([...encoding.values(), ...making.values()].map((j) => j.sha));
  const disk = createFramesDisk({ framesDir, store, maxBytes, busy, log });

  async function run(look: StoredLook, hash: string, job: Job) {
    if (await exists(path.join(dir(hash), 'manifest.json'))) return true;
    const file = framesPath(framesDir, look.id);
    if (!(await exists(file))) return false;
    const started = Date.now();
    const r = await jobs.run('wire', { file, sha256: job.sha!, dir: dir(hash), hash, quality,
      maxBytes: MAX_FRAMES_BYTES }, (p) => Object.assign(job, p));
    log.info?.(`[frames] look ${look.id}: ${r.frames} frames, ${r.bytes} bytes to stream `
      + `(${(r.bytes / r.raw * 100).toFixed(1)} %, brotli ${quality}), ${Date.now() - started} ms`);
    return true;
  }

  /** Queue a look's frames for encoding; resolves true once its chunks are stored. */
  function encode(lookOrId: string | StoredLook): Promise<boolean> {
    const look = typeof lookOrId === 'string' ? store.looks.get(lookOrId) : lookOrId;
    const hash = hashOf(look);
    if (!hash) return Promise.resolve(false);
    if (encoding.has(hash)) return encoding.get(hash)!.promise as Promise<boolean>;
    const job: Job = { done: 0, chunks: 0, sha: shaOf(look) };
    const promise = lane.run(() => run(look!, hash, job)).catch((err) => {
      log.error?.(`[frames] look ${look!.id}: could not encode its frames:`, err);
      return false;
    }).then((ok) => {
      encoding.delete(hash);
      if (!ok) failed.add(hash);
      return prune().then(() => disk.enforce()).then(() => ok);
    });
    job.promise = promise;
    encoding.set(hash, job);
    disk.touch(look!);
    return promise;
  }

  async function wire(look: StoredLook) {
    const hash = hashOf(look);
    if (!hash) return { state: 'none' };
    if (await exists(path.join(dir(hash), 'manifest.json'))) { disk.touch(look); return { state: 'ready', hash }; }
    if (failed.has(hash)) return { state: 'failed', hash };
    if (!encoding.has(hash)) {
      if (await exists(framesPath(framesDir, look.id))) encode(look); // an older bake, or a restart cut it short
      else if (await rebake(look)) return { state: 'pending', hash, done: 0, chunks: 0 }; // evicted
      else return { state: 'none' };
    }
    const job = encoding.get(hash);
    return { state: 'pending', hash, done: job?.done ?? 0, chunks: job?.chunks ?? 0 };
  }

  const read = (file: string) => fs.readFile(file).catch(() => null);

  /** `file`, made by make() (a worker job) unless it is there already; one at a time per file. */
  async function made(file: string, sha: string | null, make: () => Promise<unknown>) {
    if (await exists(file)) return file;
    if (!making.has(file)) {
      const promise = fs.mkdir(path.dirname(file), { recursive: true }).then(make).then(() => file);
      making.set(file, { sha, promise });
      promise.catch(() => {}).finally(() => {
        making.delete(file);
        disk.enforce();
      });
    }
    return making.get(file)!.promise as Promise<string>;
  }

  async function chunk(hash: string, n: number, enc: 'br' | 'gzip' | null) {
    if (!HASH.test(hash) || !Number.isInteger(n) || n < 0) return null;
    const br = path.join(dir(hash), `${n}.br`);
    if (enc === 'br') { const body = await read(br); return body && { body, encoding: 'br' }; }
    if (!(await exists(br))) return null;
    if (enc === 'gzip') {
      const manifest = await read(path.join(dir(hash), 'manifest.json'));
      if (!manifest) return null; // still being encoded
      const out = path.join(dir(hash), `${n}.gz`), { channels } = JSON.parse(manifest.toString());
      await made(out, null, () => jobs.run('gzip', { br, channels, out }));
      return { body: await fs.readFile(out), encoding: 'gzip' };
    }
    return { body: await unbrotli(await fs.readFile(br)), encoding: null };
  }

  /** Remove hash folders that no look's bake names (and that nothing is encoding). */
  async function prune() {
    const live = new Set([...encoding.keys(), ...store.looks.list((l) => hashOf(l)).map(hashOf)]);
    const names = await fs.readdir(framesDir).catch(() => [] as string[]);
    const dead = names.filter((name) => HASH.test(name) && !live.has(name));
    await Promise.all(dead.map((name) => fs.rm(dir(name), { recursive: true, force: true }).catch(() => {})));
  }

  return {
    hashOf, wire, encode, chunk, prune, disk,
    touch: (look: StoredLook) => disk.touch(look),
    /** Frames that are gone (evicted) are baked again: true when that is under way. */
    restore: (look: StoredLook) => rebake(look),
    manifest: (hash: string) => (HASH.test(hash) ? read(path.join(dir(hash), 'manifest.json')) : Promise.resolve(null)),
    async idle() {
      while (encoding.size || making.size) {
        await Promise.all([...encoding.values(), ...making.values()].map((j) => j.promise)).catch(() => {});
      }
    },
    close: () => jobs.close(),
  };
}
