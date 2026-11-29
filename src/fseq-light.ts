// The bake's .fseq as the LEDs get it (spec/frames "Baked frames", spec/rig "Light and output"). A bake keeps the
// encoded values (toChannels) and the Falcon's own gamma is None, so the download sends each byte through the output
// transform with the light settings now. Each channel maps on its own, so a table of what ledChannels sends for
// each of the 256 values, per channel of the frame, is the whole transform: the header and size stay as stored,
// and the file streams through it a bounded piece at a time.
import { promises as fs } from 'node:fs';
import { Readable } from 'node:stream';

import { type Light, ledChannels, prepareLight, prepareScene, type Scene } from '../core/pattern-core.ts';
import type { Rig } from '../shared/schemas/rig.ts';
import { MAX_FRAMES_BYTES } from './frame-files.ts';
import { parseFseqHeader } from './frames.ts';

const HEAD = 65536;      // an FSEQ v2 header ends by its u16 data offset
const PIECE = 1 << 20;   // the bytes read a piece

/** What ledChannels sends for byte v (as the encoded value v / 255) at channel p of a frame over `ranges`:
 * table[v × channels + p]. */
export function lightTable(scene: Scene, light: Light, ranges: readonly (readonly [number, number])[]) {
  const at = ranges.flatMap(([start, count]) => Array.from({ length: count }, (_, i) => start + i));
  const C = at.length, table = new Uint8Array(256 * C), prepared = prepareLight(scene, light);
  const rgb = new Float32Array(scene.count * 3), full = new Uint8Array(scene.frameChannels);
  for (let v = 0; v < 256; v++) {
    ledChannels(scene, rgb.fill(v / 255), prepared, full);
    for (let p = 0; p < C; p++) table[v * C + p] = full[at[p]];
  }
  return table;
}

/** A baked (uncompressed) .fseq file through `light`, its header checked first (FseqError; ENOENT when it is gone):
 * its size, and its bytes as a stream. */
export async function litFseq(file: string, rig: Rig, light: Light) {
  const fh = await fs.open(file, 'r');
  try {
    const { size } = await fh.stat(), head = Buffer.alloc(Math.min(size, HEAD));
    await fh.read(head, 0, head.length, 0);
    const scene = prepareScene(rig);
    const { dataOffset, ranges, channelCount: C } = parseFseqHeader(head, { fileBytes: size,
      maxBytes: MAX_FRAMES_BYTES, maxChannels: scene.frameChannels });
    const table = lightTable(scene, light, ranges);
    const frames = fh.createReadStream({ start: dataOffset, highWaterMark: PIECE });
    async function* pieces() {
      yield head.subarray(0, dataOffset);
      let p = 0;                          // the channel the next byte is, across pieces
      for await (const src of frames as AsyncIterable<Buffer>) {
        const out = Buffer.allocUnsafe(src.length);
        for (let i = 0; i < src.length; i++) {
          out[i] = table[src[i] * C + p];
          if (++p === C) p = 0;
        }
        yield out;
      }
    }
    const stream = Readable.from(pieces(), { objectMode: false });
    stream.on('close', () => frames.destroy());   // closes the file, even when nothing was read
    return { size, stream };
  } catch (err) {
    await fh.close();
    throw err;
  }
}
