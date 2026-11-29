// The bake's .fseq as the LEDs get it (spec/frames "Baked frames", spec/rig "Light and output"). A bake keeps the
// encoded values (toChannels) and the Falcon's own gamma is None, so the download sends each byte through the output
// transform with the light settings now. Each channel maps on its own, so a table of what ledChannels sends for
// each of the 256 values, per channel of the frame, is the whole transform: the header and size stay as stored.
import { type Light, ledChannels, prepareLight, prepareScene, type Scene } from '../core/pattern-core.ts';
import type { Rig } from '../shared/schemas/rig.ts';
import { MAX_FRAMES_BYTES } from './bake.ts';
import { parseFseq } from './frames.ts';

const PIECE = 1 << 20;   // about this many bytes a piece: the event loop gets a turn between them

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

/** A baked (uncompressed) .fseq through `light`, checked now (FseqError), then made a piece at a time: its header,
 * then its frames. */
export function litFseq(bytes: Uint8Array, rig: Rig, light: Light) {
  const scene = prepareScene(rig);
  const { data, dataOffset, ranges, channelCount: C } = parseFseq(bytes, { maxBytes: MAX_FRAMES_BYTES,
    maxChannels: scene.frameChannels });
  const table = lightTable(scene, light, ranges), step = Math.max(1, Math.floor(PIECE / C)) * C;
  return (function* pieces() {
    yield bytes.subarray(0, dataOffset);
    for (let from = 0; from < data.length; from += step) {
      const src = data.subarray(from, from + step), out = new Uint8Array(src.length);
      for (let i = 0, p = 0; i < src.length; i++, p = p + 1 === C ? 0 : p + 1) out[i] = table[src[i] * C + p];
      yield out;
    }
  })();
}
