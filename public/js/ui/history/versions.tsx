// The saved versions, under the steps: newest first (GET /api/looks/:id/versions), each with a strip of its palette,
// to restore (one step) or name (named.tsx). Only the owner sees them; the gallery and curators see only the look as
// saved.
import { useEffect, useState } from 'preact/hooks';

import type { VersionListed } from '../../../../shared/schemas/api.ts';
import { api } from '../../api.ts';
import { cx, timeAgo } from '../kit/format.ts';
import { toast } from '../kit/toast.ts';
import type { Studio } from '../studio/store.ts';
import { rename, saveNamed } from './named.tsx';

/** A version's name: its own, or how it was made. */
export const nameOf = (v: VersionListed) => v.name
  ?? (v.how === 'restore' ? `Restored version ${v.from ?? ''}` : v.how === 'import' ? 'Imported' : 'Saved');

/** Whether the look has versions to list: saved, and the visitor's own (anyone else's would be refused). */
export const hasVersions = (st: Studio) => !!st.look.value.id && !st.copyOnSave.value;

export function Versions({ st, open }: { st: Studio, open: boolean }) {
  const id = st.look.value.id, saved = st.server.value?.version;
  const [list, setList] = useState<VersionListed[] | null>(null), [busy, setBusy] = useState(0);
  const [asked, setAsked] = useState(0);   // a named save: the list again, even when no version was made
  useEffect(() => {
    if (!open || !id) return;
    let live = true;
    api.versions(id).then((r) => { if (live) setList(r.versions); }, (err) => toast.fail(err));
    return () => { live = false; };
  }, [open, id, saved, asked]);
  const named = async (v: VersionListed) => {
    const now = await rename(st, v);
    if (now) setList((l) => l?.map((x) => (x.n === now.n ? now : x)) ?? null);
  };
  const restore = async (v: VersionListed) => {
    setBusy(v.n);
    try { await st.restore(v.n); } finally { setBusy((b) => (b === v.n ? 0 : b)); }
  };
  return <>
    <div class="version-top"><p class="pane-hint">Saved versions</p>
      <button type="button" class="btn small" disabled={st.saving.value} onClick={async () => {
        if (await saveNamed(st)) setAsked((n) => n + 1);
      }}>
        Save a named version…</button></div>
    <ul class="version-list" aria-label="Saved versions, newest first">
      {list?.map((v) => <li class={cx('version', `h-${v.how === 'ai' ? 'auto' : v.how}`, v.name && 'is-named')}>
        <Strip colours={v.palette} />
        <div class="version-text">
          <span class="version-name-t" title={nameOf(v)}>{nameOf(v)}</span>
          <span class="version-meta">{`v${v.n} · ${timeAgo(v.savedAt)} · ${v.layerCount} layer`
            + `${v.layerCount === 1 ? '' : 's'} · ${v.duration} s${v.bpm ? ` · ${v.bpm} bpm` : ''}`}</span>
          {(v.current || v.reviewed || v.name) && <span class="version-tags">
            {v.name && <span class="tag t-named" title="Named: kept until you unname it">Named</span>}
            {v.current && <span class="tag" title="The look as saved">Saved</span>}
            {v.shared && <span class="tag t-gallery" title="The gallery shows this version">In gallery</span>}
            {v.reviewed && <span class="tag t-review" title="A curator approved this version">
              Approved</span>}</span>}
        </div>
        <div class="version-btns">
          <button type="button" class="icon-btn" aria-label={`Name version ${v.n}`} title="Name it (keeps it)"
            onClick={() => named(v)}>✎</button>
          <button type="button" class="btn small" aria-label={`Restore version ${v.n}`}
            title="Make this version your work (Undo takes it back)" disabled={!!busy || st.saving.value}
            onClick={() => restore(v)}>Restore</button></div>
      </li>)}</ul>
    {list && !list.length && <p class="pane-hint">No versions yet.</p>}</>;
}

/** A version's thumbnail: a strip of LEDs in its colours. */
function Strip({ colours: list }: { colours: string[] }) {
  return <span class="version-strip" aria-hidden="true">{list.map((c) => <i ref={(el) => {
    el?.style.setProperty('--c', c);
  }} />)}</span>;
}
