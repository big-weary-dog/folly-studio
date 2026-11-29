// A look's card on My looks and the Gallery: its art, which plays the preview through its glass or shows its still
// under reduced motion (spec/frames "Gallery previews"), its words, one tag and its Actions (spec/http "Moderation").
import { useState } from 'preact/hooks';

import { api } from '../../api.ts';
import { can } from '../../../../shared/policy.ts';
import type { Listed } from '../../../../shared/schemas/api.ts';
import { user } from '../session.ts';
import { Approve } from './approve.tsx';
import { mayDelete } from './delete-look.ts';
import { cx, timeAgo, titleOf } from '../kit/format.ts';
import { jewelGradient } from './jewel.ts';
import { toast } from '../kit/toast.ts';
import { Hide, ReportLook } from './moderate.tsx';
import { canReport } from '../bug-report/bug-report.tsx';
import { PhoneDisclosure } from '../phone/disclosure.tsx';

const studioHref = (id: string) => `/studio/${encodeURIComponent(id)}`;
const previewHref = (l: Listed) => `/api/looks/${encodeURIComponent(l.id)}/preview/${l.preview}`;

/** A shared look's one tag, for its owner and curators. */
function Status({ look }: { look: Listed }) {
  const [word, tone] = look.hidden ? ['Hidden', 'tag-amber'] : look.reviewed ? ['Approved', 'tag-emerald']
    : ['Waiting', ''];
  return <span class={cx('tag', tone)}>{word}</span>;
}

/** My looks' Share to gallery, or Stop sharing: the look as saved. */
function Share({ look, changed }: { look: Listed; changed: (patch: Partial<Listed>) => void }) {
  const [busy, setBusy] = useState(false), go = async () => {
    setBusy(true);
    try {
      const { look: from } = await api.updateLook(look.id, { shared: !look.shared });
      changed({ shared: !!from.shared, reviewed: !!from.reviewed, hidden: !!from.hidden });
      toast(from.shared ? 'Shared to the gallery.' : 'Removed from the gallery.', { kind: 'ok' });
    } catch (err) {
      toast.fail(err);
    } finally {
      setBusy(false);
    }
  };
  return <button class="btn small" type="button" disabled={busy} aria-label={`${look.shared ? 'Stop sharing'
    : 'Share to gallery'} ${look.title}`} onClick={go}>{look.shared ? 'Stop sharing' : 'Share to gallery'}</button>;
}

export function Card({ look, gallery, remove, changed }: {
  look: Listed; gallery: boolean; remove: (l: Listed) => void; changed: (patch: Partial<Listed>) => void;
}) {
  const moderate = gallery && can(user.value, 'review', look);
  const reportable = gallery && canReport(user.value) && look.owner !== user.value?.id;
  const deletable = mayDelete(user.value, look, gallery), href = studioHref(look.id);
  return (
    <li class="card">
      <a class={cx('card-art', look.preview && 'has-preview')} href={href} tabIndex={-1} aria-hidden="true"
        style={{ '--art': jewelGradient(look.id + look.title) }}>
        {look.preview && <picture>
          <source media="(prefers-reduced-motion: reduce)" srcset={`${previewHref(look)}-still.webp`} />
          <img src={`${previewHref(look)}.webp`} alt="" loading="lazy" decoding="async" />
        </picture>}
      </a>
      <div class="card-body">
        <h2 class="card-title"><a href={href}>{titleOf(look)}</a></h2>
        {look.summary && <p class="card-summary">{look.summary}</p>}
        <div class="card-meta">
          {gallery && <span class="meta-item">{`by ${look.ownerName || 'someone'}`}</span>}
          <time class="meta-item laptop-only" dateTime={look.updatedAt || ''}>
            {timeAgo(look.updatedAt || look.createdAt)}</time>
          {look.shared && (!gallery || moderate) && <Status look={look} />}
        </div>
      </div>
      {(!gallery || moderate || reportable || deletable) && <div class="card-actions"><PhoneDisclosure label="Actions">
        {!gallery && <Share look={look} changed={changed} />}
        {moderate && !look.reviewed && <Approve look={look} approved={() => changed({ reviewed: true })} />}
        {moderate && <Hide look={look} changed={(hidden) => changed({ hidden })} />}
        {reportable && <ReportLook look={look} />}
        {deletable && <button class="btn small ghost danger-text" type="button"
          aria-label={`Delete ${look.title}`} onClick={() => remove(look)}>Delete</button>}
        </PhoneDisclosure></div>}
    </li>);
}
