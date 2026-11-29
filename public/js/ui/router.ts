// Where each URL leads (history API; views load on first use, so the login and list pages never fetch the Studio's
// 3D code), what is shown, and the guard that keeps unsaved edits from being lost.
import { signal } from '@preact/signals';
import type { ComponentType } from 'preact';

import { confirmDialog } from './kit/dialog.tsx';
import { toast } from './kit/toast.ts';
import { ADMIN } from './admin/pages.ts';
import { phoneQuery } from './phone/viewport.ts';
import { HOME, here, leaveGuard, router, setTitle, user, type ViewProps } from './session.ts';

export interface Route {
  re: RegExp; name: string; title: string; load: () => Promise<ComponentType<ViewProps>>;
  /** public: signed out only (sign-in); open: anyone. */
  public?: boolean; open?: boolean;
  nav?: string; keys?: string[]; scope?: 'mine' | 'gallery';
}
const pages = () => import('./gallery/pages.tsx');
// /admin opens its first tab (a phone's, Stats, where the bake setting is).
const MOVED: Record<string, string> = { '/admin': '/admin/light' };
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
  ...ADMIN.map((p) => ({ re: new RegExp(`^/admin/${p.id}/?$`), name: p.id, title: p.title, nav: '/admin',
    load: () => Promise.all([import('./admin/admin.tsx'), p.load()]).then(([m, Page]) => m.withTabs(Page, p.id)) })),
];

/** Where to go after signing in: `next` when it is a page of this app, else home. */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//')
  && !next.startsWith('/login') ? next : HOME);

/** Where a path leads, on a `phone` or not: a redirect, or a route and its params. */
export function resolve(path: string, search: string, signedIn: boolean, phone = false):
  { redirect: string } | { route: Route; params: Record<string, string> } {
  if (path === '/' || path === '') return { redirect: HOME };
  const to = path.replace(/\/$/, ''), moved = phone && to === '/admin' ? '/admin/stats' : MOVED[to];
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

type Shown = { route: Route; props: ViewProps; View: ComponentType<ViewProps>; key: number };
/** The view shown, once its code has loaded. */
export const current = signal<Shown | null>(null);
let renders = 0;

export async function show() {
  const found = resolve(location.pathname, location.search, !!user.value, phoneQuery().matches);
  if ('redirect' in found) { history.replaceState(null, '', found.redirect); return show(); }
  const { route, params } = found;
  const token = ++renders;
  const View = await route.load().catch((err) => {
    toast.fail(err, 'Could not load this page: ', { timeout: 0 });
  });
  if (!View || token !== renders) return;          // a newer navigation won the race
  setTitle(route.title);
  document.body.dataset.view = route.nav?.slice(1) || 'auth';
  current.value = { route, View, key: token,
    props: { params, query: new URLSearchParams(location.search), scope: route.scope } };
  router.shown = here();
}

export async function canLeave() {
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
