// tools/rewrite-looks.ts on a data folder: stored looks written as the current code reads them, what plays and a
// current bake kept, the old file kept beside, the dry run writing nothing, and a second run changing nothing.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { test } from 'vitest';

import { compileLayer, prepareLayer, prepareLook, prepareScene, renderFrame } from '../core/pattern-core.ts';
import { hash } from '../core/maths.ts';
import { readPicks } from '../public/js/ui/params/petal-picks.ts';
import { layersHash, renderFields } from '../src/render-key.ts';
import { libraryRefs } from '../src/library-refs.ts';
import { createLoaders } from '../src/library-loaders.ts';
import { lockDataDir } from '../src/store-lock.ts';
import { regionToPetals, rewriteLooks } from '../tools/rewrite-looks.ts';
import { at, COG, layerOn } from './fixtures/layers.js';
import { cog } from './fixtures/rigs.js';
import { fx, useFixture } from './fixtures/server.js';

useFixture();
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const file = (name) => readFileSync(path.join(publicDir, 'patterns', `${name}.js`), 'utf8');
const refs = libraryRefs(createLoaders(publicDir, { log: { warn() {} } }).loadLibrary);
const read = (look) => refs.read(structuredClone(look));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const scene = prepareScene(cog);

/** A look as an older Studio stored it: code beside each ref, old globals, bars saved as `round`, a version. */
function stored(id, { code = file('bars') } = {}) {
  const layers = [{ id: 'l1', title: 'Bars', blend: 'add', level: 1, modules: [
    { id: 'm1', kind: 'source', title: 'Bars', ref: 'bars', code, params: { direction: 'round', bars: 3 } },
    { id: 'm2', kind: 'warp', title: 'Mirror', ref: 'mirror', code: file('mirror'), params: {} }] }];
  const look = { id, owner: 'u1', title: `Look ${id}`, chain: 2, layers, duration: 30,
    globals: { speed: 1.2, hue: 0.1, energy: 0.7, macros: {} }, automation: { speed: [[0, 1]] }, shared: true,
    reviewed: true, versions: [{ n: 1, layers: structuredClone(layers), globals: { level: 0.5 } }] };
  return { ...look, bake: { status: 'done', source: 'render-box', layersHash: layersHash(renderFields(read(look))) } };
}

/** Frames of `look` as the bake plays it: its read layers on City of Gods. */
function frames(look) {
  const r = read(look), g = prepareLook(r);
  const layers = r.layers.map((l) => prepareLayer(scene, l, compileLayer(l)));
  return [0, 1.3, 7.7].map((t) => Array.from(renderFrame(scene, layers, t, null, g).rgb));
}

function folder(name, looks) {
  const dir = path.join(fx.tmp, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'looks.json'), `[\n${looks.map((l) => JSON.stringify(l)).join(',\n')}\n]\n`);
  return dir;
}
const looksIn = (dir) => JSON.parse(readFileSync(path.join(dir, 'looks.json'), 'utf8'));

test('the dry run says what it would change and writes nothing', async () => {
  const dir = folder('dry', [stored('a')]);
  const before = readFileSync(path.join(dir, 'looks.json'), 'utf8');
  const { rewrites, backup } = await rewriteLooks({ dataDir: dir, publicDir });
  assert.equal(backup, null);
  assert.equal(readFileSync(path.join(dir, 'looks.json'), 'utf8'), before);
  assert.deepEqual(readdirSync(dir), ['looks.json']);
  assert.equal(rewrites[0].bake, 'kept');
  assert.deepEqual(rewrites[0].changes, ['globals as they play', 'params upgraded: Bars',
    'code dropped from 2 modules', 'globals as they play (version 1)', 'params upgraded: Bars (version 1)',
    'code dropped from 2 modules (version 1)']);
});

test('applied: the current shape, what plays and a current bake kept, the old file beside; again changes nothing',
  async () => {
    const was = stored('a');
    const dir = folder('apply', [was]);
    const bytes = readFileSync(path.join(dir, 'looks.json'));
    const { backup } = await rewriteLooks({ dataDir: dir, publicDir, apply: true,
      now: new Date('2026-11-26T10:00:00.5Z') });
    assert.equal(path.basename(backup), 'looks.pre-rewrite-2026-11-26T10-00-00Z.json');
    assert.deepEqual(readFileSync(backup), bytes);
    const [look] = looksIn(dir);
    const codes = was.layers[0].modules.map((m) => m.code);
    assert.equal(look.codeHash, sha256(JSON.stringify(codes)), 'the hash of the code it was saved with');
    assert.equal(look.versions[0].codeHash, look.codeHash);
    for (const l of [look, look.versions[0]]) {
      assert.ok(l.layers[0].modules.every((m) => !('code' in m)), 'refs alone');
      assert.equal(l.layers[0].modules[0].params.direction, 'clockwise', 'bars\' upgrade()');
    }
    assert.deepEqual(look.globals, { macros: { energy: { value: 0.7, min: 0, max: 1 } } });
    assert.equal(look.automation, null);
    assert.deepEqual(look.versions[0].globals, {});
    assert.deepEqual(frames(look), frames(was), 'it plays as before');
    const now = read(look);
    assert.equal(now.bake.layersHash, layersHash(renderFields(now)), 'its bake is still current');
    assert.equal(now.reviewed, true);

    const again = await rewriteLooks({ dataDir: dir, publicDir, apply: true });
    assert.deepEqual(again.rewrites.map((r) => r.changes), [[]]);
    assert.equal(again.backup, null);
    assert.deepEqual(looksIn(dir), [look]);
  });

test('a look whose code the library has changed since keeps the hash of its own, so reads still drop its bake',
  async () => {
    const was = stored('old', { code: '// an earlier bars\nfunction pixel() { return [1, 0, 0]; }' });
    const dir = folder('old', [was]);
    const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true });
    assert.equal(rewrites[0].bake, 'stale');
    const [look] = looksIn(dir);
    assert.equal(look.codeHash, sha256(JSON.stringify(was.layers[0].modules.map((m) => m.code))));
    const now = read(look);
    assert.deepEqual([now.bake, now.reviewed], [undefined, false], 'as a read of the look before gives it');
  });

test('run by plain node, the dry run reads the folder and writes nothing', async () => {
  const dir = folder('cli', [stored('cli')]);
  const tool = fileURLToPath(new URL('../tools/rewrite-looks.ts', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [tool, '--data', dir]);
  assert.match(stdout, /1 of 1 looks to rewrite \(dry run/);
  assert.deepEqual(readdirSync(dir), ['looks.json']);
});

test('--apply leaves a folder a server holds alone', async () => {
  const dir = folder('held', [stored('a')]);
  const lock = await lockDataDir(dir);
  try {
    await assert.rejects(rewriteLooks({ dataDir: dir, publicDir, apply: true }));
  } finally {
    await lock.release();
  }
  assert.ok(!looksIn(dir)[0].codeHash);
  assert.ok(!readdirSync(dir).some((f) => f.startsWith('looks.pre-rewrite')));
});

test('a chain from before the one rule converted inexactly: its bake is not kept, nor its review', async () => {
  const mod = (name, kind) => ({ id: name, kind, title: name, ref: name, code: file(name), params: {} });
  const look = { id: 'v1', owner: 'u1', title: 'Old', reviewed: true,
    layers: [{ id: 'l1', modules: [mod('twist', 'warp'), mod('bars', 'source'), mod('trails', 'filter')] }] };
  const bake = { status: 'done', source: 'render-box', layersHash: layersHash(renderFields(read(look))) };
  const was = { ...look, bake };
  const dir = folder('inexact', [was]);
  const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  assert.equal(rewrites[0].bake, 'stale');
  const now = read(looksIn(dir)[0]);
  assert.equal(now.chain, 2);
  assert.notEqual(now.bake?.layersHash, layersHash(renderFields(now)));
  assert.equal(now.reviewed, false);
});

test('a module saved with no ref takes its code\'s before upgrade(), so one run does it all', async () => {
  const was = stored('noref');
  for (const l of [was, was.versions[0]]) delete l.layers[0].modules[0].ref;
  const dir = folder('noref', [was]);
  await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  const [look] = looksIn(dir);
  for (const l of [look, look.versions[0]]) {
    assert.deepEqual([l.layers[0].modules[0].ref, l.layers[0].modules[0].params.direction], ['bars', 'clockwise']);
  }
  assert.deepEqual((await rewriteLooks({ dataDir: dir, publicDir, apply: true })).rewrites.map((r) => r.changes), [[]]);
});

test('a look whose only old field is a version layer\'s remap is written without it', async () => {
  const dir = folder('remap', [stored('a')]);
  await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  const [look] = looksIn(dir);
  look.versions[0].layers[0].palette = { a: 'b' };
  writeFileSync(path.join(dir, 'looks.json'), `[\n${JSON.stringify(look)}\n]\n`);
  const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true, now: new Date(2e12) });
  assert.deepEqual(rewrites[0].changes, ['chain or remaps converted']);
  assert.ok(!('palette' in looksIn(dir)[0].versions[0].layers[0]));
});

// What a layer of bars softened 0.35 m in space and one of mirrored bars 0.2 m along the wire played as, three frames
// on City of Gods, when the core still ran `soften` as a last stage (sha256 of frames()).
const SOFTENED = 'b1d884273e34883ddaed5a74a5f068fc8137c73c5376892ca371077db95f1e5d';

test('a soften becomes a trailing blur that plays the same, its bake kept; radius 0 is dropped; again changes nothing',
  async () => {
    const was = stored('soft'), bars = was.layers[0];
    was.layers = [{ ...structuredClone(bars), soften: { radius: 0.35, mode: 'space' }, modules: [bars.modules[0]] },
      { ...structuredClone(bars), id: 'l2', blend: 'over', soften: { radius: 0.2, mode: 'wire' } }];
    was.versions[0].layers[0].soften = { radius: 0, mode: 'wire' };
    was.bake.layersHash = layersHash(renderFields(read(was)));
    const dir = folder('soften', [was]);
    const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true });
    assert.equal(rewrites[0].bake, 'kept');
    assert.ok(rewrites[0].changes.includes('soften a blur: Bars, soften a blur: Bars'));
    assert.ok(rewrites[0].changes.includes('soften dropped: Bars (version 1)'));
    const [look] = looksIn(dir);
    assert.ok([look, look.versions[0]].every((v) => v.layers.every((l) => !('soften' in l))));
    assert.deepEqual(look.layers.map((l) => l.modules.at(-1)), [
      { id: 'soften', kind: 'filter', title: 'Blur', ref: 'blur', params: { radius: 0.35, mode: 'space', amount: 1 } },
      { id: 'soften', kind: 'filter', title: 'Blur', ref: 'blur', params: { radius: 0.2, mode: 'wire', amount: 1 } }]);
    assert.equal(look.versions[0].layers[0].modules.length, 2);
    assert.equal(sha256(JSON.stringify(frames(look))), SOFTENED, 'it plays as the soften did');
    const now = read(look);
    assert.equal(now.bake.layersHash, layersHash(renderFields(now)), 'its bake is still current');
    assert.deepEqual((await rewriteLooks({ dataDir: dir, publicDir, apply: true })).rewrites.map((r) => r.changes),
      [[]]);
  });

test('a soften on a look stored as refs keeps its code\'s hash, so its bake and review stay', async () => {
  const dir = folder('refs', [stored('refs')]);
  await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  const [was] = looksIn(dir);
  was.layers[0].soften = { radius: 0.3, mode: 'wire' };
  was.bake.layersHash = layersHash(renderFields(read(was)));
  writeFileSync(path.join(dir, 'looks.json'), `[\n${JSON.stringify(was)}\n]\n`);
  assert.equal((await rewriteLooks({ dataDir: dir, publicDir, apply: true, now: new Date(2e12) })).rewrites[0].bake,
    'kept');
  const now = read(looksIn(dir)[0]);
  assert.deepEqual([now.bake?.layersHash, now.reviewed], [layersHash(renderFields(now)), true]);
});

test('a soften on a full chain is dropped, and its bake with it', async () => {
  const was = stored('full'), bars = was.layers[0].modules[0];
  was.layers[0].modules = Array.from({ length: 8 }, (_, i) => ({ ...bars, id: `m${i}` }));
  was.versions[0].layers = structuredClone(was.layers);
  for (const l of [was, was.versions[0]]) l.layers[0].soften = { radius: 0.3, mode: 'wire' };
  Object.assign(was, { reviewedBy: 'u2', flashOverride: true });
  was.versions[0].reviewed = true;
  was.bake.layersHash = layersHash(renderFields(read(was)));
  const dir = folder('full', [was]);
  const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  assert.equal(rewrites[0].bake, 'stale');
  assert.ok(rewrites[0].changes.includes('soften dropped, no room for a blur: Bars'));
  const now = read(looksIn(dir)[0]);
  assert.notEqual(now.bake?.layersHash, layersHash(renderFields(now)));
  assert.deepEqual([now.reviewed, now.reviewedBy, now.flashOverride, now.versions[0].reviewed],
    [false, undefined, undefined, false], 'it needs review again, and so does its version');
});

test('a full chain in a version leaves the look\'s own bake kept', async () => {
  const was = stored('vfull'), bars = was.layers[0].modules[0];
  was.layers[0].soften = { radius: 0.3, mode: 'wire' };
  Object.assign(was.versions[0].layers[0], { modules: Array.from({ length: 8 }, (_, i) => ({ ...bars, id: `m${i}` })),
    soften: { radius: 0.3, mode: 'wire' } });
  was.bake.layersHash = layersHash(renderFields(read(was)));
  const { rewrites } = await rewriteLooks({ dataDir: folder('vfull', [was]), publicDir });
  assert.equal(rewrites[0].bake, 'kept');
});

test('a soften\'s blur takes an id no module of its layer has, composites\' and their sub-layers\' too', async () => {
  const was = stored('ids'), bars = was.layers[0].modules[0];
  Object.assign(was.layers[0], { soften: { radius: 0.3, mode: 'wire' }, modules: [bars, { id: 'soften',
    kind: 'composite', title: 'C', layers: [{ modules: [{ ...bars, id: 'soften-2' }] }] }] });
  const dir = folder('ids', [was]);
  await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  assert.equal(looksIn(dir)[0].layers[0].modules.at(-1).id, 'soften-3');
});

test('a mask by region a petal mask of the same panes where petals and cells say them, else the nearest', () => {
  assert.deepEqual(regionToPetals({ by: 'region' }), { petals: '2 4 6 8 10 12 14 16', cells: '1-14', bound: [],
    exact: true });
  assert.deepEqual(regionToPetals({ rule: 'ring', pick: 'one', index: 2 }),
    { petals: '1-16', cells: '4', bound: [], exact: true });
  assert.deepEqual(regionToPetals({ rule: 'centre', pick: 'every', index: 2 }),
    { petals: '1-16', cells: '1 7-14', bound: [], exact: true });
  assert.deepEqual(regionToPetals({ rule: 'wedges', size: 4, pick: 'one', index: 1 }),
    { petals: '5-8', cells: '1-14', bound: [], exact: true });
  const spiral = regionToPetals({ rule: 'spiral', size: 2, pick: 'even' });
  assert.equal(spiral.exact, false);
  assert.ok(spiral.petals && spiral.cells, 'the nearest picks show something');
  const lfo = { mod: 'lfo', shape: 'saw', rate: 0.5, unit: 'hz' };
  assert.deepEqual(regionToPetals({ rule: 'petal', pick: 'one', index: lfo }),
    { petals: '1', cells: '1-14', bound: ['index'], exact: false }, 'an animated petal is held at the first, and said');
  // Random, seed 1: 33 panes differ at the nearest petals and cells, a ring set no petal shows by itself.
  const shown = (r) => Array.from({ length: 112 }, (_, k) => {
    const s = k % 16, j = Math.floor(k / 16);
    return Math.floor(hash(s * 7 + j * 131 + 977) * 64) % 2 === 1;
  }).filter((v, k) => v !== (readPicks(r.petals, 16)[k % 16]
    && [[1], [2, 3], [4], [5, 6], [7, 8, 9], [10, 11], [12, 13, 14]][Math.floor(k / 16)]
      .every((c) => readPicks(r.cells, 14)[c - 1]))).length;
  assert.equal(shown(regionToPetals({ rule: 'random' })), 33);
  const WHITE = ['white', {}, 'function pixel() { return 1; }'];
  const L = at(layerOn(['rose-window'], WHITE, ['petal-mask', { ...regionToPetals({ rule: 'petal', pick: 'odd' }),
    softness: 0.01 }]), 1);
  L.idx.forEach((k, j) => assert.equal(L.buf[4 * j + 3], COG.sector[k] % 2, `${k}`));
});

test('a look\'s mask by region becomes a petal mask; its bake and review go, the nearest named', async () => {
  const dir = folder('masks', [stored('masks')]);
  await rewriteLooks({ dataDir: dir, publicDir, apply: true });
  const [was] = looksIn(dir);
  const mask = (rule) => ({ id: 'k', kind: 'filter', title: 'Mask', ref: 'mask', input: 'm1',
    params: { by: 'region', rule, softness: 0.2, invert: true } });
  was.layers[0].modules.push(mask('petal'));
  was.versions[0].layers[0].modules.push({ ...mask('checker'), params: { ...mask().params, rule: 'checker',
    seed: { mod: 'lfo', shape: 'sine', rate: 1, unit: 'hz' } } });
  was.versions[0].reviewed = true;
  was.bake.layersHash = layersHash(renderFields(read(was)));
  writeFileSync(path.join(dir, 'looks.json'), `[\n${JSON.stringify(was)}\n]\n`);
  const { rewrites } = await rewriteLooks({ dataDir: dir, publicDir, apply: true, now: new Date(2e12) });
  assert.equal(rewrites[0].bake, 'stale');
  assert.deepEqual(rewrites[0].changes, ['mask by region a petal mask: Mask', 'mask by region the nearest petal mask'
    + ' (checker: petals 3 4 7 8 11 12 15 16, cells 1 4 7-9 12-14; seed unbound, at the default): Mask (version 1)']);
  const now = looksIn(dir)[0];
  assert.deepEqual(now.layers[0].modules[2], { id: 'k', kind: 'filter', title: 'Petal mask', ref: 'petal-mask',
    params: { petals: '2 4 6 8 10 12 14 16', cells: '1-14', softness: 0.2, invert: true } });
  assert.deepEqual([now.reviewed, now.versions[0].reviewed], [false, false]);
  assert.deepEqual((await rewriteLooks({ dataDir: dir, publicDir })).rewrites[0].changes, [], 'again changes nothing');
});
