// The server's one content hash. The render box keeps its own (render-box/renderer.ts runs in the box).
import { createHash } from 'node:crypto';

/** The SHA-256 of `parts` one after another, as hex. */
export function sha256(...parts: (string | Uint8Array)[]) {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex');
}
