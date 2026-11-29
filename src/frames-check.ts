// The server's verdict on baked frames (SPEC "Baked frames"): parsed and analysed on the LED map by src/frames.ts,
// under the flash check's settings. `ok` and `analysis` come from these checks alone, never from the box.
import { ledRanges } from '../core/fseq.ts';
import { flashLimits, FlashWatch, type Light, ledLight, prepareScene } from '../core/pattern-core.ts';
import type { Bake, FlashSettings } from '../shared/schemas/api.ts';
import type { Rig } from '../shared/schemas/rig.ts';
import { stamp } from './clock.ts';
import { type Config, configOf } from './config.ts';
import {
  analyzeFrames, DEFAULT_MAX_BYTES, flickerReason, flickerWarning, FseqError, parseFseq,
} from './frames.ts';
import { inflateBlock } from './fseq-codec.ts';
import { sha256 } from './hash.ts';

/**
 * The flash check's settings from the config (docs/HOSTING.md): STUDIO_FLASH_PER_SECOND, _DELTA and _AREA (each
 * FLASH's when unset or out of range), and STUDIO_FLASH_CHECK=off to stop it blocking anything (local use).
 */
export function flashSettings(c: Config = configOf()): FlashSettings {
  const limits = flashLimits({ perSecond: c.STUDIO_FLASH_PER_SECOND, delta: c.STUDIO_FLASH_DELTA,
    area: c.STUDIO_FLASH_AREA });
  return { check: c.STUDIO_FLASH_CHECK ?? true, ...limits };
}

/**
 * Baked frames, parsed and analysed on the LED map → { bake, frames? (bytes to store) }. Large-area flashing
 * fails `ok` (unless the check is off: then it is only a warning); flashing on small regions only sets `warning`.
 * `light`: the light settings the LEDs' light is measured by (the stored ones; LIGHT by default).
 */
export function checkFrames(bytes: Uint8Array, { rig, maxBytes = DEFAULT_MAX_BYTES, boxStats, flash = flashSettings(),
  light, seconds }: { rig: Rig, maxBytes?: number, seconds?: number, boxStats?: Bake['boxStats'],
  flash?: FlashSettings, light?: Light }) {
  const bake: Bake = { source: 'render-box', status: 'done', ok: false, checkedAt: stamp() };
  if (boxStats) bake.boxStats = boxStats;
  let analysis;
  try {
    const scene = prepareScene(rig);
    const parsed = parseFseq(bytes, { maxBytes, maxChannels: scene.frameChannels, decompress: inflateBlock });
    if (seconds !== undefined) {
      const fps = rig.output.fps || 40;
      if (parsed.frameCount !== Math.max(1, Math.round(seconds * fps))) {
        throw new FseqError('frame count does not match the requested duration');
      }
      if (parsed.stepMs !== Math.round(1000 / fps)) throw new FseqError('step does not match the rig fps');
      if (JSON.stringify(parsed.ranges) !== JSON.stringify(ledRanges(rig))) {
        throw new FseqError('channel coverage does not match the rig');
      }
    }
    analysis = analyzeFrames(parsed, scene, new FlashWatch(scene, flash, { record: true }), ledLight(light));
  } catch (err) {
    bake.status = 'failed';
    bake.reason = err instanceof FseqError ? `The baked frames were rejected: ${err.message.replace(/^frames: /, '')}.`
      : 'The baked frames could not be checked.';
    return { bake };
  }
  bake.analysis = analysis;
  const reported = boxStats?.reported as { layers?: { errorFrames?: number }[] } | undefined;
  if (Array.isArray(reported?.layers) && reported.layers.some((l) => Number(l?.errorFrames) > 0)) {
    return { bake: { ...bake, status: 'failed' as const, reason: 'A layer failed while rendering frames.' } };
  }
  bake.frames = { bytes: bytes.length, sha256: sha256(bytes) };
  bake.ok = analysis.flicker.ok || !flash.check;
  if (!analysis.flicker.ok) bake[bake.ok ? 'warning' : 'reason'] = flickerReason(analysis);
  const warning = [bake.warning, flickerWarning(analysis)].filter(Boolean).join(' ');
  if (warning) bake.warning = flash.check ? warning : `The flash check is off on this server. ${warning}`;
  return { bake, frames: bytes };
}

/** A bake record for a box that left no usable frames. */
export function failedBake(reason: string, extra: Partial<Bake> = {}): Bake {
  return { source: 'render-box', status: 'failed', ok: false, checkedAt: stamp(), reason, ...extra };
}
