// The app shell: the session, the header over the view the router shows, and the links and history moves it
// routes.
import { api, statusOf } from '../api.ts';
import { Header } from './header.tsx';
import { toast } from './kit/toast.ts';
import { Toasts } from './kit/toasts.tsx';
import { Rose } from './rose.tsx';
import { canLeave, current, show } from './router.ts';
import { startOnce } from './tour/view.ts';
import { here, leaveGuard, navigate, router, signedIn, user } from './session.ts';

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
    if (statusOf(err) !== 401 && statusOf(err) !== 403) toast.fail(err);
  }
  document.body.classList.remove('booting');
  await show();
  startOnce(user.value);
}
