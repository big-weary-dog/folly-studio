// The header: the brand, the pages' links, and Log in or the user menu.
import { useLayoutEffect, useState } from 'preact/hooks';

import { api } from '../api.ts';
import { can } from '../../../shared/policy.ts';
import type { User } from '../../../shared/schemas/api.ts';
import { cx } from './kit/format.ts';
import { toast } from './kit/toast.ts';
import { canReport, fileBugReport } from './bug-report/bug-report.tsx';
import { usePhone } from './phone/viewport.ts';
import { Rose } from './rose.tsx';
import { canLeave } from './router.ts';
import { openTour } from './tour/view.ts';
import { advanced, HOME, here, leaveGuard, navigate, setAdvanced, user } from './session.ts';

async function logout() {
  if (!(await canLeave())) return;
  leaveGuard.discard?.();
  try { await api.logout(); } catch (err) { toast.fail(err); }
  user.value = null;
  navigate('/login', { force: true, replace: true });
}

const NAV = [['/studio', 'Studio'], ['/looks', 'My looks'], ['/gallery', 'Gallery']];
const ADMIN_NAV = [...NAV, ['/admin', 'Admin']];
/** The header's links: the gallery alone for a visitor. */
const navOf = (me: User | null) => (!me ? [['/gallery', 'Gallery']] : can(me, 'admin') ? ADMIN_NAV : NAV);

/** The user menu drops under its button at a desktop's width; on a phone it sits open in the nav panel. */
function placeUserMenu(e: { newState: string; currentTarget: HTMLElement }) {
  const r = document.getElementById('user-menu-btn')?.getBoundingClientRect();
  if (e.newState === 'open' && r) {
    Object.assign(e.currentTarget.style, { top: `${r.bottom + 6}px`, right: `${innerWidth - r.right}px` });
  }
}

/** A visitor's Log in: in the bar, or in the menu where a phone's Studio leaves the bar no room. */
function VisitorWayIn({ where }: { where: 'visitor-box' | 'visitor-menu' }) {
  return <div class={where}>
    <a class="btn primary small" href={`/login?next=${encodeURIComponent(here())}`}>Log in</a>
  </div>;
}

export function Header({ me, nav }: { me: User | null; nav?: string }) {
  const [open, setOpen] = useState(false), phone = usePhone();
  useLayoutEffect(() => {
    if (!open) return undefined;
    const outside = (e: MouseEvent) => { if (!(e.target as Element).closest?.('.app-header')) setOpen(false); };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); document.getElementById('nav-toggle')?.focus(); }
    };
    document.addEventListener('click', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', outside); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <header class={cx('app-header', open && 'nav-open')} id="app-header">
      <a class="brand" href={HOME} aria-label="Folly Studio home">
        <span class="brand-mark"><Rose /></span>
        <svg class="wordmark" aria-hidden="true"><use href="#wordmark" /></svg>
      </a>
      {!me && <VisitorWayIn where="visitor-box" />}
      <button class="nav-toggle" id="nav-toggle" type="button" aria-expanded={open} aria-controls="nav-panel"
        onClick={() => setOpen(!open)}>
        <span class="sr-only">Menu</span><span class="nav-toggle-bars" aria-hidden="true" />
      </button>
      <div class="nav-panel" id="nav-panel" onClick={(e) => {
        if ((e.target as Element).closest('a, .btn')) setOpen(false);
      }}>
        <nav class="main-nav" aria-label="Main">
          {navOf(me).map(([href, text]) => <a href={href}
            data-tour={`nav:${href.slice(1)}`} aria-current={nav === href ? 'page' : undefined}>{text}</a>)}
        </nav>
        {!me && <VisitorWayIn where="visitor-menu" />}
        {me && <div class="user-box">
          <button class="user-menu-btn" id="user-menu-btn" type="button" popovertarget="user-menu" disabled={phone}
            aria-haspopup="menu" data-tour="user-menu"><span class="user-name">{me.username}</span></button>
          {me.role === 'admin' ? <span class="tag tag-sapphire">Admin</span>
            : me.role === 'curator' && <span class="tag tag-amber">Curator</span>}
          <div class="user-menu" id="user-menu" popover="auto" onBeforeToggle={placeUserMenu}
            onClick={(e) => { if ((e.target as Element).closest('.btn')) e.currentTarget.hidePopover?.(); }}>
            <button class="btn ghost small tutorials-btn" type="button" onClick={openTour}>
              Tutorials</button>
            <button class="btn ghost small advanced-btn" type="button" aria-pressed={advanced.value}
              onClick={() => setAdvanced(!advanced.peek())}>Advanced editing</button>
            <a class="btn ghost small" href="/account">Account</a>
            <a class="btn ghost small" href="/privacy">Privacy</a>
            {canReport(me) && <button class="btn ghost small report-btn" type="button" title="Report a problem (F8)"
              onClick={() => { setOpen(false); void fileBugReport(); }}>Report a problem</button>}
            <button class="btn ghost small" type="button" onClick={logout}>Log out</button>
          </div>
        </div>}
      </div>
    </header>);
}
