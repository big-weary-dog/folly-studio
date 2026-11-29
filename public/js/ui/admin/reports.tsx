// The Reports page, for admins: the F8 bug reports people filed (SPEC "Bug reports"), newest first; one opens to its
// note, screenshot, server log lines and the whole report; "Open as captured" replays its Studio moment, and "Open the
// look" the look a Report this look names.
import '../../../css/reports.css';

import { useState } from 'preact/hooks';

import { api } from '../../api.ts';
import { cx, timeAgo } from '../kit/format.ts';
import { Pending } from '../kit/field.tsx';
import { useLoad } from '../kit/load.ts';
import type { ViewProps } from '../session.ts';

const shotUrl = (id: string) => `/api/admin/reports/${encodeURIComponent(id)}/shot`;

export function ReportsPage({ query }: ViewProps) {
  const { data: list, error } = useLoad(() => api.reports().then((r) => r.reports));
  const [open, setOpen] = useState<string | null>(query.get('id'));
  return (
    <div class="page reports-page">
      <h1 class="page-title">Reports</h1>
      <p class="lede">What people sent with F8 (or "Report a problem").</p>
      {!list ? <Pending error={error} />
        : !list.length ? <p class="pane-hint">No reports yet.</p>
        : <ul class="report-list">{list.map((r) => <li key={r.id} class={cx('report-row', open === r.id && 'open')}>
          <button type="button" class="report-head" aria-expanded={open === r.id}
            onClick={() => setOpen(open === r.id ? null : r.id)}>
            {r.shot ? <img class="report-row-shot" src={shotUrl(r.id)} alt="" loading="lazy" />
              : <span class="report-row-shot none" aria-hidden="true" />}
            <span class="report-row-text">
              <span class="report-row-note">{r.note || '(no note)'}</span>
              <span class="report-row-meta">
                <time dateTime={r.at} title={new Date(r.at).toLocaleString()}>{timeAgo(r.at)}</time>
                {' · '}{r.user || '?'}{r.look && ` · ${r.look}`} · <code>{r.path}</code></span>
            </span>
          </button>
          {open === r.id && <ReportDetail id={r.id} />}
        </li>)}</ul>}
    </div>);
}

function ReportDetail({ id }: { id: string }) {
  const { data: r, error } = useLoad(() => api.bugReport(id).then((x) => x.report), [id]);
  if (!r) return <Pending error={error} />;
  const server = r.server as { build?: string; logs?: { at: string; level: string; text: string }[] } | undefined;
  const { studio, look } = (r.sources ?? {}) as { studio?: { clock?: { t?: number } }, look?: { id?: unknown } };
  return (
    <div class="report-detail">
      <p class="report-note-full">{r.note || '(no note)'}</p>
      <div class="report-actions">
        {studio && <a class="btn small primary" href={`/studio?report=${encodeURIComponent(id)}`}>
          Open as captured{studio.clock?.t !== undefined ? ` (${studio.clock.t.toFixed(2)} s)` : ''}</a>}
        {typeof look?.id === 'string' && <a class="btn small primary" href={`/studio/${encodeURIComponent(look.id)}`}>
          Open the look</a>}
        {r.shot && <a class="btn small ghost" href={shotUrl(id)} target="_blank" rel="noopener">Screenshot</a>}
        <span class="report-build">page {r.build || '?'} · server {server?.build || '?'} · id <code>{id}</code></span>
      </div>
      {r.shot && <img class="report-detail-shot" src={shotUrl(id)} alt="The view when the report was filed" />}
      {!!server?.logs?.length && <details><summary>Server warnings ({server.logs.length})</summary>
        <pre class="report-pre">{server.logs.map((l) => `${l.at} ${l.level} ${l.text}`).join('\n')}</pre></details>}
      <details><summary>The whole report</summary>
        <pre class="report-pre">{JSON.stringify(r, null, 1)}</pre></details>
    </div>);
}
