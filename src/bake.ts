// The bake queue on the trusted side (SPEC "Baked frames"): it runs the render box (src/render-box.ts) one look at a
// time, in the low-priority lane it shares with frame encoding (lane.ts), and keeps each bake's frames (frame-files.ts)
// and record (look.bake: Bake). A look that renders what another already baked takes its frames (render-key.ts).

import { promises as fs, readFileSync } from 'node:fs';

import type { Light } from '../core/pattern-core.ts';
import type { Bake, FlashSettings } from '../shared/schemas/api.ts';
import { extrasOf } from '../shared/schemas/look.ts';
import type { Rig } from '../shared/schemas/rig.ts';
import { atomically, writeFileAtomic } from './atomic-file.ts';
import { boxDigester } from './box-digest.ts';
import { BakeError } from './box-output.ts';
import { framesPath, removeFrames } from './frame-files.ts';
import { checkFrames, failedBake } from './frames-check.ts';
import { createLane } from './lane.ts';
import type { Logger } from './log.ts';
import type { RenderBox } from './render-box.ts';
import { bakeSeconds, layersHash, renderFields, renderKey } from './render-key.ts';
import type { Store, StoredLook } from './store.ts';

/** The rig file's LED count, or null when it cannot be read. */
function readRigCount(rigFile: string) {
  try { return (JSON.parse(readFileSync(rigFile, 'utf8')) as Rig).count; } catch { return null; }
}

/**
 * The bake queue: request(lookId) → its bake record, restore(look), idle(), stop(), size. A bake renders the look's
 * render fields and duration as they are when it starts, and is kept only if they are unchanged when it ends;
 * onFrames(lookId) then hears of it. restore() bakes evicted frames again, checking them afresh.
 * request() throws BakeError with `status` 503 (no box) or 429 (full). loadLight: the
 * light settings (the light store's current), read as each bake is checked.
 */
export function createBakeQueue({ store, box, framesDir, rigFile, maxQueue = 16, log = console, onFrames,
  lane = createLane(), flash, loadLight }: { store: Pick<Store, 'looks'>, box: Pick<RenderBox, 'probe' | 'render'> & {
  stop?(): void, config?: Partial<RenderBox['config']>, ready?(): Promise<void>,
  refusal?(): Promise<BakeError | null> }, framesDir: string,
  rigFile: string, maxQueue?: number,
  log?: Logger, onFrames?: (id: string) => unknown, lane?: ReturnType<typeof createLane>, flash?: FlashSettings,
  loadLight?: () => Light }) {
  const source = 'render-box';
  const pending: string[] = [];
  const asking = new Set<string>();    // ids between request() and the queue, so a double click is one bake
  const restoring = new Set<string>(); // ids whose evicted frames are being baked again
  const digest = boxDigester(box.config);
  let running: string | null = null, waiters: (() => void)[] = [], rig: { sig: string, value?: Rig } = { sig: '' };
  // Bakes cut short by a restart are marked failed, so nobody waits on them.
  const cut = (l: StoredLook) => ['queued', 'running'].includes(l.bake?.status ?? '');
  for (const look of store.looks.list(cut)) {
    store.looks.update(look.id, { bake: failedBake('The bake was interrupted by a restart; bake again.') });
  }
  // Bakes of another rig (STUDIO_RIG changed since) cannot play on this one: failed, their frames and review gone.
  const count = readRigCount(rigFile);
  const foreign = (l: StoredLook) => count !== null && l.bake?.status === 'done' && !!l.bake.analysis
    && l.bake.analysis.pixels !== count;
  for (const look of store.looks.list(foreign)) {
    store.looks.update(look.id, { bake: failedBake('It was baked on another rig; bake again.'),
      reviewed: false, reviewedBy: undefined, flashOverride: undefined });
    removeFrames(framesDir, look.id).catch(() => {});
  }

  async function loadRig(): Promise<Rig> {
    const st = await fs.stat(rigFile);
    const sig = `${st.mtimeMs}:${st.size}`;
    if (rig.sig !== sig) rig = { sig, value: JSON.parse(await fs.readFile(rigFile, 'utf8')) };
    return rig.value!;
  }

  /** A done bake with this renderKey (or these frames) whose file is still there: { look, file }. */
  async function stored({ key, sha }: { key?: string, sha?: string }) {
    const match = (l: StoredLook) => l.bake?.status === 'done' && l.bake.frames
      && (key ? l.bake.renderKey === key : l.bake.frames.sha256 === sha);
    for (const look of store.looks.list(match)) {
      const file = framesPath(framesDir, look.id);
      if (await fs.stat(file).then((st) => st.isFile(), () => false)) return { look, file };
    }
    return null;
  }

  /** Give look `id` the frames in `file`: a hard link (a copy where links fail), placed atomically. */
  async function adopt(id: string, file: string) {
    const to = framesPath(framesDir, id);
    if (file !== to) await atomically(to, (tmp) => fs.link(file, tmp).catch(() => fs.copyFile(file, tmp)));
  }

  const secondsOf = (look: StoredLook) => bakeSeconds(look, box.config?.seconds);
  const matches = (id: string, hash: string, seconds: number) => {
    const now = store.looks.get(id);
    return now && layersHash(renderFields(now)) === hash && secondsOf(now) === seconds;
  };
  async function verifyBake(look: StoredLook, bytes: Uint8Array, boxStats?: Bake['boxStats']) {
    const seconds = secondsOf(look);
    const out = checkFrames(bytes, { rig: await loadRig(), maxBytes: box.config?.maxFramesBytes,
      boxStats, seconds, flash, light: loadLight?.() });
    Object.assign(out.bake, { layersHash: layersHash(renderFields(look)),
      renderKey: renderKey(look, seconds, await digest()), seconds });
    return out;
  }
  async function reuse(look: StoredLook, hit: { look: StoredLook, file: string }) {
    const out = await verifyBake(look, await fs.readFile(hit.file), hit.look.bake?.boxStats);
    return attach(look.id, out, hit.file);
  }
  async function attach(id: string, out: ReturnType<typeof checkFrames>, file?: string) {
    const current = () => matches(id, out.bake.layersHash!, out.bake.seconds!);
    if (!current()) return null;
    if (out.frames) {
      try {
        if (file) await adopt(id, file);
        else await writeFileAtomic(framesPath(framesDir, id), out.frames);
      } catch (err) {
        log.error?.(`[bake] look ${id}: could not store frames:`, err);
        out.bake = { ...out.bake, ok: false, status: 'failed', frames: undefined,
          reason: 'The baked frames could not be stored.' };
      }
    }
    // Gone or changed while its frames were stored (a DELETE's removal may run before they land): drop them.
    if (!current()) {
      if (out.bake.frames && file !== framesPath(framesDir, id)) await removeFrames(framesDir, id);
      return null;
    }
    const saved = store.looks.update(id, { bake: out.bake });
    if (!saved) await removeFrames(framesDir, id);
    else if (out.bake.frames) onFrames?.(id);
    return saved?.bake ?? null;
  }

  async function bakeOne(id: string) {
    const look = store.looks.get(id);
    if (!look) return;
    const restore = restoring.has(id) && look.bake?.frames ? look.bake : null;
    const hash = layersHash(renderFields(look));
    const seconds = bakeSeconds(look, box.config?.seconds);
    const key = renderKey(look, seconds, await digest());
    const startedAt = new Date().toISOString();
    if (!restore) {
      const bake: Bake = { source, status: 'running', ok: false, requestedAt: look.bake?.requestedAt, startedAt };
      store.looks.update(id, { bake });
    }
    const extra = extrasOf(look);
    let out: { bake: Bake, frames?: Uint8Array };
    try {
      const { bytes, boxStats } = await lane.run(() => box.render({ layers: look.layers ?? [], seconds, ...extra }));
      out = await verifyBake(look, bytes, boxStats);
    } catch (err) {
      if (!(err instanceof BakeError)) log.error?.(`[bake] look ${id}:`, err);
      const reason = err instanceof BakeError ? err.reason : 'The render box failed.';
      const { boxStats } = err as BakeError;
      out = { bake: failedBake(reason, boxStats ? { boxStats } : {}) };
    }
    Object.assign(out.bake, { layersHash: hash, renderKey: key, seconds });
    await attach(id, out);
    log.info?.(`[bake] look ${id}: ${out.bake.ok ? 'ok' : out.bake.reason}`);
  }

  function pump() {
    if (running) return;
    if (!pending.length) {
      const w = waiters;
      waiters = [];
      return w.forEach((r) => r());
    }
    running = pending.shift()!;
    Promise.resolve(box.ready?.()).then(() => bakeOne(running!)) // a throttled box's cooldown, outside the lane
      .catch((err) => log.error?.(`[bake] look ${running} crashed:`, err))
      .finally(() => { restoring.delete(running!); running = null; pump(); });
  }

  /** Why the box will not bake now: the bake setting, or no box. */
  const refusal = async () => (box.refusal ? box.refusal()
    : box.probe().then((p) => (p.ok ? null : new BakeError(p.reason, { status: 503 }))));
  const queued = (id: string) => running === id || pending.includes(id);
  const full = () => pending.length + asking.size >= maxQueue;

  return {
    async request(id: string) {
      const look = store.looks.get(id);
      if (!look) throw new BakeError('Look not found.', { status: 404 });
      if (asking.has(id)) return { source, status: 'queued', ok: false };
      if (queued(id) && !restoring.has(id)) return look.bake;
      if (full()) throw new BakeError('The render box is busy. Try again in a minute.', { status: 429 });
      asking.add(id);
      try {
        // Reuse pixels, checked with today's settings.
        const key = renderKey(look, bakeSeconds(look, box.config?.seconds), await digest());
        const hit = await stored({ key });
        if (hit) {
          const bake = await reuse(look, hit).catch((err) => {
            log.warn?.(`[bake] look ${id}: could not reuse ${hit.look.id}'s frames: ${err.message}`);
          });
          if (bake) return bake;
        }
        const no = await refusal();
        if (no) throw no;
        await removeFrames(framesDir, id);
        const bake: Bake = { source, status: 'queued', ok: false, requestedAt: new Date().toISOString() };
        store.looks.update(id, { bake });
        restoring.delete(id);
        if (!queued(id)) pending.push(id);
        pump();
        return bake;
      } finally {
        asking.delete(id);
      }
    },
    /** Bake a done bake whose frames are gone (evicted) again; true when that is under way. */
    async restore(lookOrId: string | StoredLook) {
      const look = store.looks.get(typeof lookOrId === 'string' ? lookOrId : lookOrId?.id);
      const b = look?.bake;
      if (!look || b?.status !== 'done' || !b.frames?.sha256) return false;
      if (queued(look.id) || asking.has(look.id)) return true;
      const hit = await stored({ sha: b.frames.sha256 }); // another look may hold the same frames
      if (hit && await reuse(look, hit).then(Boolean, () => false)) return true;
      if (full() || await refusal()) return false;
      restoring.add(look.id);
      pending.push(look.id);
      pump();
      return true;
    },
    idle: () => (!running && !pending.length ? Promise.resolve() : new Promise<void>((r) => waiters.push(r))),
    seconds: secondsOf,
    stop() { pending.length = 0; box.stop?.(); },
    get size() { return pending.length + (running ? 1 : 0); },
  };
}
