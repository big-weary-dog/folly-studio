// Library pickers (spec/studio "Composition"). Audition and Add share insertion; closing restores the look and view.
// Tabs are remembered for the session.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { Module } from '../../../../shared/schemas/look.ts';
import type { LibraryEntry } from '../../../../shared/schemas/rig.ts';
import { humanize } from '../kit/format.ts';
import { persisted } from '../kit/prefs.ts';
import { openDialog } from '../kit/dialog.tsx';
import type { Extra } from '../../sandbox-protocol.ts';
import { isPreset, moduleFromLibrary, type Layer, withPresetGlobals } from '../studio/model.ts';
import type { Preview } from '../studio/preview.ts';

type Kind = Module['kind'];
export type Entry = LibraryEntry;
type Audition = { pv: Preview; layer?: Partial<Layer>;
  layers?: (e: Entry) => Layer[] | null; insert?: (mods: Module[], m: Module) => Module[]; replace?: boolean };
type Tab = Kind | 'preset';
type Mode = 'module' | 'layer' | 'look';
const TABS: Record<Mode, [Tab, string][]> = {
  module: [['source', 'Sources'], ['warp', 'Warps'], ['filter', 'Filters']],
  layer: [['source', 'Sources'], ['preset', 'Presets']],
  look: [['preset', 'Presets'], ['source', 'Sources']],
};
const TRY = '~audition';
/** The tab each mode last showed, this session; storage off, the default. */
const kept = (mode: Mode) => persisted<string | null>(`shelf-${mode}`, (s) => s, null, { session: true });

/** The biggest part of the canvas the dialog leaves clear, in CSS px of the canvas; null when it is too small. */
function clearOf(canvas: HTMLElement, dlg: HTMLElement) {
  const c = canvas.getBoundingClientRect(), d = dlg.getBoundingClientRect(), W = c.width, H = c.height;
  const at = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
  const l = at(d.left - c.left, W), r = at(d.right - c.left, W), t = at(d.top - c.top, H), b = at(d.bottom - c.top, H);
  const parts = r > l && b > t ? [{ x: 0, y: 0, w: l, h: H }, { x: r, y: 0, w: W - r, h: H },
    { x: 0, y: 0, w: W, h: t }, { x: 0, y: b, w: W, h: H - b }] : [{ x: 0, y: 0, w: W, h: H }];
  const best = parts.reduce((a, p) => (p.w * p.h > a.w * a.h ? p : a));
  return best.w >= 120 && best.h >= 120 ? { ...best, w: Math.round(best.w), h: Math.round(best.h) } : null;
}

/** The audition: the look the app sent is kept, and put back unless something was picked. With `replace`, what is
 * auditioned plays in place of the look's layers, not above them. A new layer plays where `layer` does. */
export function auditioner({ pv, layer, layers, insert, replace }: Partial<Audition> = {}) {
  let saved: { layers: Layer[]; extra: Extra } | null = null, mine: Layer[] | null = null, timer = 0;
  const where = layer?.groups ? { groups: layer.groups, ...(layer.tags ? { tags: layer.tags } : {}) } : {};
  const show = (e: Entry) => {
    const r = pv?.runtime;
    if (!r?.ready || !layer) return;
    if (!saved || r.layers !== mine) saved = { layers: r.layers, extra: r.extra };   // the look as the app sent it
    const under = replace ? [] : saved.layers;
    let extra = saved.extra;
    if (isPreset(e)) {
      const made = layers?.(e);
      if (!made) return;
      mine = [...under, ...made.map((l, i) => ({ ...l, id: `${TRY}${i}`, ...where }))];
      if (e.globals) extra = { ...extra, globals: withPresetGlobals(extra.globals, e) ?? null };   // as Add gives it
    } else {
      const m = { ...moduleFromLibrary(e), id: TRY };
      mine = m.kind === 'source' && !insert
        ? [...under, { id: TRY, title: m.title, ...where, blend: 'over', level: 1, modules: [m] }]   // a new layer
        : saved.layers.map((l) => (l.id !== layer.id ? l : { ...l,
          modules: insert!(l.modules, m) }));
    }
    r.setLook(mine, extra);
    pv?.kick();
  };
  const restore = () => {
    const r = pv?.runtime;
    if (saved && r && r.layers === mine) { r.setLook(saved.layers, saved.extra); pv?.kick(); }
    saved = mine = null;
  };
  const later = (fn: () => void, ms: number) => { clearTimeout(timer); timer = window.setTimeout(fn, ms); };
  return {
    want: (e: Entry | null) => later(() => (e ? show(e) : restore()), e ? 120 : 80), // gliding skips the restore
    now: (e: Entry | null) => { clearTimeout(timer); if (e) show(e); else restore(); },
    drop: () => { clearTimeout(timer); saved = mine = null; },   // picked: the app sends the real look next
  };
}

/** Add a module (`mode: 'module'`; `only` one kind's tab, `replacing` titled so), Add a layer (`'layer'`) or Start
 * a look (`'look'`: presets first). A row auditions while pointed at or focused; on touch, the first tap auditions it
 * and the second picks it. */
export function openShelf({ library, onPick, audition, mode, only, replacing = false }: { library: LibraryEntry[];
  onPick: (e: Entry) => void; audition?: Audition; mode: Mode; only?: Kind; replacing?: boolean }) {
  const A = auditioner(audition), tabs = only ? TABS.module.filter(([t]) => t === only) : TABS[mode];
  let picked = false;
  const title = mode === 'look' ? 'Start a look' : mode === 'layer' ? 'Add a layer' : replacing ? 'Replace a module'
    : only === 'source' ? 'Add a source' : 'Add a module';
  return openDialog({ title, className: 'library-dialog shelf-dialog',
    onClose: () => {
      if (!picked) A.now(null);
      audition?.pv.viewer?.setClear(null);
    }, body: (close) => <ShelfBody library={library} tabs={tabs} mode={mode} audition={audition} A={A}
      pick={(e) => { picked = true; A.drop(); close(); onPick(e); }} /> });
}

/** The shelf's tabs, filter and rows; `pick` takes a row and closes the shelf. */
function ShelfBody({ library, tabs, mode, audition, A, pick }: { library: LibraryEntry[]; tabs: [Tab, string][];
  mode: Mode; audition?: Audition; A: ReturnType<typeof auditioner>; pick: (e: Entry) => void }) {
  const [tried, setTried] = useState<Entry | null>(null), [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>(() => tabs.find(([t]) => t === kept(mode).get())?.[0] ?? tabs[0][0]);
  const hovered = useRef<Entry | null>(null), main = useRef<HTMLDivElement>(null), touch = useRef(false);
  useLayoutEffect(() => {
    const v = audition?.pv.viewer, d = main.current?.closest('dialog');
    if (!v || !d) return;
    let last = '';
    const reframe = (animate: boolean) => {
      const r = clearOf(v.canvas, d), key = JSON.stringify(r);
      if (key !== last) { last = key; v.setClear(r, { animate }); }
    };
    reframe(true);
    const ro = new ResizeObserver(() => reframe(false));     // a resize keeps the framing, at once
    ro.observe(d); ro.observe(v.canvas);
    return () => ro.disconnect();
  }, []);
  const want = (e: Entry | null) => { if (!tried) A.want(e); };     // a tapped audition holds until the next tap
  const tap = (e: Entry) => {
    if (!touch.current || tried === e) return pick(e);
    A.now(e);
    setTried(e);
  };
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shows = (e: Entry) => words.every((w) => [e.title, e.name, e.summary, e.category, ...e.tags].join(' ')
    .toLowerCase().includes(w));
  /** A tab's entries: the library's of its kind, hidden ones left out (kept only for the looks that use them). */
  const entriesOf = (t: Tab): Entry[] => library.filter((e) => e.kind === t && !('hidden' in e && e.hidden));
  const row = (e: Entry) => {
    const text = e.title || e.name, summary = e.summary || '';
    return <li class="shelf-entry" hidden={!shows(e)}>
      <button type="button" class="shelf-row" data-kind={e.kind} data-tour={`shelf:${e.name}`}
        aria-current={tried === e || undefined} title={summary} onClick={() => tap(e)}
        onPointerDown={(ev) => { touch.current = ev.pointerType !== 'mouse'; }}
        onKeyDown={() => { touch.current = false; }}
        onFocus={() => want(e)} onBlur={() => want(null)}
        // only a mouse that moves: a list opening (or hiding) under a resting pointer auditions nothing
        onPointerMove={(ev) => {
          if (ev.pointerType === 'mouse' && (ev.movementX || ev.movementY) && hovered.current !== e) {
            want(hovered.current = e);
          }
        }}
        onPointerLeave={() => { if (hovered.current === e) { hovered.current = null; want(null); } }}>
        <i class="kind-dot" aria-hidden="true" /><span class="shelf-name">{text}</span>
        <span class="shelf-sum">{summary}</span></button>
    </li>;
  };
  const list = entriesOf(tab), cats = [...new Set(list.map((e) => e.category || 'other'))];
  const inCat = (c: string) => list.filter((e) => (e.category || 'other') === c);
  return <div class="shelf-main" ref={main}>
    <div class="shelf-head">
      <div class="shelf-tabs" role="tablist" aria-label="Kind">{tabs.map(([t, label]) => {
        const n = query ? entriesOf(t).filter(shows).length : 0;
        return <button type="button" role="tab" class="btn small" aria-selected={t === tab} data-kind={t}
          data-tour={`shelf-tab:${t}`}
          onClick={() => { setTab(t); kept(mode).set(t); }}>{label}{query ? ` ${n}` : ''}</button>;
      })}</div>
      <input type="search" class="shelf-find" placeholder="Filter: fire, rose, chase, sky…"
        aria-label="Filter the library" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
    </div>
    <div class="shelves" role="tabpanel">
      {cats.map((c) => <section class="shelf-group" hidden={!inCat(c).some(shows)}>
        <h4 class="shelf-cat">{humanize(c)}</h4><ul class="shelf-list">{inCat(c).map(row)}</ul></section>)}
      <p class="pane-hint" hidden={list.some(shows)}>Nothing here matches. Try another tab.</p>
    </div>
  </div>;
}
