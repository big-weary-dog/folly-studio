// The timeline's controls in the dock's head: length and tempo, zoom, adding a clip, adding a look as a clip (one of
// my looks or a gallery look, to play after this one), and in their place the selected clip's numbers, which Esc or
// a click away from the clip closes.
import { useEffect, useState } from 'preact/hooks';

import { api } from '../../api.ts';
import type { Listed } from '../../../../shared/schemas/api.ts';
import { cx, titleOf, useDomId } from '../kit/format.ts';
import { openDialog } from '../kit/dialog.tsx';
import { IconButton } from '../kit/icon-button.tsx';
import { CommitInput } from '../kit/inputs.tsx';
import { Segments } from '../kit/segments.tsx';
import type { Studio } from '../studio/store.ts';
import { optionText } from '../params/param-model.ts';
import {
  cleanBpm, cleanDuration, clock, DEFAULT_DURATION, editClip, MAX_DURATION, setTransition, transitionKey, WIPES,
} from './model.ts';
import type { TimelineState } from './state.ts';

const show = (v?: number | null) => (v === null || v === undefined ? '' : String(Math.round(v * 1000) / 1000));
type Props = { st: Studio; tl: TimelineState };

/** A labelled number box that commits on change (Enter leaves it); `commit` says whether it took the number. */
function Num({ label, unit, value, keep, tour, ...attrs }: { label: string; unit?: string; value?: number | null;
  commit: (typed: string) => boolean; keep?: boolean; min?: number; max?: number; step?: number; title?: string;
  placeholder?: string; tour?: string }) {
  const id = useDomId();
  return (
    <span class="tl-field" data-tour={tour}><label for={id} class={cx('tl-label', keep && 'keep')}>{label}</label>
      <CommitInput id={id} type="number" class="tl-num" inputMode="decimal" value={show(value)} {...attrs} />
      {unit && <span class="tl-unit">{unit}</span>}</span>);
}

function AddClip({ st, tl }: Props) {
  return <button type="button" class="btn small tl-add" title="Add a clip to the selected layer at the playhead"
    data-tour="clip-add"
    disabled={!st.selected.value} onClick={() => tl.addClipAt(st.selected.peek(), tl.now())}>+ Clip</button>;
}

/** The look's and the view's tools, or the selected clip's numbers in their place. */
export function TimelineTools({ st, tl, inspector }: Props & { inspector?: boolean }) {
  const L = st.look.value;
  return (
    <div class={cx('tl-tools', tl.selected.value && 'has-clip')}>
      <span class="tl-look-tools">
        <Num label="Length" unit="s" min={1} max={MAX_DURATION} step={0.25} value={tl.duration.value}
          title="How long the look runs before it loops, in seconds" commit={(typed) => {
            const d = cleanDuration(typed);
            return d !== tl.duration.peek() && (tl.setDuration(d), true);
          }} />
        <Num label="BPM" min={40} max={240} step={1} placeholder="BPM" value={L.bpm} tour="bpm"
          title="Tempo in beats per minute (120 unset): the beat grid, LFOs in beats, tempo bindings"
          commit={(typed) => {
            const bpm = cleanBpm(typed);
            return !(typed && !bpm) && bpm !== (st.look.peek().bpm || null) && (tl.setBpm(bpm), true);
          }} />
      </span>
      <span class="tl-view-tools">
        <span class="tl-zoom" role="group" aria-label="Zoom">
          <IconButton text="−" label="Zoom out (Ctrl+wheel)" class="tl-btn" onClick={() => tl.zoom(1 / 1.6)} />
          <IconButton text="+" label="Zoom in (Ctrl+wheel)" class="tl-btn" onClick={() => tl.zoom(1.6)} />
          <IconButton text="Fit" label="Fit the whole look" class="tl-btn tl-fit" onClick={tl.zoomToFit} /></span>
        <AddClip st={st} tl={tl} />
        <button type="button" class="btn small tl-import" title="Play another look's layers after this one"
          onClick={() => importLookDialog(st, tl)}>Add a look as a clip…</button>
      </span>
      {inspector && tl.selected.value && <Inspector st={st} tl={tl} />}
    </div>);
}

/** The selected clip's numbers, shown while a clip is selected. */
function Inspector({ tl }: Props) {
  const s = tl.selected.value;
  const close = () => { const now = tl.selected.peek(); if (now) tl.selectClip(now.layer.id, null); };
  useEffect(() => {   // a press away from the clip and its numbers closes them (the clips' lanes select themselves)
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.tl-inspector, .tl-lane, .dialog, .toast')) close();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);
  if (!s) return null;
  type Time = 'start' | 'end' | 'fadeIn' | 'fadeOut';
  const edit = (key: Time) => (typed: string) => {
    const now = tl.selected.peek();
    const next = now && editClip(now.layer.clips || [], now.index, { [key]: Number(typed) }, tl.limit(now.clip));
    if (next) tl.setClips(now.layer.id, next);
    return !!next;
  };
  const field = (key: Time, label: string) => <Num key={key} label={label} keep min={0} max={MAX_DURATION}
    step={0.05} title={`${label}, in seconds`} value={s.clip[key]} commit={edit(key)} />;
  return (
    <div class="tl-inspector" role="group" aria-label="Selected clip"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
      <span class="tl-clip-name">{`${s.layer.title || 'Layer'} · clip ${s.index + 1}/${s.layer.clips?.length}`}</span>
      {field('start', 'Start')}{field('end', 'End')}{field('fadeIn', 'Fade in')}{field('fadeOut', 'Fade out')}
      <select class="tl-transition" aria-label="How the fades show" title="How the fades show"
        value={transitionKey(s.clip)} onChange={(e) => {
          const now = tl.selected.peek();
          if (now) tl.setClips(now.layer.id, setTransition(now.layer.clips || [], now.index, e.currentTarget.value));
        }}>
        <option value="fade">Fade</option>
        {WIPES.map((d) => <option value={`wipe:${d}`}>{`Wipe ${optionText(d, [...WIPES])}`}</option>)}
      </select>
      <IconButton text="Remove" label="Remove this clip (Delete)" class="tl-btn tl-del" onClick={tl.removeSelected} />
    </div>);
}

const SCOPES = { mine: 'My looks', gallery: 'Gallery' } as const;

/** The picker; this look is listed last (importing it repeats it). */
function importLookDialog(st: Studio, tl: TimelineState) {
  const currentId = st.look.peek().id, cache = new Map<string, Listed[]>();
  return openDialog<boolean>({ title: 'Add a look as a clip', className: 'import-dialog',
    body: (close) => <ImportLook tl={tl} currentId={currentId} cache={cache} close={close} /> });
}

/** The picker's tabs, its list and what it says; `cache` keeps each tab's list while the dialog is open. */
function ImportLook({ tl, currentId, cache, close }: { tl: TimelineState; currentId: string | null;
  cache: Map<string, Listed[]>; close: (added?: boolean) => void }) {
  const [scope, setScope] = useState<keyof typeof SCOPES | null>(null);
  const [list, setList] = useState<Listed[] | string>('Loading…'), [status, setStatus] = useState('');
  /** An API call → its result, or null after saying why. */
  const ask = <T,>(call: Promise<T>, said: (m: string) => void) => call.catch((err) => {
    said(err.message);
    return null;
  });
  async function show(to: keyof typeof SCOPES) {
    setScope(to);
    setStatus('');
    setList('Loading…');
    const looks = cache.get(to) || (await ask(api.looks(to), setList))?.looks;
    if (!looks) return;
    cache.set(to, looks);
    const sorted = looks.filter((l) => l.id !== currentId).concat(looks.filter((l) => l.id === currentId));
    setList(sorted.length ? sorted : to === 'mine' ? 'You have no saved looks yet.' : 'The gallery is empty.');
  }
  async function pick(look: Listed) {
    const full = (await ask(api.look(look.id), setStatus))?.look;
    const error = full && tl.importLook(full);
    if (error) setStatus(error); else if (full) close(true);
  }
  useEffect(() => { show('mine'); }, []);
  return <>
    <p class="dialog-text">Its layers are added to this look, each with a clip that starts where this look’s content
      ends. Layers here that play throughout end there, so the two follow each other.</p>
    <Segments label="Which looks" class="import-tabs" btn="import-tab" value={scope} set={show}
      options={Object.entries(SCOPES) as [keyof typeof SCOPES, string][]} />
    <ul class="library-list import-list" aria-live="polite">
      {typeof list === 'string' ? <li class="pane-hint">{list}</li> : list.map((look) => {
        const n = look.layerCount;     // lists carry metadata only
        const meta = `${n} layer${n === 1 ? '' : 's'} · ${clock(look.duration || DEFAULT_DURATION)}`
          + `${look.id === currentId ? ' · this look (saved version)' : ''}`
          + `${scope === 'gallery' && look.ownerName ? ` · by ${look.ownerName}` : ''}`;
        return <li><button type="button" class="library-item" onClick={() => pick(look)}>
          <span class="library-title">{titleOf(look)}</span>
          <span class="library-summary">{meta}</span></button></li>;
      })}</ul>
    <p class="import-status" role="status">{status}</p>
  </>;
}
