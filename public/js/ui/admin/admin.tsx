// Admin areas have their own URLs: tabs on laptop, a picker on phone, whose laptop pages say to open them there
// (spec/studio.md). The shared admin permission gates navigation and controls.
import '../../../css/admin.css';

import type { ComponentType } from 'preact';

import { can } from '../../../../shared/policy.ts';
import { navigate, user, type ViewProps } from '../session.ts';
import { usePhone } from '../phone/viewport.ts';
import { ADMIN } from './pages.ts';

/** The page under the Admin tabs, `tab` lit. */
export const withTabs = (Page: ComponentType<ViewProps>, tab: string) => (props: ViewProps) => {
  const phone = usePhone(), here = ADMIN.find((p) => p.id === tab)!, away = phone && !!here.laptop;
  if (!can(user.value, 'admin')) return <div class="page">
    <h1 class="page-title">Admin access required</h1>
    <p class="lede">You need an admin account to view or change these settings.</p>
    <a class="btn ghost" href="/studio">Go to Studio</a>
  </div>;
  return <>
  {phone ? <label class="admin-picker">Admin
    <select aria-label="Admin page" value={tab} onChange={(e) => navigate(`/admin/${e.currentTarget.value}`)}>
      {ADMIN.filter((p) => !p.laptop || p === here).map((p) => <option value={p.id}>{p.title}</option>)}
    </select>
  </label> : <nav class="seg admin-tabs" aria-label="Admin">
    {ADMIN.map((p) => <a class="seg-btn" href={`/admin/${p.id}`} style={{ '--tint': p.tint }}
      aria-current={p === here ? 'page' : undefined}>{p.title}</a>)}
  </nav>}
  {away && <div class="page"><h1 class="page-title">{here.title}</h1>
    <p class="pane-hint">Open {here.title} on a laptop.</p></div>}
  {/* Hidden, not unmounted: a draft made on a laptop outlives a narrow window. */}
  <div hidden={away}><Page {...props} /></div>
</>;
};
