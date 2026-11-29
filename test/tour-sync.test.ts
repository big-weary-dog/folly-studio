// The tutorial against the app (spec/studio "Tutorial"): a step names controls, params and views that must exist, so a
// rename anywhere fails here rather than leaving a step pointing at nothing. Each `data-tour` name a step uses is in
// the app's source (as written, or a `prefix:${…}` the source fills in, with a part that exists), each `{param:x.key}`
// names the library's, and the practice look is made from modules the library has and saves as a look. tour.spec.js
// plays the path in the browser.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, test } from 'vitest';

import { compileModule } from '../core/pattern-core.ts';
import { type Recipe, practiceLook } from '../public/js/ui/tour/practice.ts';
import { PATH } from '../public/js/ui/tour/path.ts';
import type { Ctx, Step } from '../public/js/ui/tour/types.ts';
import { tourName, type TourView } from '../public/js/ui/tour/view.ts';
import { LookCreate } from '../shared/schemas/api.ts';
import { LibraryEntry, type ModuleEntry, type PresetEntry, type Rig } from '../shared/schemas/rig.ts';
import { libraryIndex, withCode } from './fixtures/patterns.js';

const root = new URL('..', import.meta.url).pathname, read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const rig = JSON.parse(read('public/data/rig.json')) as Rig;
const library = (libraryIndex() as unknown[]).map((e) => withCode(LibraryEntry.parse(e))) as
  (ModuleEntry | PresetEntry)[];
const modules = new Map(library.filter((e): e is ModuleEntry => e.kind !== 'preset').map((e) => [e.name, e]));
const presets = new Map(library.filter((e): e is PresetEntry => e.kind === 'preset').map((e) => [e.name, e]));
const paramsOf = (name: string) => compileModule(modules.get(name)!.code, modules.get(name)!.kind).params;

const ui = (dir: string): string[] => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((f) =>
  (f.isDirectory() ? ui(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [read(`${dir}/${f.name}`)] : []));
const source = ui('public/js/ui').join('\n');
/** The names the source writes out (`data-tour="x"`, `tour="x"`) and the prefixes it fills in (`` `x:${…}` ``). */
const written = new Set([...source.matchAll(/(?:data-tour|tour)="([^"]+)"/g)].flatMap((m) => m[1].split(' ')));
const filled = new Set([...source.matchAll(/(?:data-tour|tour)=\{(?:[\w.]+ && )?`([a-z-]+:)\$\{/g)].map((m) => m[1]));

const recipes = new Map(readdirSync(path.join(root, 'public/data/tutorial')).map((f) =>
  [f.replace(/\.json$/, ''), JSON.parse(read(`public/data/tutorial/${f}`)) as Recipe]));
type Made = { title: string; modules: { ref?: string }[] };
const id = new URLSearchParams(PATH.start.split('?')[1]).get('tour')!;
const routes = [...read('public/js/ui/app.tsx').matchAll(/\['(\/[a-z]*)'/g)].map((m) => m[1]);
const docks = /DOCKS: Dock\[\] = \[([^\]]+)\]/.exec(source)![1].match(/[a-z]+/g)!;

/** Every name a step can point at: its list, or what its function gives with no Studio and on the path's look. */
function anchors(s: Step, layers: Made[]) {
  if (Array.isArray(s.anchor)) return s.anchor;
  const none = { value: null }, v = { layers: { value: layers, peek: () => layers }, selected: none, module: none,
    params: { value: {} } };
  const at = (x: TourView | null): Ctx => ({ v: x });
  return [...s.anchor(at(null)), ...s.anchor(at(v as unknown as TourView))];
}

/** Why a name a step points at is not in the app, or null. */
function missing(name: string, layers: string[], kinds: string[]) {
  const [prefix, part] = name.includes(':') ? [name.slice(0, name.indexOf(':') + 1), name.slice(name.indexOf(':') + 1)]
    : [name, ''];
  if (!part) {
    if (written.has(name)) return null;
    // the layer pane's icons are named by their labels, tourName'd
    return source.includes('data-tour={tourName(label)}') && new RegExp(`icon\\('${name.replace(/-/g, ' ')}'`, 'i')
      .test(source) ? null : `no data-tour="${name}" in public/js/ui`;
  }
  if (!filled.has(prefix)) return `no data-tour={\`${prefix}\${…}\`} in public/js/ui`;
  const ok: Record<string, (p: string) => boolean> = {
    'nav:': (p) => routes.includes(`/${p}`), 'view:': (p) => p === 'fit' || p in (rig.views ?? {}),
    'dock:': (p) => docks.includes(p),
    'shelf-tab:': (p) => kinds.includes(p), 'shelf:': (p) => modules.has(p) || presets.has(p),
    'module:': (p) => modules.has(p), 'module-on:': (p) => modules.has(p), 'module-grip:': (p) => modules.has(p),
    'group:': (p) => rig.groups.some((g) => g.id === p),
    'param:': (p) => [...modules.keys()].some((m) => p in paramsOf(m)),
    'layer:': (p) => layers.includes(p), 'mute:': (p) => layers.includes(p), 'solo:': (p) => layers.includes(p),
    'blend:': (p) => layers.includes(p), 'level:': (p) => layers.includes(p),
    'layer-grip:': (p) => layers.includes(p), 'lane:': (p) => /^\w+$/.test(p),
  };
  if (!ok[prefix]) return `no check for ${prefix} names: add one here`;
  return ok[prefix](part) ? null : `${prefix} has nothing called "${part}"`;
}

describe('the tutorial matches the app', () => {
  test(`${PATH.title}: every control and name a step uses exists`, () => {
    const made = practiceLook(recipes.get(id)!, library, rig)!.layers as Made[];
    const layers = made.map((l) => tourName(l.title));
    const kinds = [...new Set(library.map((e) => e.kind || 'source'))];
    for (const s of PATH.steps) {
      for (const a of anchors(s, made)) assert.equal(missing(a, layers, kinds), null, `${s.id}: ${a}`);
      for (const [, name, key] of s.text.matchAll(/\{param:([a-z0-9-]+)\.(\w+)\}/g)) {
        assert.ok(modules.has(name) && paramsOf(name)[key]?.label, `${s.id}: {param:${name}.${key}}: no such label`);
      }
    }
    assert.ok(routes.includes(PATH.start.split('?')[0]), `starts at ${PATH.start}`);
    assert.equal(new Set(PATH.steps.map((s) => s.id)).size, PATH.steps.length, 'step ids are unique');
  });

  test('its practice look is the one there is, made from the library, and saves as a look', () => {
    assert.deepEqual([...recipes.keys()], [id]);
    const look = practiceLook(recipes.get(id)!, library, rig);
    assert.ok(look, 'a module or palette it names is not in the library');
    const saved = LookCreate.safeParse(look);
    assert.ok(saved.success, saved.error?.message);
    assert.equal(look.id, undefined, 'never one of the person\'s looks');
  });
});
