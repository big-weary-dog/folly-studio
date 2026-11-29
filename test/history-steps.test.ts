// History's steps (spec/looks "Steps"): every edit is a step named for what it changed, quick edits to one thing
// fold into one, a jump back greys the later steps and a new edit drops them, a save is a marker that undo crosses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { describe, test, vi } from 'vitest';

import type { Look } from '../shared/schemas/api.ts';
import type { Rig } from '../shared/schemas/rig.ts';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
  document: { title: '' } });
const { api } = await import('../public/js/api.ts');
const { createStudio } = await import('../public/js/ui/studio/store.ts');
const { createSteps, named } = await import('../public/js/ui/history/steps.ts');
const { hasVersions } = await import('../public/js/ui/history/versions.tsx');

const RIG = JSON.parse(readFileSync(new URL('../public/data/rig.json', import.meta.url), 'utf8')) as Rig;
const mod = (code = 'function pixel() { return [1, 0, 0]; }', params = {}) =>
  ({ id: 'm1', kind: 'source', title: 'Glow', code, params });
const LOOK = { id: 'k1', owner: 'u', ownerName: 'u', title: 'Embers', summary: '', duration: 30, shared: false,
  layers: [{ id: 'a', title: 'Sea', blend: 'add', level: 1, modules: [mod()] }] } as unknown as Look;

function studio() {
  const st = createStudio({ id: 'u', username: 'u', role: 'member' });
  st.setup(RIG, [], LOOK);
  return st;
}
const labels = (st: ReturnType<typeof studio>) => st.history.list.peek().map((s) => s.label);

describe('steps', () => {
  test('each edit is named for what it changed', () => {
    const st = studio(), L = st.look.peek(), a = L.layers[0];
    const lay = (x: object) => ({ ...L, layers: [{ ...a, ...x }] });
    assert.equal(named(L, { ...L, title: 'Coals' }).label, 'Renamed the look');
    assert.equal(named(L, lay({ level: 0.5 })).label, 'Level 50%');
    assert.equal(named(L, lay({ modules: [mod(undefined, { speed: 2 })] })).label, 'Set speed');
    assert.equal(named(L, { ...L, layers: [] }).label, 'Deleted a layer');
    assert.equal(named(L, { ...L, layers: [a, { ...a, id: 'b' }] }).label, 'Added a layer');
    assert.equal(named(L, { ...L, bpm: 128 }).label, 'Tempo 128 bpm');
    assert.equal(named(L, { ...L, globals: { macros: { storm: { value: 1, min: 0, max: 1 } } } }).label, 'Set macros');
  });

  test('quick edits to one thing fold into one step until sealed; other edits are their own', () => {
    const st = studio();
    for (const level of [0.9, 0.8, 0.7]) st.editLayer('a', () => ({ level }));
    assert.deepEqual(labels(st), ['Opened the look', 'Level 70%']);
    st.history.seal();
    st.editLayer('a', () => ({ level: 0.6 }));
    st.edit(() => ({ title: 'Coals' }));
    assert.deepEqual(labels(st), ['Opened the look', 'Level 70%', 'Level 60%', 'Renamed the look']);
    st.edit(() => ({ title: 'Coals' }));   // no change: no step
    assert.equal(st.history.list.peek().length, 4);
  });

  test('a jump back plays the look as it was; a new edit drops the steps ahead', () => {
    const st = studio();
    st.editLayer('a', () => ({ level: 0.5 }));
    st.edit(() => ({ title: 'Coals' }));
    st.undo();
    assert.deepEqual([st.look.peek().title, st.look.peek().layers[0].level, st.history.at.peek()], ['Embers', 0.5, 1]);
    st.jump(0);
    assert.equal(st.look.peek().layers[0].level, 1);
    st.redo();
    st.redo();
    assert.equal(st.look.peek().title, 'Coals');
    st.jump(1);
    st.editLayer('a', () => ({ blend: 'over' }));
    assert.deepEqual(labels(st), ['Opened the look', 'Level 50%', 'Blend over']);
    assert.equal(st.look.peek().id, 'k1', 'a step puts back content, never the id');
  });

  test("a save is a marker: undoing past it leaves the look unsaved, and redo saves' state again", () => {
    const st = studio();
    st.editLayer('a', () => ({ level: 0.5 }));
    st.saved.value = JSON.stringify(st.body.peek());   // as save() leaves it
    st.history.saved();
    assert.equal(st.dirty.peek(), false);
    st.undo();
    assert.equal(st.dirty.peek(), true);
    st.redo();
    assert.equal(st.dirty.peek(), false);
    assert.equal(st.history.list.peek()[1].saved, true);
  });

  test("a toast's Undo undoes its own step, and only while it is the step now", () => {
    const st = studio();
    st.edit(() => ({ layers: [] }));
    const step = st.step();
    st.undoStep(step);
    assert.equal(st.look.peek().layers.length, 1);
    st.redo();
    st.edit(() => ({ title: 'Later' }));
    st.undoStep(step);   // another edit came after: nothing undone
    assert.equal(st.look.peek().title, 'Later');
  });

  test('a group of edits is one step', () => {
    const h = createSteps(), st = studio(), L = st.look.peek();
    h.start(L);
    const o = { step: 'Added the preset “Fire”', kind: 'add', merge: 'preset:1' } as const;
    h.record(L, { ...L, globals: { macros: { storm: { value: 1, min: 0, max: 1 } } } }, o);
    h.record(L, { ...L, layers: [] }, o);
    assert.equal(h.list.peek().length, 2);
  });

  test('a toast can undo its step after sealing and saving, but cannot undo a later edit', () => {
    const st = studio(), level = st.look.peek().layers[0].level;
    st.editLayer('a', () => ({ level: 0.4 }));
    const step = st.step();
    st.history.seal();
    st.history.saved();
    st.undoStep(step);
    assert.equal(st.look.peek().layers[0].level, level);
    st.editLayer('a', () => ({ level: 0.7 }));
    const earlier = st.step();
    st.edit(() => ({ title: 'Later edit' }));
    st.undoStep(earlier);
    assert.equal(st.look.peek().title, 'Later edit');
    assert.equal(st.look.peek().layers[0].level, 0.7);
  });

  test('only a saved look of the visitor’s own lists versions', () => {
    const me = { id: 'u', username: 'u', role: 'member' } as const, mine = studio();
    const theirs = createStudio({ ...me, id: 'v' }), fresh = createStudio(me);
    theirs.setup(RIG, [], LOOK);
    fresh.setup(RIG, [], null);
    assert.deepEqual([hasVersions(mine), hasVersions(theirs), hasVersions(fresh)], [true, false, false]);
  });

  test('restoring a version is one step, its words too, and Undo takes it back', async () => {
    const st = studio(), { version, updateLook } = api;
    st.editLayer('a', () => ({ level: 0.4 }));
    const v = { ...LOOK, title: 'Earlier title', summary: 'Earlier description', n: 1,
      layers: [{ ...LOOK.layers[0], level: 0.9 }] };
    const saved = vi.fn<typeof api.updateLook>(() => Promise.reject(new Error('offline')));
    Object.assign(api, { version: async () => ({ version: v }), updateLook: saved });
    try { await st.restore(1); } finally { Object.assign(api, { version, updateLook }); }
    assert.equal(st.history.list.peek().at(-1)!.label, 'Restored version 1');
    assert.deepEqual([st.look.peek().layers[0].level, st.look.peek().title, st.look.peek().summary],
      [0.9, 'Earlier title', 'Earlier description']);
    assert.equal(saved.mock.calls[0][1].restoredFrom, 1);
    st.undo();
    assert.deepEqual([st.look.peek().layers[0].level, st.look.peek().title], [0.4, 'Embers']);
  });
});
