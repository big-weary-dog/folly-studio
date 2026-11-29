// A layer made ready (SPEC "Modules"): its chain compiled and made runnable (chain.ts), its pixels and their
// geometry, the stage buffers round its spatial modules (SPEC "Spatial modules") and its clips. render.ts runs it.
import type { Module } from '../shared/schemas/look.ts';
import { type CompiledLink, isOn, type Link, prepareChain, type Sub, subsPlace } from './chain.ts';
import { compileModule, type Compiled } from './compile.ts';
import { FILTER, isBlend, SPATIAL } from './kinds.ts';
import { clamp, isNum, TAU } from './maths.ts';
import { makePixel } from './pixel.ts';
import { nearFor } from './place.ts';
import { pixelsForGroups, type Scene } from './scene.ts';
import { placeSlots } from './slots.ts';
import { blurState } from './spatial.ts';
import { normalizeClips } from './timeline.ts';

/** A layer as the core takes one (SPEC "Looks"), any field missing. */
export type LayerInput = Partial<{ id: string, title: string, modules: Partial<Module>[], groups: string[],
  tags: string[], blend: string, level: number, clips: unknown, enabled: boolean }>;

/** A layer's modules, leaving out any that is not an object; none without a chain. */
export function layerModules(layer?: LayerInput | null): Partial<Module>[] {
  return Array.isArray(layer?.modules) ? layer.modules.filter((m) => m && typeof m === 'object') : [];
}

/** A chain's modules compiled by compileOne (null where switched off), a composite's sub-layers too (none for one
 * switched off: it plays nothing). compileOne sees every module, depth first as the sandbox reports them, a
 * composite before its sub-layers (what it gives for one is unused); off: it sits in a switched-off composite or
 * sub-layer. */
export function compileChain(modules: readonly Partial<Module>[],
  compileOne: (m: Partial<Module>, off: boolean) => Compiled | null, off = false): (CompiledLink | null)[] {
  return modules.map((m) => {
    const c = compileOne(m, off), out = off || !isOn(m);
    if (m.kind !== 'composite') return out ? null : c;
    const subs = (m.layers ?? []).map((s) => {
      const list = compileChain(s.modules, compileOne, out || !isOn(s));
      return isOn(s) ? list : [];
    });
    return out ? null : { kind: 'composite', subs };
  });
}

/** Each module compiled (compileChain), none switched off. Throws on the first failure, as "<module title>: …". */
export function compileLayer(layer?: LayerInput | null): (CompiledLink | null)[] {
  return compileChain(layerModules(layer), (m, off) => {
    if (off || !isOn(m) || m.kind === 'composite') return null;
    try {
      return compileModule(m.code, m.kind ?? 'source');
    } catch (e) {
      throw new Error(`${m.title || m.id || 'Module'}: ${(e as Error)?.message || e}`, { cause: e });
    }
  });
}

/** A source a later stage's filter reads keeps its colours (an attached run's filters read the chain round it); the
 * stage buffer and the blur's state. Null for a chain that runs in one pass. */
function stagesOf(S: Scene, chain: Link[], idx: Int32Array) {
  if (!chain.some((M) => M.kind === SPATIAL)) return null;
  const m = idx.length;
  chain.forEach((M, i) => {
    for (const F of M.subs?.[0].attach ? M.subs[0].chain : [M]) {
      const at = F.kind === FILTER && F.src ? chain.indexOf(F.src) : -1, src = chain[at];
      if (at < 0 || src.keep || !chain.slice(at, i).some((x) => x.kind === SPATIAL)) continue;
      src.keep = new Float64Array(4 * m);
    }
  });
  const radii = chain.filter((M) => M.op === 'blur' && !M.mods.some((mod) => mod.key === 'radius'))
    .map((M) => Number(M.P.radius));
  return { buf: new Float64Array(4 * m), ...blurState(S, idx, radii) };
}
export type Stages = ReturnType<typeof stagesOf>;

/** Each attached run that holds a spatial module, to run over the layer before its chain, with its buffers. */
function prepareRuns(S: Scene, chain: Link[], idx: Int32Array) {
  const runs: Sub[] = [];
  for (const M of chain) {
    const sub = M.subs?.[0];
    if (!sub?.attach || !sub.chain.some((x) => x.kind === SPATIAL)) continue;
    const reads = sub.chain.find((F) => F.src && !sub.chain.includes(F.src));
    if (reads) throw new Error(`${reads.title}: on ${M.title}, which a spatial module runs over first, it reads no `
      + 'input');
    sub.pre = new Float64Array(4 * idx.length);
    sub.stages = stagesOf(S, sub.chain, idx);
    runs.push(sub);
  }
  return runs;
}

/** A layer's pixels' geometry: their bounds, lx/ly/lz (0.5 on a flat axis), a/r round the LEDs' mean, and extent(). */
function layerGeometry(scene: Scene, idx: Int32Array) {
  const m = idx.length;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, sy = 0, sz = 0;
  for (let j = 0; j < m; j++) {
    const k = idx[j];
    const X = scene.X[k], Y = scene.Y[k], Z = scene.Z[k];
    sy += Y; sz += Z;
    if (X < x0) x0 = X; if (X > x1) x1 = X;
    if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
  }
  const norm = (v: number, lo: number, hi: number) => (hi - lo > 1e-6 ? (v - lo) / (hi - lo) : 0.5);
  // a r turn round the LEDs' mean (on City of Gods the rose), not the bounds' middle 1.7 m above it.
  const cy = m ? sy / m : 0, cz = m ? sz / m : 0;
  const lx = new Float64Array(m), ly = new Float64Array(m), lz = new Float64Array(m);
  const a = new Float64Array(m), r = new Float64Array(m);
  let rmax = 0;
  for (let j = 0; j < m; j++) {
    const k = idx[j];
    lx[j] = norm(scene.X[k], x0, x1); ly[j] = norm(scene.Y[k], y0, y1); lz[j] = norm(scene.Z[k], z0, z1);
    // Seen from the playa (at -x, looking toward +x) up is +y and the viewer's right is +z, so
    // atan2(dz, dy) runs clockwise from 12 o'clock: 3 o'clock (+z) is a = 0.25.
    const dz = scene.Z[k] - cz, dy = scene.Y[k] - cy;
    const ang = Math.atan2(dz, dy) / TAU;
    a[j] = ang < 0 ? ang + 1 : ang;
    r[j] = Math.sqrt(dz * dz + dy * dy);
    if (r[j] > rmax) rmax = r[j];
  }
  if (rmax > 0) for (let j = 0; j < m; j++) r[j] /= rmax;
  const corner = (v: number[]) => Object.freeze(m ? v : [0, 0, 0]);
  return { lx, ly, lz, a, r, bounds: { min: [x0, y0, z0], max: [x1, y1, z1] },
    frame: Float64Array.of((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2,
      rmax, cy, cz),                                                     // then a r's centre: the middle of the LEDs
    extent: Object.freeze([corner([x0, y0, z0]), corner([x1, y1, z1])]) };  // extent()
}


/** A layer ready to render: its pixels, their lx/ly/lz (0.5 on a flat axis) and a/r, its chain and clips. */
export function prepareLayer(scene: Scene, layer: LayerInput | null | undefined,
  compiled: readonly (CompiledLink | null)[]) {
  if (!Array.isArray(compiled)) throw new Error('prepareLayer: layer is not compiled');
  const clips = normalizeClips(layer?.clips), all: Link[] = [];
  const chain = prepareChain(layerModules(layer), compiled, { scene, clips, all, depth: 0 });
  const bent = placeSlots(chain);
  const idx = pixelsForGroups(scene, layer?.groups, layer?.tags);
  const m = idx.length, geometry = layerGeometry(scene, idx);
  const qs = Array.from({ length: bent.slots }, () => makePixel(scene));    // qs[0]: the pixel itself
  return {
    id: layer?.id ?? null,
    idx, ...geometry,
    near: (bent.order.length || subsPlace(all)) && m ? nearFor(scene, { idx, bounds: geometry.bounds }) : null,
    chain, all, failed: null as string | null,
    blend: isBlend(layer?.blend) ? layer.blend : 'add', level: isNum(layer?.level) ? clamp(layer.level) : 1,
    clips, enabled: layer?.enabled !== false,
    p: qs[0], qs, warps: bent.order, c: [0.5, 0, 0, 0],
    buf: new Float64Array(m * 4), ms: 0, stages: stagesOf(scene, chain, idx),
    runs: prepareRuns(scene, chain, idx),
  };
}

export type PreparedLayer = ReturnType<typeof prepareLayer>;
