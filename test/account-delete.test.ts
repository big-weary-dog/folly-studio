// Deleting an account waits for its looks to be counted, so the form can say what goes (spec/http "Your account"),
// and People's confirm names them.
import assert from 'node:assert/strict';

import { test } from 'vitest';

import { deleteAccountQuestion, deleting } from '../public/js/ui/account/delete.ts';

test('Delete waits while the looks are counted, and stays off when they cannot be', () => {
  assert.deepEqual(deleting(null), { ready: false, note: 'Counting your looks…' });
  const failed = deleting({ error: 'Could not reach the server.' });
  assert.equal(failed.ready, false);
  assert.match(failed.note, /could not be counted \(Could not reach the server\.\)/);
});

test('once counted, the note names the looks and the shared ones', () => {
  assert.deepEqual(deleting({ all: 2, shared: 1 }), { ready: true, note: '2 looks, 1 shared' });
  assert.deepEqual(deleting({ all: 0, shared: 0 }), { ready: true, note: 'no looks' });
});

test("the confirm names an account's looks and the shared ones", () => {
  assert.equal(deleteAccountQuestion('ann', { all: 2, shared: 1 }),
    'Delete the account ann and its 2 looks (1 shared in the gallery)? This cannot be undone.');
  assert.equal(deleteAccountQuestion('ann', { all: 1, shared: 0 }),
    'Delete the account ann and its look? This cannot be undone.');
  assert.equal(deleteAccountQuestion('ann', { all: 0, shared: 0 }), 'Delete the account ann? This cannot be undone.');
});
