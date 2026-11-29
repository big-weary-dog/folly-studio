// The tutorial's overlay: a step's card, in the window's bottom right corner, and the ring round its control. The page
// around them dims but stays usable, and the preview stays clear: the card is a non-modal dialog, and focus stays where
// the person is working.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { cx, humanize } from '../kit/format.ts';
import { type Box, byName, follow, moved, pick, visible } from './anchors.ts';
import { close, ctx, next, open, PAUSE, step } from './engine.ts';
import { PATH } from './path.ts';
import { PAD, shade } from './shade.ts';
import type { Ctx } from './types.ts';

/** A step's text with the library's labels in place of its `{param:x.key}`. */
function fill(text: string, c: Ctx) {
  return text.replace(/\{param:([a-z0-9-]+)\.([a-zA-Z0-9_]+)\}/g, (_, name: string, key: string) =>
    c.v?.label(name, key) ?? humanize(key));
}

export const Overlay = () => (open.value ? <StepCard /> : null);

/** How long (ms) a new control is kept in view as what it sits in fills in. */
const SETTLE = 2000;

function StepCard() {
  const o = open.value!, s = step.value!, c = ctx.value;
  const names = typeof s.anchor === 'function' ? s.anchor(c) : s.anchor;
  const want = pick(names), [el, setEl] = useState(want), was = useRef(o.i);
  useLayoutEffect(() => {   // the next control in the same step: the ring stays a moment on the one just used
    const stepped = was.current !== o.i;
    was.current = o.i;
    if (want === el) return undefined;
    if (stepped || !el || !visible(el)) { setEl(want); return undefined; }
    const t = setTimeout(() => setEl(want), PAUSE);
    return () => clearTimeout(t);
  }, [want, el, o.i]);
  const [box, setBox] = useState<Box | null>(null), [lost, setLost] = useState(false);
  const [slide, setSlide] = useState(false), since = useRef(0);
  useLayoutEffect(() => {   // a new control: scrolled into view (in whatever panel scrolls) before the ring lands
    if (!el) { setBox(null); return undefined; }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    since.current = performance.now();
    setSlide(true);
    const t = setTimeout(() => setSlide(false), 250), unfollow = follow(el, setBox);
    return () => { clearTimeout(t); unfollow(); };
  }, [el]);
  const pvEl = byName('preview'), pv = visible(pvEl) ? pvEl : null, [pvBox, setPvBox] = useState<Box | null>(null);
  useLayoutEffect(() => (pv ? follow(pv, setPvBox) : setPvBox(null)), [pv]);
  // What the control sits in (a module and its settings, a ∿ drawer, a lane): a second box, left clear, quieter.
  const inEl = el?.parentElement?.closest<HTMLElement>('[data-tour-area]') ?? null, wrap = visible(inEl) ? inEl : null;
  const [wrapBox, setWrapBox] = useState<Box | null>(null);
  useLayoutEffect(() => (wrap ? follow(wrap, setWrapBox) : setWrapBox(null)), [wrap]);
  useLayoutEffect(() => {   // the page changed: they may have moved, a new control while the page settles back in view
    if (el && performance.now() - since.current < SETTLE) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (el) setBox((b) => moved(el, b));
    if (pv) setPvBox((b) => moved(pv, b));
    if (wrap) setWrapBox((b) => moved(wrap, b));
  }, [c]);
  useEffect(() => {   // a control still missing after 4 s: say so, and offer Skip
    setLost(false);
    if (el) return undefined;
    const t = setTimeout(() => setLost(true), 4000);
    return () => clearTimeout(t);
  }, [el, o.i]);
  const area = box && wrap && wrapBox;
  // Keyed, so a new ring is drawn on its control, never slid in from the corner; from step to step it slides between
  // controls, and otherwise moves with its control as the page scrolls.
  return <>
    <div class={cx('tour-shade', !box && 'soft')} style={{ clipPath: shade(box, pvBox, area || null) }} />
    {area && <div class="tour-area" style={{ left: `${area.x - PAD}px`, top: `${area.y - PAD}px`,
      width: `${area.w + 2 * PAD}px`, height: `${area.h + 2 * PAD}px` }} />}
    {box && <div key="ring" class={cx('tour-ring', o.done && 'done', slide && 'slide')}
      style={{ left: `${box.x - PAD}px`, top: `${box.y - PAD}px`, width: `${box.w + 2 * PAD}px`,
        height: `${box.h + 2 * PAD}px` }} />}
    <section class={cx('tour-card', o.done && 'done')} role="dialog" aria-labelledby="tour-title" aria-label="Tutorial">
      <header class="tour-head"><span class="tour-count">{PATH.title}</span>
        <button type="button" class="icon-btn tour-x" aria-label="Close the tutorial" onClick={close}>×</button>
      </header>
      <h2 id="tour-title">{s.title}</h2>
      <p>{fill(s.text, c)}</p>
      {lost && <p class="tour-note">Cannot see it? It may be in a folded panel or another tab.</p>}
      <p class="sr-only" role="status">{o.done ? 'Done.' : ''}</p>
      <div class="tour-actions">
        {!o.done && <button type="button" class="btn small ghost" onClick={next}>Skip step</button>}
        <button type="button" class="btn small primary" disabled={!o.done} onClick={next}>
          {o.i + 1 === PATH.steps.length ? 'Finish' : 'Next'}</button></div>
    </section>
  </>;
}
