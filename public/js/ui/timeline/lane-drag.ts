// A timeline lane of points over the look (automation; modulators draw on the same scale): a value's height on the
// lane, the point a pointer is at, and dragging points in, along and out.
import { MAX_POINTS } from '../../../../core/globals.ts';
import type { TimelineState } from './state.ts';

export type Point = [number, number];
type Lane = { svg: SVGSVGElement | null; h: number; pad: number };

/** How far down a lane `h` px tall, `pad` px clear above and below, a value `k` of 0..1 sits. */
export const laneY = (k: number, h: number, pad: number) => pad + (1 - k) * (h - 2 * pad);

/** Pointer → [t, k] on the lane: t snapped like clips, within the look; k 0..1 up the lane. */
export function laneAt(e: PointerEvent, { svg, h, pad }: Lane, tl: TimelineState): Point {
  const box = (svg as SVGSVGElement).getBoundingClientRect(), step = tl.step();
  let t = Math.max(0, Math.min(tl.duration.peek(), (e.clientX - box.left) / tl.pps.peek()));
  if (step) t = Math.round(t / step) * step;
  return [Math.round(t * 1000) / 1000, Math.max(0, Math.min(1, 1 - (e.clientY - box.top - pad) / (h - 2 * pad)))];
}

/** A lane's press, move and release: a press on a dot (`data-i`) grabs it, elsewhere adds one where `at` says; a
 * grabbed point keeps off another's time. `drag` holds the point across renders. */
export function pointDrag(drag: { current: Point | null }, svg: () => SVGSVGElement | null,
  at: (e: PointerEvent) => Point, get: () => Point[], set: (pts: Point[]) => void) {
  const sorted = (list: Point[]) => list.sort((a, b) => a[0] - b[0]);
  return {
    down(e: PointerEvent) {
      if (e.button !== 0 || e.detail > 1) return;
      const i = (e.target as SVGElement).dataset?.i, now = get();
      let point = i !== undefined ? now[Number(i)] : null;
      if (!point) {
        const p = at(e);
        if (now.length >= MAX_POINTS || now.some((q) => q[0] === p[0])) return;
        point = p;
        set(sorted([...now, p]));
      }
      drag.current = point;
      svg()?.setPointerCapture(e.pointerId);
    },
    move(e: PointerEvent) {
      const was = drag.current;
      if (!was) return;
      const now = get(), [t, v] = at(e), p: Point = [now.some((q) => q !== was && q[0] === t) ? was[0] : t, v];
      drag.current = p;
      set(sorted(now.map((q) => (q === was ? p : q))));
    },
    up() { drag.current = null; },
  };
}
