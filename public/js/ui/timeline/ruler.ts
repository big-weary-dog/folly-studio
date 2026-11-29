// The timeline's ruler, drawn on a canvas: ticks and times, the beats when they are far enough apart, and the end.
import { clock, MAX_DURATION, rulerStep } from './model.ts';

const RULER_H = 16;
export type RulerColors = { tick: string; text: string; end: string; beat: string };

/** The ruler's colours, from the theme on `el`. */
export function rulerColors(el: Element): RulerColors {
  const cs = getComputedStyle(el), v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
  return { tick: v('--tl-tick', '#4d4258'), text: v('--text-3', '#a3949f'), end: v('--amber', '#f4b04f'),
    beat: v('--cobalt-t', '#9bb6ff') };
}

/** Draw the `w` px from `x0` at `p` px a second, with beats at `bpm` and the end at `duration`. */
export function drawRuler(cv: HTMLCanvasElement, colors: RulerColors, x0: number, w: number, p: number,
  bpm: number | null | undefined, duration: number) {
  const ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!ctx || w <= 1) return;
  if (cv.width !== Math.round(w * dpr)) Object.assign(cv, { width: Math.round(w * dpr), height: RULER_H * dpr });
  cv.style.width = `${w}px`;
  const end = Math.min(MAX_DURATION, (x0 + w) / p);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, RULER_H);
  ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
  ctx.textBaseline = 'top';
  const minor = rulerStep(p) / 4;
  for (let k = Math.floor(x0 / p / minor); k * minor <= end; k++) {
    const x = Math.round(k * minor * p - x0);
    ctx.fillStyle = colors.tick;
    ctx.fillRect(x, k % 4 ? 12 : 8, 1, RULER_H);
    if (k % 4 === 0) { ctx.fillStyle = colors.text; ctx.fillText(clock(k * minor), x + 3, 1); }
  }
  const beat = bpm ? 60 / bpm : 0;
  if (beat && beat * p >= 6) {
    ctx.fillStyle = colors.beat;
    for (let k = Math.ceil(x0 / p / beat); k * beat <= end; k++) {
      ctx.fillRect(Math.round(k * beat * p - x0), 14, 1, 2);
    }
  }
  ctx.fillStyle = colors.end;
  ctx.fillRect(Math.round(duration * p - x0) - 1, 0, 2, RULER_H);
}
