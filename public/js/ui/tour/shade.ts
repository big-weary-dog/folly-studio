// The shade round a step. The preview is what most steps change, so the shade leaves it clear.
import type { Box } from './anchors.ts';

export const PAD = 6;

const overlap = (a: Box, b: Box | null) => (b ? Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) : 0);
/** The ring round a control's box. */
const grow = (b: Box) => ({ x: b.x - PAD, y: b.y - PAD, w: b.w + 2 * PAD, h: b.h + 2 * PAD });

/** The shade's clip: the whole window but the preview and the ring (with what it sits in, `area`), as holes (a ring
 * on the preview is in its hole; holes that overlap would cancel out). */
export function shade(ring: Box | null, preview: Box | null, area: Box | null = null) {
  const rect = (b: Box) => `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}Z`;
  let r = ring && grow(ring);
  if (r && area) {   // one hole round both
    const a = grow(area), x = Math.min(a.x, r.x), y = Math.min(a.y, r.y);
    const both = { x, y, w: Math.max(a.x + a.w, r.x + r.w) - x, h: Math.max(a.y + a.h, r.y + r.h) - y };
    if (!overlap(both, preview)) r = both;
  }
  const holes = [preview, r && !overlap(r, preview) ? r : null].filter((b): b is Box => !!b).map(rect).join('');
  return `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z${holes}")`;
}
