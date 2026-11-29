// The list pages, My looks and the Gallery: cards that open in the Studio (lists carry metadata only; the Studio
// fetches a look). The gallery lists approved looks; a curator's Waiting shows the rest, to approve or hide
// (spec/http "Moderation").
import '../../../css/pages.css';

import { useEffect, useState } from 'preact/hooks';

import { api } from '../../api.ts';
import { approved, can } from '../../../../shared/policy.ts';
import type { Listed } from '../../../../shared/schemas/api.ts';
import { user, type ViewProps } from '../session.ts';
import { Card } from './card.tsx';
import { deleteLook } from './delete-look.ts';
import { LookFiles } from './look-files.tsx';

const COPY = {
  gallery: { title: 'Gallery', lede: 'Looks people have shared. Open one to watch it.', search: 'Search the gallery',
    none: (member: boolean) => (member ? <p>Nothing in the gallery yet. On My looks, a look's Share to gallery puts
      it here once a curator approves it.</p> : <p>Nothing here yet.</p>) },
  mine: { title: 'My looks', lede: 'Everything you have saved. Share one to put it in the gallery once a curator '
    + 'approves it.', search: 'Search my looks',
    none: () => <p>No saved looks yet. Pick one in the <a href="/gallery">Gallery</a>: change it, and Save makes it
      yours. Or <a href="/studio">start a new one</a><span class="laptop-only">, or import some</span>.</p> },
};

export function Looks({ scope }: ViewProps) {
  const gallery = scope === 'gallery', copy = COPY[gallery ? 'gallery' : 'mine'];
  const [looks, setLooks] = useState<Listed[] | null>(null), [error, setError] = useState('');
  const [q, setQ] = useState(''), [loads, setLoads] = useState(0), [waitingOnly, setWaitingOnly] = useState(false);
  const curator = gallery && can(user.value, 'curate');
  useEffect(() => {
    let alive = true;
    api.looks(gallery ? 'gallery' : 'mine').then((r) => { if (alive) setLooks(r.looks || []); }).catch((err) => {
      setError(err.message);
    });
    return () => { alive = false; };
  }, [loads]);
  async function remove(look: Listed) {
    if (await deleteLook(look)) setLooks((all) => (all || []).filter((l) => l.id !== look.id));
  }

  const words = q.trim().toLowerCase();
  const changed = (look: Listed, patch: Partial<Listed>) => setLooks((all) => (all || []).map((l) => l.id === look.id
    ? { ...l, ...patch } : l));
  const waiting = curator ? (looks || []).filter((l) => !l.reviewed && !l.hidden).length : 0;
  const shown = (looks || []).filter((l) => !gallery || approved(l) !== waitingOnly).filter((l) => (!words
    || `${l.title} ${l.summary || ''} ${l.ownerName || ''}`.toLowerCase().includes(words)));
  const empty = error ? <p class="form-error">{error}</p> : looks?.length
    ? <p>{!gallery ? 'No looks match that search.' : waitingOnly ? 'No waiting looks match.'
      : 'No approved looks match.'}</p>
    : copy.none(!!user.value);
  return (
    <div class="page looks-page">
      <div class="section-head page-head">
        <div><h1 class="page-title">{copy.title}</h1><p class="lede">{copy.lede}</p></div>
        <div class="head-actions">
          <input type="search" class="search" aria-label="Search looks" value={q} placeholder={copy.search}
            onInput={(e) => setQ(e.currentTarget.value)} />
          {curator && <button type="button" class={`btn ${waitingOnly ? 'primary' : 'ghost'}`}
            aria-pressed={waitingOnly} onClick={() => setWaitingOnly((on) => !on)}>{`Waiting (${waiting})`}</button>}
          {!gallery && <><LookFiles looks={looks} reload={() => setLoads((n) => n + 1)} />
            <a class="btn primary" href="/studio">New look</a></>}
        </div>
      </div>
      <ul class="card-grid" aria-busy={!looks && !error}>
        {shown.map((look) => <Card key={look.id} look={look} gallery={gallery} remove={remove}
          changed={(patch) => changed(look, patch)} />)}</ul>
      <div class="empty" hidden={(!looks && !error) || shown.length > 0}>{empty}</div>
      {gallery && <p class="auth-foot"><a href="/privacy">Privacy: what Studio keeps</a></p>}
    </div>);
}
