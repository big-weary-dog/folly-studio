// Replies that land after the Studio moved on (studio-store's rev and request): a save's reply keeps a title typed
// after Save, and a reply after a newer request of its kind, after an edit (a version to restore) or after the Studio
// closed (a failed load's redirect, a save's toast) is ignored.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { afterEach, describe, test, vi } from 'vitest';

import type { Look } from '../shared/schemas/api.ts';
import type { Rig } from '../shared/schemas/rig.ts';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  document: { title: '' } });
const { api } = await import('../public/js/api.ts');
const { createStudio } = await import('../public/js/ui/studio/store.ts');
const { toastHistory } = await import('../public/js/ui/kit/toast.ts');

const RIG = JSON.parse(readFileSync(new URL('../public/data/rig.json', import.meta.url), 'utf8')) as Rig;
const LOOK = { id: 'k1', owner: 'u', ownerName: 'u', title: 'Embers', summary: '', duration: 30, shared: false,
  layers: [{ id: 'a', title: 'Sea', blend: 'add', level: 1,
    modules: [{ id: 'm1', kind: 'source', title: 'Glow', code: 'function pixel() { return [1, 0, 0]; }' }] }],
} as unknown as Look;

function studio() {
  const st = createStudio({ id: 'u', username: 'u', role: 'member' });
  st.setup(RIG, [], LOOK);
  return st;
}
/** A promise and its resolve, to hold a reply. */
function held<T>() {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>((r) => { resolve = r; }), resolve };
}
const original = { ...api };
afterEach(() => { Object.assign(api, original); });

describe('a save reply', () => {
  test('keeps a title typed after Save', async () => {
    const st = studio(), reply = held<{ look: Look }>();
    st.edit(() => ({ title: 'Before save' }));
    Object.assign(api, { updateLook: () => reply.promise });
    const saving = st.save();
    st.edit(() => ({ title: 'Typed while saving' }));
    reply.resolve({ look: { ...LOOK, title: 'Before save' } });
    assert.equal(await saving, true);
    assert.equal(st.look.peek().title, 'Typed while saving');
    assert.equal(st.dirty.peek(), true);
  });

  test('after the Studio closed, a new look neither moves the URL nor says Saved', async () => {
    const st = createStudio({ id: 'u', username: 'u', role: 'member' }), reply = held<{ look: Look }>();
    st.setup(RIG, [], null);
    st.edit(() => ({ title: 'New' }));
    const moved = vi.fn<() => void>();
    vi.stubGlobal('history', { replaceState: moved, state: null });
    try {
      Object.assign(api, { createLook: () => reply.promise });
      const saving = st.save(), toasts = toastHistory.length;
      st.dispose();
      reply.resolve({ look: { ...LOOK, title: 'New' } });
      await saving;
      assert.equal(moved.mock.calls.length, 0);
      assert.equal(toastHistory.length, toasts);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('request', () => {
  test('a reply counts only while it is the newest of its kind and the Studio is open', () => {
    const st = studio(), first = st.request('restore'), load = st.request('load');
    const second = st.request('restore');
    assert.deepEqual([first(), second(), load()], [false, true, true]);
    st.dispose();
    assert.equal(load(), false);
  });
});

describe('a restore', () => {
  const version = (n: number, title: string) => ({ version: { ...LOOK, n, title } });

  test('a version that lands after an edit does not overwrite it', async () => {
    const st = studio(), reply = held<ReturnType<typeof version>>();
    const saved = vi.fn<typeof api.updateLook>();
    Object.assign(api, { version: () => reply.promise, updateLook: saved });
    const restoring = st.restore(1);
    st.edit(() => ({ title: 'Typed meanwhile' }));
    reply.resolve(version(1, 'Old'));
    assert.equal(await restoring, false);
    assert.equal(st.look.peek().title, 'Typed meanwhile');
    assert.equal(saved.mock.calls.length, 0);
  });

  test('a save running when the version lands finishes first, then the restore saves', async () => {
    const st = studio(), reply = held<ReturnType<typeof version>>(), first = held<{ look: Look }>();
    st.edit(() => ({ title: 'Mine' }));
    const saved = vi.fn<typeof api.updateLook>().mockReturnValueOnce(first.promise)
      .mockResolvedValue({ look: { ...LOOK, title: 'Old' } });
    Object.assign(api, { version: () => reply.promise, updateLook: saved });
    const restoring = st.restore(1), saving = st.save();
    reply.resolve(version(1, 'Old'));
    await Promise.resolve();
    first.resolve({ look: { ...LOOK, title: 'Mine' } });
    assert.deepEqual([await saving, await restoring], [true, true]);
    assert.deepEqual(saved.mock.calls.map((c) => c[1].restoredFrom), [undefined, 1]);
    assert.equal(st.look.peek().title, 'Old');
  });

  test('an Undo while it waits for that save leaves the restore unsaved', async () => {
    const st = studio(), first = held<{ look: Look }>();
    const saved = vi.fn<typeof api.updateLook>().mockReturnValueOnce(first.promise);
    Object.assign(api, { version: async () => version(1, 'Old'), updateLook: saved });
    st.edit(() => ({ title: 'Mine' }));
    const saving = st.save(), restoring = st.restore(1);
    await new Promise((r) => setTimeout(r, 0));
    st.undo();
    first.resolve({ look: { ...LOOK, title: 'Mine' } });
    assert.deepEqual([await saving, await restoring], [true, false]);
    assert.equal(saved.mock.calls.length, 1);
  });
});
