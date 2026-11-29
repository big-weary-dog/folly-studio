// The rose's regions on City of Gods (SPEC "Directions"): the petal and ring directions, and scroll a petal at a time.
import assert from 'node:assert/strict';

import { describe, test } from 'vitest';

import { STDLIB } from '../core/pattern-core.ts';
import { at, layerOn } from './fixtures/layers.js';

const { toward } = STDLIB;
const WHITE = ['white', {}, 'function pixel() { return 1; }'];
const ROSE = layerOn(['rose-window'], WHITE).idx;

describe('petal and ring directions', () => {
  test('step a petal (clockwise) or a ring (heart to rim) on the rose, round and out off it', () => {
    const p = { lx: 0, ly: 0, lz: 0, a: 0.3, r: 0.6, u: 0, sector: 3, ring: 2 };
    assert.equal(toward(p, 'petal'), 3.5 / 16);
    assert.equal(toward(p, 'ring'), 1.5 / 7);
    const off = { ...p, sector: -1, ring: 0 };
    assert.equal(toward(off, 'petal'), 0.3);
    assert.equal(toward(off, 'ring'), 0.6);
  });
});

test('scroll by petal turns the rose a whole petal at a time', () => {
  const angle = ['angle', {}, 'function pixel(q) { return [q.a, 0, 0]; }'];
  const colours = (t) => {
    const L = at(layerOn(['rose-window'], angle, ['scroll', { direction: 'petal', speed: 0.1 }],
      ['anchor', { tag: 'rose' }]), t);
    const by = new Map();
    L.idx.forEach((k, j) => by.set(k, L.buf[4 * j]));
    return by;
  };
  const before = colours(0), after = colours(1);    // clock 0.1: 1.6 petals, so one whole petal
  for (const k of ROSE) assert.ok(Math.abs(after.get(k) - (before.get(k) + 15 / 16) % 1) < 1e-9, `${k}`);
});
