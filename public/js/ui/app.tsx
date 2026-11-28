// The app shell: the session, history-API routing (views load on first use, so the login and list pages never fetch
// the Studio's 3D code), the header, and the guard that keeps unsaved edits from being lost.
import { signal } from '@preact/signals';
import '../../css/phone-cuts.css';
import type { ComponentType } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';

import { api, statusOf } from '../api.ts';
import { can } from '../../../shared/policy.ts';
import type { User } from '../../../shared/schemas/api.ts';
import { confirmDialog, cx, toast, Toasts } from './kit.tsx';
import { canReport, fileBugReport } from './bug-report/bug-report.tsx';
import { usePhone } from './phone/viewport.ts';
import { Rose } from './rose.tsx';
import { openTour, welcomeOnce } from './tour/view.ts';
import { advanced, HOME, here, leaveGuard, navigate, router, setAdvanced, setTitle, signedIn, user,
  type ViewProps } from './session.ts';

interface Route {
  re: RegExp; name: string; title: string; load: () => Promise<ComponentType<ViewProps>>;
  /** public: signed out only (sign-in); open: anyone. */
  public?: boolean; open?: boolean;
  nav?: string; keys?: string[]; scope?: 'mine' | 'gallery';
}
const pages = () => import('./gallery/pages.tsx');
/** An admin page, under the Admin tabs. */
const adminTab = (tab: string, load: Route['load']) => () => Promise.all([import('./admin/admin.tsx'), load()])
  .then(([m, Page]) => m.withTabs(Page, tab));
// /admin opens its first tab (a phone's, Baking); the admin pages' old URLs lead to theirs.
const MOVED: Record<string, string> = { '/admin': '/admin/light', '/admin/models': '/admin/light',
  '/admin/access': '/admin/light', '/models': '/admin/light', '/access': '/admin/light', '/light': '/admin/light',
  '/reports': '/admin/reports' };
const ROUTES: Route[] = [
  { re: /^\/login\/?$/, name: 'auth', title: 'Sign in', public: true,
    load: () => import('./account/auth.tsx').then((m) => m.Auth) },
  { re: /^\/privacy\/?$/, name: 'privacy', title: 'Privacy', nav: '/privacy', open: true,
    load: () => import('./account/privacy.tsx').then((m) => m.PrivacyPage) },
  // A look's share link is open to visitors too; a new one is for the signed in (spec/http "Visitors").
  { re: /^\/studio\/([^/]+)\/?$/, name: 'studio', title: 'Studio', nav: '/studio', keys: ['lookId'], open: true,
    load: () => import('./studio/studio.tsx').then((m) => m.Studio) },
  { re: /^\/studio\/?$/, name: 'studio', title: 'Studio', nav: '/studio',
    load: () => import('./studio/studio.tsx').then((m) => m.Studio) },
  { re: /^\/looks\/?$/, name: 'looks', title: 'My looks', nav: '/looks', scope: 'mine',
    load: () => pages().then((m) => m.Looks) },
  { re: /^\/gallery\/?$/, name: 'gallery', title: 'Gallery', nav: '/gallery', scope: 'gallery', open: true,
    load: () => pages().then((m) => m.Looks) },
  { re: /^\/account\/?$/, name: 'account', title: 'Account', nav: '/account',
    load: () => import('./account/account.tsx').then((m) => m.AccountPage) },
  { re: /^\/admin\/light\/?$/, name: 'light', title: 'Light', nav: '/admin',
    load: adminTab('light', () => import('./admin/light.tsx').then((m) => m.LightPage)) },
  { re: /^\/admin\/baking\/?$/, name: 'baking', title: 'Baking', nav: '/admin',
    load: adminTab('baking', () => import('./admin/baking.tsx').then((m) => m.BakingPage)) },
  { re: /^\/admin\/people\/?$/, name: 'people', title: 'People', nav: '/admin',
    load: adminTab('people', () => import('./admin/people.tsx').then((m) => m.PeoplePage)) },
  { re: /^\/admin\/reports\/?$/, name: 'reports', title: 'Reports', nav: '/admin',
    load: adminTab('reports', () => import('./admin/reports.tsx').then((m) => m.ReportsPage)) },
  { re: /^\/admin\/stats\/?$/, name: 'stats', title: 'Stats', nav: '/admin',
    load: adminTab('stats', () => import('./admin/stats.tsx').then((m) => m.StatsPage)) },
];

/** Where to go after signing in: `next` when it is a page of this app, else home. */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//')
  && !next.startsWith('/login') ? next : HOME);

/** Where a path leads, on a `phone` or not: a redirect, or a route and its params. */
export function resolve(path: string, search: string, signedIn: boolean, phone = false):
  { redirect: string } | { route: Route; params: Record<string, string> } {
  if (path === '/' || path === '') return { redirect: HOME };
  const to = path.replace(/\/$/, ''), moved = phone && to === '/admin' ? '/admin/baking' : MOVED[to];
  if (moved) return { redirect: moved + search };
  for (const route of ROUTES) {
    const m = route.re.exec(path);
    if (!m) continue;
    if (!route.public && !route.open && !signedIn) {
      return { redirect: `/login?next=${encodeURIComponent(path + search)}` };
    }
    if (route.public && signedIn) return { redirect: safeNext(new URLSearchParams(search).get('next')) };
    const params: Record<string, string> = {};
    (route.keys || []).forEach((k, i) => { if (m[i + 1]) params[k] = decodeURIComponent(m[i + 1]); });
    return { route, params };
  }
  return { redirect: HOME };
}

const current = signal<{ route: Route; props: ViewProps; View: ComponentType<ViewProps>; key: number } | null>(null);
let renders = 0;

async function show() {
  const found = resolve(location.pathname, location.search, !!user.value, matchMedia('(max-width: 899px)').matches);
  if ('redirect' in found) { history.replaceState(null, '', found.redirect); return show(); }
  const { route, params } = found;
  const token = ++renders;
  const View = await route.load().catch((err) => {
    toast(`Could not load this page: ${err.message}`, { kind: 'error', timeout: 0 });
  });
  if (!View || token !== renders) return;          // a newer navigation won the race
  setTitle(route.title);
  document.body.dataset.view = route.nav?.slice(1) || 'auth';
  current.value = { route, View, key: token,
    props: { params, query: new URLSearchParams(location.search), scope: route.scope } };
  router.shown = here();
}

async function canLeave() {
  if (!leaveGuard.isDirty?.()) return true;
  return confirmDialog('You have unsaved changes. Leave without saving?',
    { title: 'Unsaved changes', ok: 'Leave', danger: true });
}

router.go = async (to, { replace = false, force = false }) => {
  const url = new URL(to, location.origin), target = url.pathname + url.search;
  if (!force && target === router.shown && !replace) return;
  if (!force && !(await canLeave())) return;
  leaveGuard.discard?.();
  history[replace ? 'replaceState' : 'pushState'](null, '', target);
  await show();
  if (!replace) document.getElementById('main')?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
};

async function logout() {
  if (!(await canLeave())) return;
  leaveGuard.discard?.();
  try { await api.logout(); } catch (err) { toast((err as Error).message, { kind: 'error' }); }
  user.value = null;
  navigate('/login', { force: true, replace: true });
}

const NAV = [['/studio', 'Studio'], ['/looks', 'My looks'], ['/gallery', 'Gallery']];
const ADMIN_NAV = [...NAV, ['/admin', 'Admin']];
/** The header's links: no My looks for a guest; the gallery alone for a visitor. */
const navOf = (me: User | null) => (!me ? [['/gallery', 'Gallery']] : can(me, 'admin') ? ADMIN_NAV : NAV)
  .filter(([href]) => !(me?.guest && href === '/looks'));

/** A visitor's Try it in the header: in as a guest where they are, the page kept (a Studio's edits with it: the
 * Studio already treats a visitor as a guest). */
async function tryIt() {
  try { signedIn(await api.guest()); } catch (err) { toast((err as Error).message, { kind: 'error' }); return; }
  welcomeOnce(user.value);
}

/** The user menu drops under its button at a desktop's width; on a phone it sits open in the nav panel. */
function placeUserMenu(e: { newState: string; currentTarget: HTMLElement }) {
  const r = document.getElementById('user-menu-btn')?.getBoundingClientRect();
  if (e.newState === 'open' && r) {
    Object.assign(e.currentTarget.style, { top: `${r.bottom + 6}px`, right: `${innerWidth - r.right}px` });
  }
}

/** A visitor's Try it and Log in: in the bar, or in the menu where a phone's Studio leaves the bar no room. */
function VisitorWayIn({ where }: { where: 'visitor-box' | 'visitor-menu' }) {
  return <div class={where}>
    <button class="btn primary small" type="button" onClick={() => void tryIt()}>Try it</button>
    <a class="btn ghost small" href={`/login?next=${encodeURIComponent(here())}`}>Log in</a>
  </div>;
}

function Header({ me, nav }: { me: User | null; nav?: string }) {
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
            : me.role === 'curator' ? <span class="tag tag-amber">Curator</span>
              : me.guest && <span class="tag">Guest</span>}
          <div class="user-menu" id="user-menu" popover="auto" onBeforeToggle={placeUserMenu}
            onClick={(e) => { if ((e.target as Element).closest('.btn')) e.currentTarget.hidePopover?.(); }}>
            <button class="btn ghost small tutorials-btn" type="button" onClick={() => openTour('menu')}>
              Tutorials</button>
            <button class="btn ghost small advanced-btn" type="button" aria-pressed={advanced.value}
              onClick={() => setAdvanced(!advanced.peek())}>Advanced editing</button>
            {!me.guest && <a class="btn ghost small" href="/account">Account</a>}
            <a class="btn ghost small" href="/privacy">Privacy</a>
            {canReport(me) && <button class="btn ghost small report-btn" type="button" title="Report a problem (F8)"
              onClick={() => { setOpen(false); void fileBugReport(); }}>Report a problem</button>}
            <button class="btn ghost small" type="button" onClick={logout}>{me.guest ? 'Leave' : 'Log out'}</button>
          </div>
        </div>}
      </div>
    </header>);
}

export function App() {
  const cur = current.value, name = cur ? cur.route.nav?.slice(1) || 'auth' : null;
  return <>
    {(user.value || cur?.route.open) && <Header me={user.value} nav={cur?.route.nav} />}
    <main id="main" tabindex={-1} class={name ? `view view-${name}` : undefined}>
      {cur ? <cur.View key={cur.key} {...cur.props} />
        : <div class="boot-msg" aria-live="polite"><Rose detail="full" class="rose-loader" />Lighting the candles…
        </div>}
    </main>
    <Toasts />
  </>;
}

/** Links to our own pages go through the router; history moves re-route, asking first when edits would be lost. */
export async function boot() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target || a.hasAttribute('download') || a.dataset.native != null) return;
    const href = a.getAttribute('href') || '';
    if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return;
    e.preventDefault();
    navigate(href);
  });
  window.addEventListener('popstate', async () => {
    if (leaveGuard.isDirty?.()) {
      const wanted = here();
      history.pushState(null, '', router.shown);   // stay put until the user decides
      if (!(await canLeave())) return;
      leaveGuard.discard?.();
      history.pushState(null, '', wanted);
    }
    show();
  });
  window.addEventListener('beforeunload', (e) => { if (leaveGuard.isDirty?.()) e.preventDefault(); });
  try {
    signedIn(await api.me());
  } catch (err) {
    if (statusOf(err) !== 401 && statusOf(err) !== 403) toast((err as Error).message, { kind: 'error' });
  }
  document.body.classList.remove('booting');
  await show();
  welcomeOnce(user.value);
}
