// Composed looks over the API: module chains, globals (a palette by name filled in) and automation are validated
// strictly; a look from before the one rule, or with a global from before macros, is refused.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, test } from 'vitest';

import { renderFields } from '../src/render-key.ts';
import { signup } from './fixtures/app.js';
import { fakeBox } from './fixtures/box.js';
import { fx, PIXEL, startApp, useFixture } from './fixtures/server.js';

useFixture();
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const chain = (extra = {}) => ({ id: 'l1', title: 'Chain', groups: ['cathedral'], modules: [
  { id: 'a', kind: 'source', title: 'A', ref: 'streaks', params: { speed: { mod: 'lfo', rate: 2 } } },
  { id: 'b', kind: 'source', title: 'B', ref: 'streaks', as: 'input' },
  { id: 'f', kind: 'filter', title: 'Mask', ref: 'mask', input: 'b',
    params: { k: { mod: 'global', name: 'storm', from: 0, to: 1 } } },
  { id: 'w', kind: 'warp', title: 'Flip', ref: 'mirror' },
], ...extra });
// A chain from before the one rule: the mirror bent the source after it.
const OLD = { id: 'l1', title: 'Flip', groups: ['cathedral'], modules: [{ id: 'w', kind: 'warp', ref: 'mirror' },
  { id: 's', kind: 'source', ref: 'streaks' }] };
const ids = (layers) => layers[0].modules.map((m) => m.id);
const GLOBALS = { palette: 'carnival', macros: { storm: { value: 0.25 }, energy: { value: 0.7 } } };

describe('composed looks over the API', () => {
  let app, ana;
  beforeAll(async () => {
    app = await startApp({ dataDir: path.join(fx.tmp, 'data-compose'), publicDir: PUBLIC, renderBox: fakeBox() });
    ana = await signup(app, 'compose-ana');
  });
  afterAll(() => app.close());

  test('a chain, globals and automation are stored, a palette name filled in', async () => {
    const r = await ana.post('/api/looks', { title: 'Storm', layers: [chain()], globals: GLOBALS, chain: 2,
      automation: { energy: [[10, 1], [0, 0.2]], storm: [[0, 0]] } });
    assert.equal(r.status, 201, r.text);
    const look = r.json.look;
    assert.deepEqual(look.layers[0].modules.map((m) => [m.id, m.kind]), [['a', 'source'], ['b', 'source'],
      ['f', 'filter'], ['w', 'warp']]);
    assert.equal('code' in look.layers[0], false);
    assert.deepEqual(look.layers[0].modules[0].params.speed, { mod: 'lfo', rate: 2 });
    assert.equal(look.globals.palette.name, 'carnival');
    assert.deepEqual(look.globals.palette.low, ['#6700cb', '#b500b0']);
    assert.deepEqual(look.globals.macros, { storm: { value: 0.25, min: 0, max: 1 },
      energy: { value: 0.7, min: 0, max: 1 } });
    assert.deepEqual(look.automation.energy, [[0, 0.2], [10, 1]], 'sorted by time');
    const live = await ana.post('/api/looks', { title: 'Live', layers: [chain()], globals: { live: ['bpm'] },
      chain: 2 });
    assert.deepEqual(live.json.look.globals ?? {}, {}, 'Live Play\'s live controls are dropped');
  });

  test('bad chains, globals and automation are refused with a reason', async () => {
    const m = (patch) => chain({ modules: [{ ...chain().modules[0], ...patch }] });
    const bads = [
      [{ layers: [m({ kind: 'effect' })] }, /kind must be one of/],
      [{ layers: [chain({ modules: [chain().modules[0], chain().modules[0]] })] }, /id must be unique/],
      [{ layers: [{ code: PIXEL }] }, /1–8 modules/],
      [{ layers: [m({ ref: undefined, code: PIXEL })] }, /ref must name a library entry/],
      [{ layers: [m({ as: 'output' })] }, /as is only 'input'/],
      [{ layers: [m({ params: { v: { mod: 'lfo', shape: 'wobble' } } })] }, /unsupported value/],
      [{ layers: [chain({ modules: [] })] }, /1–8 modules/],
      [{ layers: [chain()], globals: { tempo: 1 } }, /not a global/],
      [{ layers: [chain()], globals: { energy: 0.7 } }, /globals.energy is not a global/],
      [{ layers: [chain()], globals: { speed: 9 } }, /globals.speed is not a global/],
      [{ layers: [chain()], automation: { hue: [[0, 1]] } }, /automation.hue: automate one/],
      [{ layers: [chain()], chain: undefined }, /chain must be 2/],
      [{ layers: [chain()], globals: { palette: 'plaid' } }, /no palette called plaid/],
      [{ layers: [chain()], globals: { macros: { bpm: {} } } }, /Macro bpm/],
      [{ layers: [chain()], globals: { macros: { constructor: {} } } }, /Macro constructor/],
      [{ layers: [chain()], automation: { storm: [[0, 1]] } }, /automate one of the look's macros/],
      [{ layers: [chain()], globals: GLOBALS, automation: { storm: [[0, 1], [0, 0]] } }, /two points at 0 s/],
      [{ layers: [chain()], globals: GLOBALS, automation: { storm: [[0, 2]] } }, /each point is/],
    ];
    for (const [body, why] of bads) {
      const r = await ana.post('/api/looks', { title: 'x', chain: 2, ...body });
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.json.error, why);
    }
  });

  test('changing globals or automation makes a version; null clears them', async () => {
    const { look } = (await ana.post('/api/looks', { title: 'V', layers: [chain()], globals: GLOBALS, chain: 2 })).json;
    const put = (body) => ana.put(`/api/looks/${look.id}?versions=1`, body);
    let r = await put({ globals: { ...GLOBALS, macros: { ...GLOBALS.macros, energy: { value: 0.1 } } } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.look.versionCount, 1);
    assert.equal(r.json.look.versions[0].globals.macros.energy.value, 0.7, 'the version keeps the old globals');
    r = await put({ automation: { storm: [[0, 0.5]] } });
    assert.deepEqual(r.json.look.automation, { storm: [[0, 0.5]] });
    assert.equal(r.json.look.versionCount, 2);
    assert.equal((await put({ globals: { energy: 0.1 } })).status, 400, 'its lanes must still name a macro');
    r = await put({ globals: null, automation: null });
    assert.equal(r.status, 200, r.text);
    assert.equal('globals' in r.json.look || 'automation' in r.json.look, false);
    assert.equal((await put({ globals: null })).json.look.versionCount, 3, 'clearing nothing changes nothing');
  });

  test('a look from before the one rule is refused; a PUT of layers says chain: 2 too', async () => {
    const r = await ana.post('/api/looks', { title: 'Old', layers: [OLD] });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /chain must be 2/);
    const { look } = (await ana.post('/api/looks', { title: 'New', layers: [OLD], chain: 2 })).json;
    const put = (body) => ana.put(`/api/looks/${look.id}`, body);
    assert.match((await put({ layers: [OLD] })).json.error, /chain must be 2/);
    assert.equal((await put({ layers: [OLD], chain: 1 })).status, 400);
    assert.equal((await put({ title: 'Renamed' })).status, 200, 'no layers: no chain needed');
    assert.deepEqual(ids((await put({ layers: [OLD], chain: 2 })).json.look.layers), ['w', 's'], 'kept as sent');
  });
});

test('renderFields: plain layers unless something else plays', () => {
  const layers = [chain()];
  assert.equal(renderFields({ layers, bpm: 120 }), layers, 'the hash of older looks is unchanged');
  assert.deepEqual(renderFields({ layers, globals: { energy: 1 } }), { layers, globals: { energy: 1 }, automation: null,
    bpm: null });
  const beats = [{ modules: [{ code: PIXEL, params: { v: { mod: 'lfo', unit: 'beats' } } }] }];
  assert.equal(renderFields({ layers: beats, bpm: 90 }).bpm, 90, 'an LFO in beats plays at the look\'s tempo');
});
