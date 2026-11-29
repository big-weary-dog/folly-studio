// Conditional controls pass through compilation without changing playback or discarding hidden saved values.
import assert from 'node:assert/strict';

import { test } from 'vitest';

import { normalizeParams, resolveParams } from '../core/params.ts';
import { lookFrame, prepareLook } from '../core/globals.ts';
import { applyMods, paramMods } from '../core/modulate.ts';
import { compileLayer, prepareLayer, prepareScene, renderFrame } from '../core/pattern-core.ts';
import { normaliseParam, visibleParams } from '../public/js/ui/params/param-model.ts';
import { folly } from './fixtures/rigs.js';
import { libraryCode as lib, libraryIndex } from './fixtures/patterns.js';
import { oneSource } from './fixtures/layers.js';

const controls = (schema, saved = {}) => visibleParams(Object.entries(schema)
  .map(([key, p]) => [key, normaliseParam(key, p)]), saved).map(([key]) => key);

test('soft ranges survive compilation and controls while automated bindings reach hard bounds', () => {
  const code = 'const params = { x: { value: 0, min: -8, max: 8, soft: [-2, 2] } };';
  const schema = compileLayer(oneSource({ id: 'l', code: `${code} function pixel() { return [0, 0, 0]; }` }))[0].params;
  assert.deepEqual(normaliseParam('x', schema.x).soft, [-2, 2]);
  const overrides = { x: { mod: 'global', name: 'drive' } };
  const P = resolveParams(schema, overrides), mods = paramMods(schema, overrides);
  const look = prepareLook({ globals: { macros: { drive: { value: 0, min: 0, max: 1 } } },
    automation: { drive: [[0, 0], [1, 1]] } });
  for (const [t, expected] of [[0, -8], [0.5, 0], [1, 8]]) {
    lookFrame(look, t);
    applyMods(mods, P, t, 1, look);
    assert.equal(P.x, expected);
  }
});

test('malformed soft ranges leave the full drag range available', () => {
  for (const soft of [[2, -2], [-9, 2], [-2, 9], [0, 0], [0], ['0', 1], [0, Infinity]]) {
    assert.equal(normalizeParams({ x: { value: 0, min: -8, max: 8, soft } }).x.soft, undefined);
  }
});

test('saved numbers are held to min..max, so no setting runs a pattern past its range', () => {
  const waves = compileLayer(oneSource({ id: 'l', code: lib('waves') }))[0].params;
  const held = [[60000, waves.speed.max], [-5, waves.speed.min], ['12', 12], ['fast', 20], [Infinity, 20], [NaN, 20]];
  for (const [speed, want] of held) assert.equal(resolveParams(waves, { speed }).speed, want);
  for (const x of [{ value: 9, min: 0, max: 8 }, { value: 0, min: 1, max: 8 }, { value: 0, min: 1, max: -1 }]) {
    assert.throws(() => normalizeParams({ x }), /within min\.\.max/);
  }
});

test('conditional rows follow default and saved choices while hidden values keep resolving', () => {
  const schema = normalizeParams({
    mode: { value: 'plain', type: 'choice', options: ['plain', 'region'] },
    pick: { value: 'all', type: 'choice', options: ['all', 'one'] },
    index: { value: 0, min: 0, max: 15, showWhen: { mode: ['region'], pick: ['one'] } },
  });
  const saved = { mode: 'plain', pick: 'one', index: 7 };
  assert.deepEqual(controls(schema), ['mode', 'pick']);
  assert.deepEqual(controls(schema, saved), ['mode', 'pick']);
  assert.equal(resolveParams(schema, saved).index, 7);
  assert.deepEqual(controls(schema, { ...saved, mode: 'region' }), ['mode', 'pick', 'index']);
  assert.deepEqual(controls(schema, { ...saved, mode: 'unknown' }), ['mode', 'pick']);
  assert.deepEqual(saved, { mode: 'plain', pick: 'one', index: 7 });
});

test('malformed conditions are ignored instead of hiding a control', () => {
  const schema = normalizeParams({ x: { value: 1, showWhen: { missing: { value: 'yes' } } } });
  assert.deepEqual(controls(schema), ['x']);
});

test('every library control shows on a choice its module has, at options it offers', () => {
  for (const { name, kind } of libraryIndex().filter((e) => e.kind !== 'preset')) {
    const schema = compileLayer({ id: 'l', modules: [{ id: 'm', kind, code: lib(name) }] })[0].params ?? {};
    for (const [key, p] of Object.entries(schema)) {
      for (const [on, values] of Object.entries(p.showWhen ?? {})) {
        const options = schema[on]?.options ?? [];
        assert.ok(values.every((v) => options.includes(v)), `${name}.${key} shows when ${on} is ${values}`);
      }
    }
  }
});

test('saved smooth Recolour and negative half-turn preserve their rendered looks', () => {
  const scene = prepareScene(folly);
  // Restore the old declarations and omit migration to compare the old saved value's actual rendering.
  const cases = [
    ['recolour', 'filter', { steps: 0 }, (code) => code.replace('value: 1, min: 1, max: 12',
      'value: 0, min: 0, max: 12')],
    ['ring-turn', 'warp', { step: -8, speed: 0.2 }, (code) => code.replace('min: -7', 'min: -8')],
  ];
  for (const [name, kind, params, legacy] of cases) {
    const current = lib(name), old = legacy(current).replace('function upgrade(', 'function unusedUpgrade(');
    const prepare = (code) => {
      const layer = { id: 'l', modules: [
        { id: 'bed', kind: 'source', code: lib('bars'), params: { direction: 'right', bars: 3 } },
        { id: 'm', kind, code, params },
      ] };
      return prepareLayer(scene, layer, compileLayer(layer));
    };
    const before = prepare(old), after = prepare(current);
    for (const t of [0, 0.4, 1.7, 3]) {
      assert.deepEqual(renderFrame(scene, [before], t).errors, []);
      assert.deepEqual(renderFrame(scene, [after], t).errors, []);
      assert.ok(before.buf.some((v) => v > 0), `${name}: comparison contains light`);
      for (let i = 0; i < before.buf.length; i++) {
        assert.ok(Math.abs(before.buf[i] - after.buf[i]) < 1e-6, `${name}: pixel component ${i} at ${t}`);
      }
    }
  }
});

test('saved fast Strobe speeds and beat clocks still produce six flashes a second', () => {
  const scene = prepareScene(folly);
  for (const speed of [6, { mod: 'beats', per: 3 }]) {
    const layer = { id: 'l', modules: [{ id: 's', kind: 'source', code: lib('strobe'),
      params: { speed, colours: '#ffffff' } }] };
    const prepared = prepareLayer(scene, layer, compileLayer(layer));
    let flashes = 0, wasLit = false;
    for (let frame = 0; frame < 120; frame++) {
      assert.deepEqual(renderFrame(scene, [prepared], frame / 120).errors, []);
      const lit = prepared.buf[3] > 0.05;
      if (lit && !wasLit) flashes++;
      wasLit = lit;
    }
    assert.equal(flashes, 6);
  }
});

test('zero Lightning glow removes the halo while keeping the bolt core', () => {
  const scene = prepareScene(folly);
  const draw = (glow) => {
    const layer = { id: 'l', modules: [{ id: 'b', kind: 'source', code: lib('lightning'),
      params: { glow, width: 0.005, colours: '#ffffff' } }] };
    const prepared = prepareLayer(scene, layer, compileLayer(layer));
    assert.deepEqual(renderFrame(scene, [prepared], 1.13).errors, []);
    return Array.from(prepared.buf);
  };
  const bare = draw(0), halo = draw(0.01);
  assert.ok(bare.some((v) => v > 0), 'a bolt is present');
  assert.ok(halo.some((v, i) => v > 0 && bare[i] === 0), 'halo lights pixels outside the bare core');
});
