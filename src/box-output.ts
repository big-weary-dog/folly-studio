// What a box hands back, as untrusted data (SPEC "Baked frames"): files read with care, and its report cut to
// small plain data (kept only as `boxStats`, labelled untrusted); frames-check.ts judges its frames. Nothing here
// runs look code.

import { constants as FS, promises as fs } from 'node:fs';
import path from 'node:path';

import type { Bake } from '../shared/schemas/api.ts';
import { CONTROL } from './frames.ts';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** An error whose `reason` is safe to show to people; `status`, its HTTP status (503 when unset). */
export class BakeError extends Error {
  name = 'BakeError'; reason: string; status?: number; boxStats?: Bake['boxStats'];
  constructor(reason: string, { detail, status, boxStats }: { detail?: string, status?: number,
    boxStats?: Bake['boxStats'] } = {}) {
    super(detail ? `${reason} (${detail})` : reason);
    this.reason = reason;
    Object.assign(this, { status, boxStats });
  }
}

/** A file a box wrote, as untrusted bytes: a regular file directly in `within`, no symlink or hard link,
 * at most maxBytes. Throws BakeError. */
export async function readUntrusted(file: string, { maxBytes, within }: { maxBytes: number, within?: string }) {
  const name = path.basename(file);
  if (within) {
    const dir = await fs.realpath(path.dirname(file)).catch(() => null);
    if (!dir) throw new BakeError(`${name} is missing`);
    if (dir !== path.resolve(within)) throw new BakeError(`${name} is not inside the box's folder`);
  }
  let fh;
  try {
    fh = await fs.open(file, FS.O_RDONLY | FS.O_NOFOLLOW | FS.O_NONBLOCK);
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    const why: Record<string, string> = { ENOENT: 'is missing', ELOOP: 'is a symlink' };
    throw new BakeError(`${name} ${why[code!] || 'cannot be opened'}`, { detail: code });
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new BakeError(`${name} is not a regular file`);
    if (st.nlink !== 1) throw new BakeError(`${name} is hard-linked`);
    if (st.size > maxBytes) throw new BakeError(`${name} is ${st.size} bytes, over the ${maxBytes}-byte limit`);
    const buf = Buffer.alloc(st.size);
    let at = 0;
    while (at < st.size) {
      const { bytesRead } = await fh.read(buf, at, st.size - at, at);
      if (!bytesRead) break;
      at += bytesRead;
    }
    if (at !== st.size) throw new BakeError(`${name} changed while it was read`);
    return buf;
  } finally {
    await fh.close();
  }
}

/** A box's own report, cut down to small plain data (depth 4, 32 entries, 200-char strings, 4 kB). */
export function cleanBoxStats(value: unknown): NonNullable<Bake['boxStats']> {
  const clean = (v: unknown, depth: number): unknown => {
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') return v.replace(CONTROL, ' ').slice(0, 200);
    if (depth >= 4 || typeof v !== 'object') return null;
    if (Array.isArray(v)) return v.slice(0, 32).map((x) => clean(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v).slice(0, 32)) {
      if (k.length <= 64 && !BAD_KEYS.has(k)) out[k.replace(CONTROL, ' ')] = clean(x, depth + 1);
    }
    return out;
  };
  const reported = clean(value, 0);
  return { untrusted: true, reported: JSON.stringify(reported).length <= 4096 ? reported : { truncated: true } };
}
