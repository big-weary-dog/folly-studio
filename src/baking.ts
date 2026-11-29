// The bake setting (SPEC "Baked frames", "The bake setting"): <STUDIO_DATA>/baking.json, { mode: on | throttled |
// off }, read as each render starts so it takes effect without a restart (missing or broken: on); other keys an older
// file has are ignored.
// governBox() puts it in front of the render box: off refuses, throttled renders at nice 19 and spaces renders a
// cooldown apart.
import type { FastifyRequest } from 'fastify';

import { type BakeMode, Baking, type BakingState } from '../shared/schemas/api.ts';
import { BakeError } from './box-output.ts';
import { forAdmins, forAnyone, parse } from './http.ts';
import type { RenderBox } from './render-box.ts';
import { settingsFile } from './settings-file.ts';

export const THROTTLE = { nice: 19, cooldownMs: 30_000 };
const BAKING_OFF = 'An admin turned baking off.';

type Log = { warn?: (...a: unknown[]) => void };
type Setting = { mode: BakeMode };

export function createBakingStore({ file, log = console }: { file: string, log?: Log }) {
  const stored = settingsFile({ file, broken: 'baking is on', log, parse: (json): Setting => {
    const data = Baking.loose().safeParse(json).data;
    return { mode: data?.mode ?? 'on' };
  } });
  return {
    current: (): Setting => stored.current(),
    mode: (): BakeMode => stored.current().mode,
    /** Writes the setting (checked by the route); resolves to it. */
    save: ({ mode }: Setting): Promise<Setting> => stored.save({ mode }),
  };
}
type BakingStore = ReturnType<typeof createBakingStore>;

type Box = Pick<RenderBox, 'probe' | 'render'> & { stop?(): void, config?: Partial<RenderBox['config']> };

/**
 * The render box under the bake setting: render() refuses while off (503) and runs throttled at nice 19; ready()
 * resolves once a throttled render may start (a cooldown after the last one ended), for callers to await outside the
 * lane (render() waits too, should two pass it at once); refusal() → a BakeError or null.
 */
export function governBox(box: Box, mode: () => BakeMode, { cooldownMs = THROTTLE.cooldownMs, now = Date.now } = {}) {
  let ended = -Infinity;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms).unref?.());
  async function ready() {
    for (let left; mode() === 'throttled' && (left = ended + cooldownMs - now()) > 0;) await wait(Math.min(left, 1000));
  }
  return {
    ...box,
    ready,
    async refusal() {
      if (mode() === 'off') return new BakeError(BAKING_OFF, { status: 503 });
      const p = await box.probe();
      return p.ok ? null : new BakeError(p.reason, { status: 503 });
    },
    async render(job: Parameters<Box['render']>[0]) {
      await ready();
      const m = mode();
      if (m === 'off') throw new BakeError(BAKING_OFF, { status: 503 });
      try {
        return await box.render(m === 'throttled' ? { ...job, nice: THROTTLE.nice } : job);
      } finally {
        ended = now();
      }
    },
  };
}

/** GET /api/baking for anyone (the bake buttons read it); PUT /api/admin/baking for admins. */
export function bakingRoutes({ baking, box }: { baking: BakingStore, box: Pick<RenderBox, 'probe'> }) {
  const state = async (): Promise<BakingState> => {
    const p = await box.probe();
    return { ...baking.current(), box: p.ok ? { ok: true } : { ok: false, reason: p.reason } };
  };
  return {
    'GET /baking': forAnyone(state),
    'PUT /admin/baking': forAdmins(async (req: FastifyRequest) => {
      await baking.save(parse(Baking, req.body));
      return state();
    }),
  };
}
