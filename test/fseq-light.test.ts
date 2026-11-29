// The bake's .fseq download as the LEDs get it (src/fseq-light.ts, spec/frames "Baked frames"): every byte of every
// frame is what ledChannels sends for the baked frame's values (byte / 255), with the light settings given, on the
// Folly and on a GRB rig of two universes; the header and size are the stored file's.
import assert from 'node:assert/strict';

import { test } from 'vitest';

import { ledRanges, writeFseq } from '../core/fseq.ts';
import * as core from '../core/pattern-core.ts';
import type { Rig } from '../shared/schemas/rig.ts';
import { parseFseq } from '../src/frames.ts';
import { litFseq } from '../src/fseq-light.ts';
import { folly, mini } from './fixtures/rigs.js';

const FRAMES = 5;

/** A sparse baked file over the rig's LEDs: every value somewhere, frame by frame. */
function baked(rig: Rig) {
  const ranges = ledRanges(rig), C = ranges.reduce((n, r) => n + r[1], 0), data = new Uint8Array(FRAMES * C);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 7)) & 255;
  return writeFseq({ frames: FRAMES, data, ranges, uniqueId: 7 });
}

for (const [name, rig] of [['the Folly', folly], ['the mini rig', mini]] as [string, Rig][]) {
  test(`on ${name}, each frame downloads as ledChannels of its baked values`, () => {
    const tag = rig.groups![0].id;
    const light = core.lightOf({ gamma: 2.4, balance: [1, 0.8, 0.9], floor: 3, trims: [{ tag, level: 0.6 }] });
    const bytes = baked(rig), lit = Buffer.concat([...litFseq(bytes, rig, light)]);
    assert.equal(lit.length, bytes.length);
    const before = parseFseq(bytes), after = parseFseq(lit);
    assert.deepEqual(lit.subarray(0, before.dataOffset), Buffer.from(bytes.subarray(0, before.dataOffset)));
    const scene = core.prepareScene(rig), prepared = core.prepareLight(scene, light);
    const rgb = new Float32Array(scene.count * 3), full = new Uint8Array(scene.frameChannels);
    const C = before.channelCount, at = before.ranges.flatMap(([s, n]) => Array.from({ length: n }, (_, i) => s + i));
    for (let f = 0; f < FRAMES; f++) {
      const frame = before.data.subarray(f * C, (f + 1) * C);
      full.fill(0);
      at.forEach((a, p) => { full[a] = frame[p]; });
      for (let k = 0; k < scene.count; k++) {
        for (let c = 0; c < 3; c++) rgb[3 * k + c] = full[scene.addr[k] + scene.order[c]] / 255;
      }
      const want = core.ledChannels(scene, rgb, prepared);
      const got = after.data.subarray(f * C, (f + 1) * C);
      at.forEach((a, p) => { if (got[p] !== want[a]) assert.fail(`${name}, frame ${f}, channel ${a + 1}`); });
    }
    assert.notDeepEqual(lit, Buffer.from(bytes), 'the curve changes the values');
  });
}
