// When something fails in the browser: a lazy part that fails to load says so (kit's lazy) when something is
// unsaved; a session that ends mid-call goes back to sign-in (api.ts's onSignedOut), and the call it ended says
// nothing.
import assert from 'node:assert/strict';

import { describe, test, vi } from 'vitest';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }) });
const { api, onSignedOut, statusOf } = await import('../public/js/api.ts');
const { lazy } = await import('../public/js/ui/kit/lazy.ts');
const { toastHistory } = await import('../public/js/ui/kit/toast.ts');
const { leaveGuard } = await import('../public/js/ui/session.ts');

describe('Lazy parts', () => {
  test('a part that fails to load says so once, and what waits on it never runs', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    leaveGuard.isDirty = () => true;                // unsaved edits: no reload (test/updates.test.ts), the toast
    try {
      let ran = 0;
      const load = lazy(() => Promise.reject(new Error('chunk gone')));
      void load().then(() => ran++);
      void load().then(() => ran++);
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(ran, 0);
      assert.equal(toastHistory.filter((t) => /Reload/.test(t.message)).length, 1);
      assert.equal(await lazy(async () => 7)(), 7);
    } finally {
      quiet.mockRestore();
      delete leaveGuard.isDirty;
    }
  });
});

describe('Signed out', () => {
  test('a 401 calls onSignedOut and the call never settles; /me, /login and /signup just say 401', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      asked.push(path);
      return new Response('{"error":"Sign in first."}', { status: 401 });
    });
    let out = 0;
    onSignedOut(() => out++);
    try {
      let settled = false;
      void api.looks().finally(() => { settled = true; });
      await new Promise((r) => setTimeout(r, 10));
      assert.deepEqual([out, settled], [1, false]);
      for (const call of [api.me(), api.login('a', 'b'), api.signup('a', 'b')]) {
        assert.equal(statusOf(await call.catch((err) => err)), 401);
      }
      assert.equal(out, 1);
      assert.equal(asked.length, 4);
    } finally { vi.unstubAllGlobals(); }
  });
});
