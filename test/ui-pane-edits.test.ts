// @vitest-environment happy-dom
// The Settings pane's logic outside its components: params' rows and edits (ui/params/param-edits.ts), a macro as a
// param, Alt+↑/↓ along a chain (ui/chain/tree-drag.ts) and waiting for what an action reveals (ui/kit/when-found.ts).
import assert from 'node:assert/strict';

import { describe, test } from 'vitest';

import type { Module, ParamValue } from '../shared/schemas/look.ts';
import { nudge } from '../public/js/ui/chain/tree-drag.ts';
import { whenFound } from '../public/js/ui/kit/when-found.ts';
import { groupRows, macroParam, paramPuts } from '../public/js/ui/params/param-edits.ts';
import type { Param } from '../public/js/ui/params/param-model.ts';

const param = (more: Partial<Param> = {}) => ({ kind: 'text', label: '', value: '', min: 0, max: 1, step: 1,
  options: [], ...more }) as Param;

describe('params as rows', () => {
  const entries = [['rose', param({ petals: true })], ['cells', param({ cells: true })], ['speed', param()],
    ['more', param({ cells: true })]] as const;
  const keys = (rows: (readonly [string, Param])[][]) => rows.map((r) => r.map(([k]) => k));

  test('a cells param just after a petals one shares its row; a phone shows the first row, the rest under more', () => {
    const wide = groupRows(entries, false), phone = groupRows(entries, true);
    assert.deepEqual([keys(wide.primary), wide.more], [[['rose', 'cells'], ['speed'], ['more']], []]);
    assert.deepEqual([keys(phone.primary), keys(phone.more)], [[['rose', 'cells']], [['speed'], ['more']]]);
  });

  test("a param's edits put a value, its default, or reset it", () => {
    let q: Record<string, ParamValue> = { speed: 2, size: 3 };
    const set = (fn: (p: Record<string, ParamValue>) => void) => { q = { ...q }; fn(q); };
    const { put, putOr, reset } = paramPuts(set, 'speed');
    put(4);
    assert.equal(q.speed, 4);
    putOr(undefined);
    assert.deepEqual(q, { size: 3 });
    putOr(1);
    reset();
    assert.deepEqual(q, { size: 3 });
  });

  test('a macro is a number param over its range, a hundredth a step', () => {
    assert.deepEqual(macroParam('drift', { value: 1, min: 0, max: 2 }),
      { kind: 'number', label: 'drift', value: 1, min: 0, max: 2, step: 0.02, options: [] });
  });
});

test('Alt+↓ on a row lands its module after the next one, Alt+↑ at the top does nothing', () => {
  const root = document.body.appendChild(document.createElement('section'));
  for (const [i, id] of ['a', 'b'].entries()) {
    const row = root.appendChild(document.createElement('li'));
    row.className = 'chain-row';
    row.dataset.module = id;
    const top = row.appendChild(document.createElement('div'));
    top.className = 'chain-top';
    top.dataset.slot = `- - ${i}`;
    top.appendChild(document.createElement('button')).className = 'chain-name';
  }
  root.appendChild(document.createElement('li')).dataset.slot = '- - 2';
  const mods = [{ id: 'a', kind: 'source' }, { id: 'b', kind: 'source' }] as Module[];
  const landed: string[] = [];
  const key = (k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true, cancelable: true });
    root.querySelector('[data-module="a"] button')!.dispatchEvent(e);
    return e;
  };
  root.addEventListener('keydown', (e) => nudge(root, mods, 'a', e, (id, slot) => landed.push(`${id} ${slot}`)));
  assert.ok(key('ArrowDown').defaultPrevented);
  key('ArrowUp');
  assert.deepEqual(landed, ['a - - 2']);
  root.remove();
});

test('whenFound waits for what renders, then hands it over; never found, or the person moves on, it gives up',
  async () => {
    const found: string[] = [], wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const add = (c: string) => { document.body.appendChild(document.createElement('p')).className = c; };
    for (const [c, ms] of [['later', 1000], ['never', 50]] as const) whenFound(`.${c}`, () => found.push(c), ms);
    await wait(300);   // longer than a few frames: a pane waiting on the engine
    ['later', 'never'].forEach(add);
    await wait(100);
    whenFound('.moved', () => found.push('moved'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    add('moved');
    await wait(100);
    assert.deepEqual(found, ['later']);
    document.body.replaceChildren();
  });
