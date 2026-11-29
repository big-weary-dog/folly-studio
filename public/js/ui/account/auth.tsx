// Sign up or log in (spec/http "Accounts and access").
import { useEffect, useRef, useState } from 'preact/hooks';

import ACCOUNT from '../../../data/account.json' with { type: 'json' };
import { api } from '../../api.ts';
import { navigate, signedIn, user, type ViewProps } from '../session.ts';
import { cx, useDomId } from '../kit/format.ts';
import { Field } from '../kit/field.tsx';
import { Segments } from '../kit/segments.tsx';
import { Rose } from '../rose.tsx';
import { startOnce } from '../tour/view.ts';

export function Auth({ query }: ViewProps) {
  const [mode, setMode] = useState(query.get('mode') === 'signup' ? 'signup' : 'login');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const name = useRef<HTMLInputElement>(null), pass = useRef<HTMLInputElement>(null), errId = useDomId();
  const signup = mode === 'signup';
  // Focus the first field with a mouse; on a phone that would throw the keyboard over the page.
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) name.current?.focus(); }, []);

  /** In by `come`, then back through the router, which sends a signed-in visitor on to a safe `next`. */
  async function enter(come: () => Promise<void>, field?: HTMLInputElement | null) {
    setBusy(true);
    try {
      await come();
      await navigate(location.pathname + location.search, { replace: true, force: true });
      startOnce(user.value);
    } catch (err) {
      setError((err as Error).message);
      field?.focus();
      field?.select();
    } finally {
      setBusy(false);
    }
  }
  function submit(e: Event) {
    e.preventDefault();
    setError('');
    const u = name.current?.value.trim() || '', p = pass.current?.value || '';
    if (!u || !p) {
      setError('Enter a username and a password.');
      return (u ? pass : name).current?.focus();
    }
    void enter(async () => {
      await (signup ? api.signup(u, p) : api.login(u, p));
      signedIn(await api.me());
    }, pass.current);
  }

  return (
    <div class="auth">
      <div class="auth-art"><Rose detail="full" /></div>
      <section class="auth-card">
        <h1 class="auth-title"><span class="kicker">The Gothic Folly</span>
          <svg class="wordmark" aria-hidden="true"><use href="#wordmark" /></svg>
          <span class="sr-only">Folly Studio</span></h1>
        <p class="auth-lede">Build a look for the Folly — its arches, spires and sixteen-petal rose window —
          watch it come to life, tune it, and send it to the playa.</p>
        <form class="auth-form" novalidate aria-describedby={errId} onSubmit={submit}>
          <Segments label="Log in or sign up" value={mode} set={(m) => { setMode(m); setError(''); }}
            options={[['login', 'Log in'], ['signup', 'Sign up']]} />
          <Field label="Username" stack>{(id) => <input id={id} ref={name} type="text" name="username"
            autocomplete="username" required autocapitalize="none" spellcheck={false}
            minlength={ACCOUNT.usernameMin} maxlength={ACCOUNT.usernameMax} />}
          </Field>
          <Field label="Password" stack hint={signup && <p class="field-hint">
            There is no email, so a forgotten password cannot be reset. Usernames are public in the gallery.</p>}>
            {(id) => <input id={id} ref={pass} name="password" type="password" required
              minlength={signup ? ACCOUNT.passwordMin : undefined}
              autocomplete={signup ? 'new-password' : 'current-password'} />}</Field>
          <p id={errId} class="form-error" role="alert" hidden={!error}>{error}</p>
          <button class={cx('btn wide', busy && 'busy')} type="submit" disabled={busy}>
            {signup ? 'Create account' : 'Log in'}</button>
        </form>
        <p class="auth-foot"><a href="/privacy">Privacy: what Studio keeps</a></p>
      </section>
    </div>);
}
