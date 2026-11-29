// The render box's own files as one digest, part of each bake's renderKey: frames from another box are not reused.
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { bundle } from './core-script.ts';
import { sha256 } from './hash.ts';
import type { RenderBox } from './render-box.ts';

/** The box's inputs as one digest (its script, renderer, core, LED map and Node), re-read on change. */
export function boxDigester(config: Partial<RenderBox['config']> | undefined) {
  let memo: { sig: string | null, digest: string, core: string[] } = { sig: null, digest: '', core: [] };
  const statSig = (f: string) => fs.stat(f).then((st) => `${st.size}:${st.mtimeMs}`, () => '-');
  const signature = async (files: string[]) => (await Promise.all(files.map(async (f) => `${f}=${await statSig(f)}`)))
    .join('|');
  return async () => {
    if (!config?.script || !config.files || !config.coreFile) return '';
    const own = [config.script, ...Object.values(config.files)];
    const sig = await signature([...own, config.coreFile, ...memo.core]);
    if (sig === memo.sig) return memo.digest;
    const parts: (string | Uint8Array)[] = [`${process.version}\0`];
    for (const f of own) parts.push(`${path.basename(f)}\0`, await fs.readFile(f), '\0');
    const core = bundle(config.coreFile);
    memo = { sig: null, digest: sha256(...parts, core.text), core: core.files };
    memo.sig = await signature([...own, config.coreFile, ...memo.core]);
    return memo.digest;
  };
}
