// Loaders for the library and the rig: synchronous, re-read only when their files change, so `npm run dev` edits
// are live. The server's one reader of the library: the code gate and the look views read it here.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import {
  LibraryEntry, type LibraryEntry as LibraryEntryType, Rig, type Rig as RigType, type RigGroup,
} from '../shared/schemas/rig.ts';
import { problem } from '../shared/schemas/look.ts';
import type { Log } from './log.ts';
import { rigFileOf } from './rig-choice.ts';
import { DEFAULT_PUBLIC_DIR } from './static.ts';

const statSig = (file: string) => {
  try { const st = statSync(file); return st.isFile() ? `${st.size}:${st.mtimeMs}` : '-'; } catch { return '-'; }
};
function readJson(file: string, log: Log) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException;
    if (code !== 'ENOENT') log.warn?.(`static: cannot read ${file}: ${message}`);
    return null;
  }
}

/** fn(), recomputed only when the stats of files() change: the same value until then, so callers only read it. */
function memo<T>(files: () => string[], fn: () => T) {
  let sig: string | null = null, value: T;
  return (): T => {
    const s = files().map(statSig).join('|');
    if (s !== sig) [sig, value] = [s, fn()];
    return value;
  };
}

// The library's index.json, bad and duplicate names dropped.
const Index = z.array(z.unknown()).catch([]).transform((list) => {
  const seen = new Set<string>();
  return list.flatMap((e) => LibraryEntry.safeParse(e).data ?? []).filter((e) => !seen.has(e.name) && seen.add(e.name));
});

// createLoaders(publicDir) → { loadLibrary() → [{ name, title, summary, tags, kind, category, code, … }] (a preset:
//   its layers, code ''; one that names a module the library lacks is dropped; frozen, the same array until a file
//   changes),
//   loadRig() → `rigFile` (default: the Folly's) as SPEC "Rig" has it (null until it exists), loadGroups() → its
//   `groups`,
//   version() → a string that changes when any of their files does }
export function createLoaders(publicDir = DEFAULT_PUBLIC_DIR, { log, rigFile = rigFileOf(publicDir, 'folly') }:
  { log: Log, rigFile?: string }) {
  const libDir = path.join(publicDir, 'patterns');
  const indexFile = path.join(libDir, 'index.json');
  const index = memo(() => [indexFile], () => Index.parse(readJson(indexFile, log)));
  const codeFile = (e: { name: string }) => path.join(libDir, `${e.name}.js`);
  const codeFiles = () => index().filter((e) => e.kind !== 'preset').map(codeFile);
  const loadLibrary = memo(() => [indexFile, ...codeFiles()], () => {
    const modules = index().flatMap((e) => {
      if (e.kind === 'preset') return [];
      try { return [{ ...e, code: readFileSync(codeFile(e), 'utf8') }]; } catch { return []; } // listed, no file
    });
    const known = new Set(modules.map((e) => e.name));
    const presets = index().flatMap((e) => {
      if (e.kind !== 'preset') return [];
      const lost = e.layers.flatMap((l) => l.modules).find((m) => !known.has(m.ref));
      if (lost) log.warn?.(`static: preset ${e.name} names ${lost.ref}, which the library lacks; dropped`);
      return lost ? [] : [{ ...e, code: '' }];
    });
    return Object.freeze([...modules, ...presets].map((e) => Object.freeze(e))) as readonly LibraryEntryType[];
  });
  const rig = memo(() => [rigFile], () => {
    const json = readJson(rigFile, log);
    const rig = json && Rig.safeParse(json);
    if (rig && !rig.success) log.warn?.(`static: ${rigFile} is not a rig (SPEC "Rig"): ${problem(rig.error)}`);
    return rig?.success ? json as RigType : null;
  });
  const loadRig = () => structuredClone(rig());     // a copy: its callers may change it
  const loadGroups = (): RigGroup[] => loadRig()?.groups ?? [];
  const version = () => [indexFile, rigFile, ...codeFiles()].map(statSig).join('|');
  return { loadLibrary, loadRig, loadGroups, version };
}
