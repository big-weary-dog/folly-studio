// A bake's frames on disk (SPEC "Baked frames"): <STUDIO_DATA>/frames/<lookId>.fseq, and the room they may take.
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { DEFAULT_MAX_BYTES } from './frames.ts';
import { FPS } from '../render-box/renderer.ts';

const LOOK_ID = /^[A-Za-z0-9_-]{1,64}$/;
// Sparse frames hold the LED map's 14,610 channels: about 0.6 MB a second at 40 fps.
const BYTES_PER_SECOND = FPS * 15_000;

/** Room for `seconds` of sparse frames: 64 MB, or more for a long bake. */
export function framesBytesFor(seconds: number) {
  return Math.max(DEFAULT_MAX_BYTES, Math.ceil(seconds * BYTES_PER_SECOND) + 1024 * 1024);
}
/** Room for the longest bake there can be: the cap on reading a bake's frames back. */
export const MAX_FRAMES_BYTES = framesBytesFor(600);

export function framesPath(dir: string, lookId: string) {
  if (!LOOK_ID.test(String(lookId))) throw new Error(`bad look id ${String(lookId).slice(0, 80)}`);
  return path.join(dir, `${lookId}.fseq`);
}

export async function removeFrames(dir: string | undefined, lookId: string) {
  if (dir && LOOK_ID.test(String(lookId))) await fs.rm(framesPath(dir, lookId), { force: true }).catch(() => {});
}
