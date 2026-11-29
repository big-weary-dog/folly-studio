// The timeline (SPEC "Timeline"): a row per layer, top first, clips on a ruler, a playhead (all that moves per
// frame, through a ref), then the modulators' lanes and the automation's. Wide: dragged in the dock
// (timeline/input.ts); phones: strips and the clip's numbers.
import '../../../css/timeline.css';

import { computed, effect, useSignalEffect } from '@preact/signals';
import type { RefObject as Ref } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import type { Layer } from '../studio/model.ts';
import { cx } from '../kit/format.ts';
import { useLazy } from '../kit/lazy.ts';
import type { Preview } from '../studio/preview.ts';
import type { Studio } from '../studio/store.ts';
import { attachInput } from './input.ts';
import { clock, rulerStep, shownFades } from './model.ts';
import { drawRuler, rulerColors, type RulerColors } from './ruler.ts';
import type { TimelineState } from './state.ts';

export function Timeline({ st, pv, tl }: { st: Studio; pv: Preview; tl: TimelineState }) {
  const scroll = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const layers = st.look.value.layers, bpm = st.look.value.bpm;
  const pps = tl.pps.value, d = tl.duration.value, beatPx = bpm ? (60 / bpm) * pps : 0;

  useEffect(() => {
    const sc = scroll.current as HTMLDivElement;
    tl.setScroller(sc);
    const ro = new ResizeObserver(() => {
      if (sc.clientWidth) tl.viewW.value = Math.max(1, sc.clientWidth - tl.namesW);
    });
    ro.observe(sc);
    const detach = attachInput(sc, tl);
    return () => { ro.disconnect(); detach(); };
  }, []);
  usePlayhead(st, pv, tl, scroll, canvas, head);
  useSignalEffect(() => {    // a clip selected on another layer is let go
    const s = tl.sel.value;
    if (s && s.id !== st.selectedId.value) tl.sel.value = null;
  });

  const vars = { '--tl-names': `${tl.namesW}px`, '--tl-w': `${tl.contentW.value}px`, '--tl-dur': `${d * pps}px`,
    '--tl-grid': `${beatPx >= 6 ? beatPx : rulerStep(pps) * pps}px` };
  return (
    <div class={cx('tl', beatPx >= 6 && 'beats', !layers.length && 'tl-empty', tl.drag.value && 'dragging')}
      style={vars}>
      <div class="tl-scroll" ref={scroll} tabindex={-1} role="group" aria-label={'Timeline, top layer first. On a '
        + 'selected clip, arrows move it, Shift+arrows change its length and Delete removes it.'}>
        <div class="tl-inner">
          <div class="tl-head-row"><div class="tl-corner">Layers</div>
            <div class="tl-ruler" title="Click or drag to move the playhead">
              <canvas class="tl-ruler-canvas" ref={canvas} aria-hidden="true" /></div></div>
          <div class="tl-rows">{[...layers].reverse().map((l) => <Row key={l.id} l={l} st={st} tl={tl} />)}</div>
          <Modulators st={st} tl={tl} />
          <Automation st={st} tl={tl} />
          <div class="tl-playhead" ref={head} aria-hidden="true" />
        </div>
      </div>
    </div>);
}

/** The ruler and the playhead follow the scroll and the zoom, and the playhead the clock, with no re-render. */
function usePlayhead(st: Studio, pv: Preview, tl: TimelineState, scroll: Ref<HTMLDivElement | null>,
  canvas: Ref<HTMLCanvasElement | null>, head: Ref<HTMLDivElement | null>) {
  useEffect(() => {
    const sc = scroll.current as HTMLDivElement;
    let px = -1, colors: RulerColors | null = null;
    function placeHead() {
      const h = head.current, x = sc.scrollLeft, w = tl.viewW.peek();
      if (!h) return;
      const away = px < x - 1 || px > x + w;
      if (h.hidden !== away) h.hidden = away;
      h.style.transform = `translateX(${px}px)`;
    }
    const ruler = () => {
      const cv = canvas.current;
      if (cv) drawRuler(cv, colors ??= rulerColors(sc), sc.scrollLeft, tl.viewW.peek(), tl.pps.peek(),
        st.look.peek().bpm, tl.duration.peek());
    };
    const onScroll = () => { ruler(); placeHead(); };
    sc.addEventListener('scroll', onScroll, { passive: true });
    const offFrame = pv.onFrame((t, playing) => {
      const p = Math.round(t * tl.pps.peek());
      if (p === px) return;
      px = p;
      const x = sc.scrollLeft, w = tl.viewW.peek();
      if (playing && (p > x + w - 6 || p < x) && !tl.drag.peek()) {
        sc.scrollLeft = Math.max(0, p - 16);       // its scroll event redraws the ruler
      }
      placeHead();
    });
    // Geometry changes (zoom, size, length, tempo) redraw the ruler and place the playhead.
    const geometry = computed(() => [tl.pps.value, tl.viewW.value, tl.duration.value, st.look.value.bpm].join());
    const stopGeometry = effect(() => {
      void geometry.value;
      px = Math.round(st.clock.t * tl.pps.peek());
      ruler();
      placeHead();
    });
    return () => { sc.removeEventListener('scroll', onScroll); offFrame(); stopGeometry(); };
  }, []);
}

function Row({ l, st, tl }: { l: Layer; st: Studio; tl: TimelineState }) {
  const clips = tl.clipsOf(l), pps = tl.pps.value, title = l.title || 'Layer', s = tl.sel.value;
  const selIndex = s?.id === l.id ? s.index : -1, d = tl.duration.value;
  return (
    <div class={cx('tl-row', l.id === st.selectedId.value && 'selected')} data-id={l.id} data-blend={l.blend || 'add'}>
      <button type="button" class="tl-name" onClick={() => st.select(l.id)}>{title}</button>
      <div class="tl-lane">
        <div class="tl-always" hidden={clips.length > 0}>
          <span>Always on · double-click to place a clip</span></div>
        {clips.map((c, i) => {
          const [fi, fo] = shownFades(c);     // as they play: a short clip squeezes long fades
          const when = `${clock(c.start)} to ${clock(c.end)}`;
          const fades = c.fadeIn || c.fadeOut ? `, fading in ${c.fadeIn} s and out ${c.fadeOut} s` : '';
          return (
            <div key={i} class={cx('tl-clip', i === selIndex && 'selected', c.start >= d && 'past-end')} tabindex={0}
              role="button" data-i={i} title={when + fades}
              aria-label={`${title}, clip ${i + 1} of ${clips.length}: ${when}${fades}`}
              style={{ left: `${c.start * pps}px`, width: `${Math.max(2, (c.end - c.start) * pps)}px`,
                '--fi': `${fi * pps}px`, '--fo': `${fo * pps}px` }}
              onFocus={() => { if (selIndex !== i) tl.selectClip(l.id, i); }}>
              <span class="tl-ramp tl-ramp-in" /><span class="tl-ramp tl-ramp-out" />
              <span class="tl-fh tl-fh-in" title="Drag to fade in" />
              <span class="tl-fh tl-fh-out" title="Drag to fade out" />
            </div>);
        })}
      </div>
    </div>);
}

// Modulator lanes (timeline/mods.tsx) load once a look has a modulator.
function Modulators({ st, tl }: { st: Studio; tl: TimelineState }) {
  const has = Object.values(st.look.value.globals?.macros ?? {}).some((m) => m.mod);
  const mod = useLazy(() => import('./mods.tsx'), has);
  return mod && has ? <mod.ModLanes st={st} tl={tl} /> : null;
}

// Automation lanes (timeline/auto.tsx) load once a look has some or asks for some.
function Automation({ st, tl }: { st: Studio; tl: TimelineState }) {
  const [asked, setAsked] = useState(false);
  const mod = useLazy(() => import('./auto.tsx'), asked || !!st.look.value.automation);
  if (mod) return <mod.AutoLanes st={st} tl={tl} focus={asked} />;
  return (
    <div class="tl-auto-head"><div class="tl-corner tl-auto-corner">Automation</div>
      <div class="tl-auto-tools"><button type="button" class="btn small" onClick={() => setAsked(true)}
        data-tour="automate">+ Automate…</button></div></div>);
}
