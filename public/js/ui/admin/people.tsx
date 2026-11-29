// The People page, for admins (spec/http "People"): every account, newest first, with its role, looks and state;
// an admin changes another's role, disables or enables it, or deletes it after a confirm; their own row only shows.
import '../../../css/people.css';

import { useState } from 'preact/hooks';

import { ROLES, type Role } from '../../../../shared/policy.ts';
import type { Account } from '../../../../shared/schemas/api.ts';
import { api } from '../../api.ts';
import { deleteAccountQuestion } from '../account/delete.ts';
import { confirmDialog } from '../kit/dialog.tsx';
import { cx, plural, timeAgo } from '../kit/format.ts';
import { Pending } from '../kit/field.tsx';
import { toast } from '../kit/toast.ts';
import { useAction, useLoad } from '../kit/load.ts';
import { user } from '../session.ts';

const ROLE_NAMES: Record<Role, string> = { member: 'Member', curator: 'Curator', admin: 'Admin' };

export function PeoplePage() {
  const { data: list, error, set: setList } = useLoad(() => api.accounts().then((r) => r.accounts));
  const [q, setQ] = useState('');
  const put = (next: Account) => setList((l) => l && l.map((a) => (a.id === next.id ? next : a)));
  const drop = (id: string) => setList((l) => l && l.filter((a) => a.id !== id));
  const shown = list?.filter((a) => a.username.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div class="page people-page">
      <h1 class="page-title">People</h1>
      <p class="lede">Every account: change its role, disable it so it cannot sign in, or delete it with its looks.</p>
      <input type="search" class="search people-search" aria-label="Search people" placeholder="Search people"
        value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      {!shown ? <Pending error={error} />
        : !shown.length ? <p class="pane-hint">{list!.length ? 'Nobody by that name.' : 'No accounts yet.'}</p>
        : <ul class="people-list">{shown.map((a) => <Person key={a.id} a={a} put={put} drop={drop} />)}</ul>}
    </div>);
}

function Person({ a, put, drop }: { a: Account, put: (a: Account) => void, drop: (id: string) => void }) {
  const { busy, run } = useAction(), mine = a.id === user.value?.id;
  const change = (body: { role?: Role, disabled?: boolean }) => run(async () =>
    put((await api.changeAccount(a.id, body)).account));
  const remove = () => run(async () => {
    if (!await confirmDialog(deleteAccountQuestion(a.username, { all: a.looks, shared: a.shared }),
      { title: 'Delete account', ok: 'Delete account', danger: true })) return;
    await api.removeAccount(a.id);
    drop(a.id);
    toast(`${a.username} was deleted.`);
  });
  const lowest = a.serverRole ? ROLES.indexOf(a.serverRole) : 0;
  return (
    <li class={cx('people-row', a.disabled && 'disabled')}>
      <div class="people-who">
        <span class="people-name">{a.username}{mine && <span class="tag">You</span>}
          {a.disabled && <span class="tag people-off">Disabled</span>}</span>
        <span class="people-meta">
          <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString()}>joined {timeAgo(a.createdAt)}
          </time> · {plural(a.looks, 'look')}{a.shared ? `, ${a.shared} shared` : ''}</span>
      </div>
      <label class="people-role">Role
        <select value={a.role} disabled={busy || mine}
          onChange={(e) => change({ role: e.currentTarget.value as Role })}
          title={a.serverRole && `At least ${ROLE_NAMES[a.serverRole].toLowerCase()} by the server's settings`}>
          {ROLES.slice(lowest).map((r) => <option value={r}>{ROLE_NAMES[r]}</option>)}
        </select></label>
      {!mine && <div class="people-actions">
        <button class="btn ghost small" type="button" disabled={busy}
          onClick={() => change({ disabled: !a.disabled })}>{a.disabled ? 'Enable' : 'Disable'}</button>
        <button class="btn ghost small danger" type="button" disabled={busy} onClick={remove}>Delete…</button>
      </div>}
    </li>);
}
