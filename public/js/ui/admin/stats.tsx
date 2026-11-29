// The Stats page, for admins (spec/http "Stats"): the bake setting (spec/frames "The bake setting"), each day's visits
// and requests, the slowest requests, the work done in the last day, and the server's memory and load; counted since
// the server started.
import '../../../css/pages.css';

import { api } from '../../api.ts';
import type { BakeMode, StatsDay } from '../../../../shared/schemas/api.ts';
import { mb, timeAgo } from '../kit/format.ts';
import { Pending } from '../kit/field.tsx';
import { toast } from '../kit/toast.ts';
import { useAction, useLoad } from '../kit/load.ts';
import { usePhone } from '../phone/viewport.ts';

const COLUMNS: [keyof StatsDay, string][] = [['visitors', 'Visitors'], ['people', 'Signed in'], ['views', 'Pages'],
  ['requests', 'Requests'], ['errors', 'Errors'], ['slow', 'Slow']];
const took = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min`
  : s < 86_400 ? `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min` : `${Math.floor(s / 86_400)} days`);

const MODES: [BakeMode, string, string][] = [
  ['on', 'On', 'Bakes and gallery previews run as they are asked for, one at a time.'],
  ['throttled', 'Throttled', 'One at a time at the lowest priority (nice 19), each starting at least 30 s after the '
    + 'last ended, so the server has room between them.'],
  ['off', 'Off', 'Nothing bakes: the bake buttons say an admin turned baking off. Bakes under way finish; queued ones '
    + 'fail. Baked frames and previews made already stay.'],
];

/** The bake setting, saved as it is picked, and whether the render box runs here. */
function Baking() {
  const { data: state, error, set } = useLoad(() => api.baking()), { busy, run } = useAction();
  const pick = (mode: BakeMode) => run(async () => {
    const s = await api.saveBaking({ mode });
    set(s);
    toast(`Baking is ${MODES.find(([m]) => m === s.mode)![1].toLowerCase()}.`, { kind: 'ok' });
  });
  if (!state) return <Pending error={error} />;
  return <>
    <div class="seg" role="group" aria-label="Baking">
      {MODES.map(([m, text]) => <button key={m} type="button" class="seg-btn" aria-pressed={state.mode === m}
        disabled={busy} onClick={() => state.mode !== m && pick(m)}>{text}</button>)}</div>
    <p class="field-hint">{MODES.find(([m]) => m === state.mode)![2]}</p>
    <p class="field-hint">{state.box.ok ? 'The render box runs on this server.' : state.box.reason}</p>
  </>;
}

export function StatsPage() {
  const phone = usePhone();
  const { data: stats, error, reload } = useLoad(() => api.stats());
  return (
    <div class="page stats-page">
      <h1 class="page-title">Stats</h1>
      <p class="lede laptop-only">Who came and how the server is doing, counted since it started:
        a restart starts again.
        A visitor is a browser at an address, told apart each day without keeping either.</p>
      <section class="models-panel" aria-label="The server">
        <Baking />
        <Pending error={error} hidden={!!stats && !error} />
        {stats && <>
          <p class="field-hint">Up {took(stats.uptime)}, since {new Date(stats.startedAt).toLocaleString()}.
            Memory {mb(stats.memory.rss)} ({mb(stats.memory.heap)} in use by scripts); load {stats.load.toFixed(2)}.
          </p>
          <p class="field-hint">In the last day: {stats.bakes.done} bakes, {stats.bakes.failed} failed.
            Waiting now: {stats.bakes.waiting} bakes.</p></>}
      </section>
      {stats && !phone && <><div class="stats-scroll"><table class="stats-table">
          <caption>Each day (the server's time zone)</caption>
          <thead><tr><th scope="col">Day</th>{COLUMNS.map(([key, text]) => <th key={key} scope="col">{text}</th>)}
          </tr></thead>
          <tbody>{stats.days.map((d) => <tr key={d.day}><th scope="row">{d.day}</th>
            {COLUMNS.map(([key]) => <td key={key}>{d[key]}</td>)}</tr>)}</tbody>
        </table></div>
        <h2 class="stats-head">Slowest requests</h2>
        {!stats.slowest.length ? <p class="pane-hint">None took a second or more.</p>
          : <ul class="stats-slow">{stats.slowest.map((r) => <li key={r.at + r.route}>
            <code>{r.method} {r.route}</code> {r.status}, {(r.ms / 1000).toFixed(1)} s,{' '}
            <time dateTime={r.at} title={new Date(r.at).toLocaleString()}>{timeAgo(r.at)}</time></li>)}</ul>}</>}
      <div class="models-actions"><button type="button" class="btn small ghost" onClick={() => void reload()}>
        Refresh</button></div>
    </div>);
}
