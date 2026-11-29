// What the library's filters promise on City of Gods: mask by self on luminance, edge-fade's position and both
// edges, trails keeping a soft edge at any frame rate, and recolour's steps snapping to a Colours pick.
import assert from 'node:assert/strict';

import { describe, test } from 'vitest';

import { at, layerOf, litShare } from './fixtures/layers.js';

describe('mask', () => {
  test('by self keys on luminance, so a cutoff cuts saturated colours too', () => {
    const mask = ['mask', { by: 'self', cutoff: 0.6, softness: 0.05 }];
    const lit = litShare(at(layerOf(['bars', { profile: 'smooth' }], mask), 1), 0.5);
    assert.ok(lit < 0.8, `${lit}`);
  });
});

describe('edge-fade', () => {
  const wash = ['colour-wash', { speed: 0 }];
  test('position 0 shows everything and 1 hides it, one side or both', () => {
    for (const both of [false, true]) {
      const [shown, hidden] = [0, 1].map((position) =>
        litShare(at(layerOf(wash, ['edge-fade', { position, both }]), 1), 0.99));
      assert.ok(shown === 1 && hidden === 0, `both ${both}: ${shown}, ${hidden}`);
    }
  });
  test('both moves the far edge in with the near one', () => {
    const fade = (position) => litShare(at(layerOf(wash, ['edge-fade', { position, both: true, width: 0.1 }]), 1),
      0.5);
    assert.ok(fade(0.5) < fade(0.2) - 0.2, `${fade(0.2)} → ${fade(0.5)}`);
  });
});

describe('trails', () => {
  const glow = ['glow', {}, 'function pixel(p) { const d = hypot(p.Y - p.cy, p.Z - p.cz) / (0.3 * p.sr); '
    + 'return d < 1 ? [1, 1, 1, 1 - d] : null; }'];
  test('a still soft spot keeps its soft edge, at 40 fps as at 20', () => {
    const shares = [40, 20].map((fps) => {
      const L = layerOf(glow, ['trails', { decay: 0.9 }]);
      for (let f = 0; f <= 2 * fps; f++) at(L, f / fps);
      return litShare(L, 0.3);
    });
    const alone = litShare(at(layerOf(glow), 2), 0.3);
    assert.ok(shares.every((s) => Math.abs(s - alone) < 0.01), `${alone}: ${shares}`);
  });
});

describe('recolour steps', () => {
  test('snaps to the bands of a Colours pick, not to RGB primaries', () => {
    const hues = new Set(), smooth = ['bars', { profile: 'smooth' }];
    const L = at(layerOf(smooth, ['recolour', { steps: 3, colours: 'body' }]), 1.3);
    L.idx.forEach((_, j) => {
      const c = [0, 1, 2].map((i) => L.buf[4 * j + i]), m = Math.max(...c);
      if (m > 0.01) hues.add(c.map((v) => (v / m).toFixed(3)).join());
    });
    assert.ok(hues.size <= 3, `${hues.size} colours: ${[...hues]}`);
  });
});
