// Layers run (SPEC "Modules"): each a module chain over its pixels in one pass (each module works on what is above
// it: sources draw and combine, filters rework the colour, warps bend the pixel, slots.ts), or in stages round its
// spatial modules (SPEC "Spatial modules"); blended into a frame (output.ts), graded by the look's globals.
import { describeError } from './compile.ts';
import type { Link } from './chain.ts';
import type { G, PreparedLook } from './globals.ts';
import { lookFrame, prepareLook } from './globals.ts';
import { SPATIAL } from './kinds.ts';
import type { PreparedLayer, Stages } from './layer.ts';
import { applyMods } from './modulate.ts';
import { composite, finish } from './output.ts';
import { bend, pass, PASS } from './pass.ts';
import { type Pixel, setPixel } from './pixel.ts';
import { PLACE } from './place.ts';
import type { Scene } from './scene.ts';
import { sortStrands } from './sort.ts';
import { blur } from './spatial.ts';
import { RUN } from './stdlib.ts';
import { clipAt, clipFade, layerEnvelope, type Transition, wipeColours } from './timeline.ts';

function fail(L: PreparedLayer, M: Link | null, msg: string) {
  L.failed = M ? M.id : null;
  return M ? `${M.title}: ${msg}` : msg;
}

const load = (to: number[], from: Float64Array, o: number) => {
  to[0] = from[o]; to[1] = from[o + 1]; to[2] = from[o + 2]; to[3] = from[o + 3];
};
const save = (to: Float64Array, o: number, from: number[]) => {
  to[o] = from[0]; to[o + 1] = from[1]; to[o + 2] = from[2]; to[o + 3] = from[3];
};

/** What runStages runs: a layer's chain, or an attached run's. */
type Run = { chain: Link[], warps: Link[], qs: Pixel[], c: number[], stages: Stages | null };

/** Layer L's frames, its attached runs that a spatial module reads (each into its pre), then its chain into L.buf
 * at pattern time T → null, or an error (its module in L.failed). */
function runChain(S: Scene, L: PreparedLayer, T: number, G: G) {
  let M: Link | null = null;
  PASS.at = null;
  try {
    RUN.dt = 0;
    for (const A of L.all) { M = A; A.ring?.advance(T, L.idx.length); if (A.frame) A.frame(T, A.P, G); }
    for (const R of L.runs) { const e = runStages(S, L, R, R.pre!, T, G, false); if (e) return fail(L, PASS.at, e); }
    const e = runStages(S, L, L, L.buf, T, G, true);
    return e ? fail(L, PASS.at, e) : null;
  } catch (e) {
    return fail(L, PASS.at ?? M, describeError(e));
  }
}

/**
 * R's chain at layer L's pixels into out (rgba; clamped for the layer) → null, or an error (its link in PASS.at).
 * Stage by stage (SPEC "Spatial modules"), one stage without spatial modules: each stage's modules for every pixel
 * into the stage buffer (c unclamped, starting from the buffer after the first stage), then its spatial op over the
 * buffer; the last stage into out. A later stage reloads kept sources; its warps are its own.
 */
function runStages(S: Scene, L: PreparedLayer, R: Run, out: Float64Array, T: number, G: G, clamped: boolean) {
  const st = R.stages, idx = L.idx, m = idx.length, sb = st?.buf, q = R.qs[0], chain = R.chain;
  const n = chain.length, c = R.c;
  const qs = R.qs, warps = R.warps, nw = warps.length;
  let from = 0;
  for (;;) {
    let to = from;
    while (to < n && chain[to].kind !== SPATIAL) to++;
    for (let j = 0; j < m; j++) {
      const k = idx[j], o = 4 * j;
      if (from) load(c, sb!, o); else c[0] = c[1] = c[2] = c[3] = 0;
      if (from < to) {
        setPixel(S, L, q, j, k);
        for (let w = 0; w < nw; w++) { const W = warps[w]; if (W.ix >= from && W.ix < to) bend(qs, W, T, G); }
        for (let i = 0; i < from; i++) { const K = chain[i]; if (K.keep) load(K.out, K.keep, o); }
        const e = pass(chain, from, to, qs, c, T, G, j, k);
        if (e) return e;
      }
      if (to < n) { save(sb!, o, c); continue; }
      if (!clamped) { save(out, o, c); continue; }
      const r = c[0], g = c[1], b = c[2];
      out[o] = r < 0 ? 0 : r > 1 ? 1 : r;
      out[o + 1] = g < 0 ? 0 : g > 1 ? 1 : g;
      out[o + 2] = b < 0 ? 0 : b > 1 ? 1 : b;
      out[o + 3] = c[3];
    }
    if (to >= n) return null;
    const M = chain[to];
    PASS.at = M;
    if (M.op === 'sort') sortStrands(S, idx, sb!, M.P.by, M.P.direction, M.P.cutoff, M.P.amount);
    else blur(S, idx, st!, sb!, M.P.radius, M.P.mode, M.P.amount);
    from = to + 1;
  }
}

let plainLook: PreparedLook | null = null;
// Captured before any pattern code runs, so a pattern cannot fake its own timing.
const clock = globalThis.performance ? performance.now.bind(performance) : Date.now;

/**
 * Every prepared layer at show time t, bottom to top, into rgb (count × 3, 0..1), graded by `look` (prepareLook).
 * A failing layer adds nothing and is reported in `errors`; outside its clips it does not run. L.ms: its time.
 */
export function renderFrame(scene: Scene, layers: readonly (PreparedLayer | null)[] | null | undefined, t: number,
  out?: Float32Array | null, look?: PreparedLook | null,
  result?: { rgb: Float32Array, errors: { id: string | null, module?: string | null, error: string }[] }) {
  RUN.frame++;
  const N = scene.count;
  const rgb = out && out.length >= N * 3 ? out : new Float32Array(N * 3);
  rgb.fill(0, 0, N * 3);
  const frame = result ?? { rgb, errors: [] }, errors = frame.errors;
  frame.rgb = rgb; errors.length = 0;
  const LK = look || (plainLook ||= prepareLook(null));
  lookFrame(LK, t);
  RUN.scene = PLACE.scene = scene;
  const G = LK.G;
  for (let n = 0; n < (layers?.length ?? 0); n++) {
    const L = layers![n];
    if (!L || !L.chain) continue;
    L.ms = 0;
    const env = L.clips ? layerEnvelope(L.clips, t) : 1, clip = env < 1 ? clipAt(L.clips, t) : null;
    const wipe = clip?.transition, level = L.enabled ? L.level * (wipe ? 1 : env) : 0;
    if (!(level > 0 && env > 0)) continue;
    const t0 = clock();
    RUN.extent = L.extent; PLACE.layer = L;
    for (let i = 0; i < L.all.length; i++) {
      const M = L.all[i];
      if (M.mods.length) applyMods(M.mods, M.P, t, env, LK);
      if (M.picks) M.picks.frame();
    }
    const err = runChain(scene, L, t, G);
    if (err) errors.push({ id: L.id, module: L.failed, error: err });
    else {
      if (wipe) wipeColours(L.buf, L, scene, wipe as Transition, env, clipFade(clip!, t) < 0);
      composite(rgb, L, level);
    }
    L.ms = clock() - t0;
  }
  finish(rgb, N * 3);
  return frame;
}
