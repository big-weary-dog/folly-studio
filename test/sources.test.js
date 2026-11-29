// What the library's sources promise on City of Gods: clouds' cover, chase's bounce, sparkle's glints and its
// saved params, fire's embers, and lightning's bolts.
import assert from 'node:assert/strict';

import { describe, test } from 'vitest';

import { compileModule, upgradedParams } from '../core/pattern-core.ts';
import { at, COG, layerOf, litShare } from './fixtures/layers.js';
import { libraryCode } from './fixtures/patterns.js';

/** Each lit LED's colour over its brightest channel, as a key. */
const hue = (L, j) => {
  const c = [0, 1, 2].map((i) => L.buf[4 * j + i]), m = Math.max(...c);
  return m > 0.02 ? c.map((v) => (v / m).toFixed(2)).join() : null;
};

describe('clouds', () => {
  test('Cover runs from a few wisps to overcast, without a flat sheet before the end', () => {
    const [none, most, all] = [0, 0.7, 1].map((cover) => litShare(at(layerOf(['clouds', { cover }]), 3), 0.05));
    assert.ok(none > 0.05 && none < 0.2 && most < 0.9 && all > 0.9, `cover 0: ${none}, 0.7: ${most}, 1: ${all}`);
  });
});

describe('chase', () => {
  // Spire strands (44 LEDs) at 20 LEDs a second: a bounce goes out over 2.2 s and comes back over the next 2.2.
  test('a bouncing comet flies head first both ways', () => {
    for (const [t, back] of [[1, false], [3, true]]) {
      const L = at(layerOf(['single-strand', { mode: 'bounce', profile: 'comet', size: 10, tail: 3 }]), t);
      const a = new Map(), heads = [], wrong = [];
      L.idx.forEach((k, j) => a.set(`${COG.fixture[k]}:${COG.i[k]}`, L.buf[4 * j + 3]));
      L.idx.forEach((k, j) => {
        const f = COG.fixture[k], i = COG.i[k], v = L.buf[4 * j + 3];
        if (COG.n[k] !== 44 || i < 1 || i > 42) return;
        const lo = a.get(`${f}:${i - 1}`), hi = a.get(`${f}:${i + 1}`);
        if (v < 0.3 || v < lo || v < hi) return;                       // a head: brighter than both neighbours
        heads.push(i);
        if (back ? hi <= lo : lo <= hi) wrong.push(`${f}:${i}`);       // its tail is the brighter side, behind it
      });
      assert.ok(heads.length > 10 && !wrong.length, `t ${t}: ${wrong.length} of ${heads.length} heads tail-first`);
    }
  });
});

describe('sparkle', () => {
  test('a pulse glint takes a new colour each time', () => {
    const L = layerOf(['sparkle', { often: 120 }]), seen = new Map();
    for (let f = 0; f < 200; f++) {
      at(L, f / 20).idx.forEach((k, j) => {
        const h = L.buf[4 * j + 3] > 0.5 && hue(L, j);
        if (h) (seen.get(k) ?? seen.set(k, new Set()).get(k)).add(h);
      });
    }
    const many = [...seen.values()].filter((s) => s.size > 1).length;
    assert.ok(many > seen.size / 2, `${many} of ${seen.size} LEDs changed colour`);
  });

  test('saved mode, length, sharp and rate read as Flash and How often', () => {
    const same = (old, now) => [0.4, 3.3].forEach((t) => assert.deepEqual(Array.from(at(layerOf(['sparkle', old]),
      t).buf), Array.from(at(layerOf(['sparkle', now]), t).buf), JSON.stringify(old)));
    same({ mode: 'smooth', rate: 4, sharp: 3 }, { often: 240, flash: 0.6 + 0.4 * 5 / 7 });
    same({ rate: 2, length: 0.02 }, { often: 120, flash: 0 });
    same({ length: 1 }, { flash: 0.5 });
    same({ rate: { mod: 'beats', per: 2 } }, { often: { mod: 'beats', per: 2 } });
  });

  test('Settings is told what upgrade() added, so its sliders start where the look plays', () => {
    const c = compileModule(libraryCode('sparkle'), 'source');
    assert.deepEqual(upgradedParams(c, { mode: 'smooth', rate: 4, sharp: 3 }),
      { often: [undefined, 240], flash: [undefined, 0.6 + 0.4 * 5 / 7] });
    const bars = compileModule(libraryCode('bars'), 'source');
    assert.deepEqual(upgradedParams(bars, { direction: 'orbit', speed: 1 }),
      { direction: ['orbit', 'orbit-counterclockwise'] }, 'a changed value, with what it was');
    assert.equal(upgradedParams(c, { often: 30, flash: 0.1 }), undefined, 'saved as now: nothing added');
    assert.equal(upgradedParams(compileModule('function pixel() { return 1; }', 'source'), { k: 1 }), undefined);
  });
});

describe('fire', () => {
  test('Embers adds sparks above the flames', () => {
    const share = (embers) => [1, 2, 3].reduce((s, t) => s + litShare(at(layerOf(['fire', { embers }]), t), 0.1), 0);
    const none = share(0), full = share(1);
    assert.ok(full - none > 0.06, `embers 0: ${none / 3}, 1: ${full / 3}`);
  });
});

describe('lightning', () => {
  // Frames lit over 8 s at 40 fps: how much of the rig each lights, and how long each strike lasts.
  function strikes(speed) {
    const L = layerOf(['lightning', { speed }]), shares = [];
    for (let f = 0; f < 320; f++) shares.push(litShare(at(L, f / 40), 0.2));
    let longest = 0, run = 0;
    for (const s of shares) { run = s > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
    return { most: Math.max(...shares), seconds: longest / 40 };
  }

  test('a bolt, not a flood: no strike lights more than a quarter of the rig', () => {
    const { most } = strikes(0.4);
    assert.ok(most > 0 && most < 0.25, `most lit ${most}`);
  });

  test('a strike fades in its own time, whatever the speed', () => {
    const slow = strikes(0.1).seconds, fast = strikes(0.8).seconds;
    assert.ok(slow > 0.3 && slow < 1.6 && Math.abs(slow - fast) < 0.5, `slow ${slow} s, fast ${fast} s`);
  });
});
