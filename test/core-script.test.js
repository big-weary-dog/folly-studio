// The core as the render box takes it, from its source with no build (src/core-script.ts): one script for its realm.
// TypeScript modules work as well: their types are stripped as Node strips them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { test } from 'vitest';

import { bundle } from '../src/core-script.ts';
import { tmpDir } from './fixtures/tmp.js';

const CORE = fileURLToPath(new URL('../core/pattern-core.ts', import.meta.url));
const tmp = tmpDir('studio-core-script');
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp, rel), text);
};

test('the core as one script: its modules, dependencies first, with no relative imports left', () => {
  const { text, files } = bundle(CORE);
  assert.equal(files.at(-1), CORE);
  assert.ok(files.some((f) => f.endsWith(path.join('core', 'maths.ts'))));
  assert.ok(!files.some((f) => f.includes(`${path.sep}shared${path.sep}`)), 'type-only imports name no module');
  assert.ok(!/^(?:import|export)\b[^;]*\bfrom\s*'\./m.test(text));
  const script = text.replace(/^export\s+(?=(?:const|let|var|function|class|async)\b)/gm, '');
  const ctx = vm.createContext({});
  vm.runInContext(`${script}\nglobalThis.out = typeof renderFrame + typeof prepareScene;`, ctx);
  assert.equal(ctx.out, 'functionfunction');
});

test('the core has no import cycle: each module runs after all it imports, in the script as in Node', () => {
  const dir = path.dirname(CORE), FROM = /^(?:import|export)(?!\s+type\b)\b[^;]*?\bfrom\s*'\.\/([^']+)'/gm;
  const imports = (f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(FROM)].map((m) => m[1]);
  const done = new Set(), trail = [];
  const visit = (f) => {
    assert.ok(!trail.includes(f), `a cycle: ${[...trail.slice(trail.indexOf(f)), f].join(' → ')}`);
    if (done.has(f)) return;
    trail.push(f);
    for (const g of imports(f)) visit(g);
    trail.pop();
    done.add(f);
  };
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.ts'))) visit(f);
});

test('TypeScript modules: types stripped for the realm', () => {
  write('ts/lib/maths.ts', 'export type N = number;\nexport const twice = (n: N): N => n * 2;\n');
  write('ts/entry.ts', "import { twice } from './lib/maths.ts';\nexport const four: number = twice(2);\n");
  const { text, files } = bundle(path.join(tmp, 'ts/entry.ts'));
  assert.equal(files.length, 2);
  assert.ok(!/: N|type N/.test(text), text);
  const ctx = vm.createContext({});
  vm.runInContext(`${text.replace(/^export\s+/gm, '')}\nglobalThis.out = four;`, ctx);
  assert.equal(ctx.out, 4);
});
