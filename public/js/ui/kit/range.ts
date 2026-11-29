// A number's range: the decimals its step shows, snapping to the step, and a drag across a field.

export type Range = { min: number; max: number; step: number; soft?: [number, number] };
/** The range a drag spans: soft, else min..max. */
export const dragRange = (r: Range): Range => r.soft ? { ...r, min: r.soft[0], max: r.soft[1] } : r;
/** The decimals a step shows (0.05 → 2, at most 4). */
export function decimals(step: number) {
  const [m, e] = String(step).split('e-');
  return Math.min(4, e ? Number(e) : (m.split('.')[1] || '').length);
}
/** The decimals v needs beside its step's (0.003 at step 0.01 → 3, at most 6), so a fine value shows as typed. */
export function places(v: number, step: number) {
  let d = decimals(step);
  while (d < 6 && Math.abs(Number(v.toFixed(d)) - v) > 1e-9) d++;
  return d;
}
/** v to a thousandth of a span (0..0.05: 0.00005), so a small range reads as finely as 0..1. */
export const onSpan = (v: number, span: number) => Number(v.toFixed(Math.max(0, 3 - Math.floor(Math.log10(span)))));
/** v on the step's grid from min, held to min..max. */
export const snap = (v: number, { min, max, step }: Range) =>
  Math.min(max, Math.max(min, Number((min + Math.round((v - min) / step) * step).toPrecision(12))));
/** v as typed, held to min..max; a whole step (a count) keeps it whole. */
export const exact = (v: number, { min, max, step }: Range) =>
  Math.min(max, Math.max(min, Number.isInteger(step) ? Math.round(v) : Number(v.toPrecision(12))));
/** From v, a drag of dx px across a field w px wide: its width spans the range on the step's grid (`fine`: a tenth
 * of that, on a grid a tenth of the step from v, so it reaches between the steps). */
export function scrubTo(v: number, dx: number, w: number, r: Range, fine = false) {
  if (r.soft) v = Math.min(r.soft[1], Math.max(r.soft[0], v));
  r = dragRange(r);
  const to = v + (dx / Math.max(1, w)) * (r.max - r.min) * (fine ? 0.1 : 1);
  return fine ? exact(v + Math.round((to - v) / (r.step / 10)) * (r.step / 10), r) : snap(to, r);
}
