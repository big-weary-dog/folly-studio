// The toasts showing, drawn at the page's foot.
import { cx } from './format.ts';
import { toasts } from './toast.ts';

export const Toasts = () => (
  <div id="toasts" class="toasts" aria-live="polite">
    {toasts.value.map((t) => (
      <div key={t.id} class={cx('toast', `toast-${t.kind}`, t.leaving.value && 'leaving')}
        role={t.kind === 'error' ? 'alert' : 'status'} onPointerEnter={t.hold} onPointerLeave={t.release}>
        <span class="toast-msg">{t.message}</span>
        {t.action && <button class="btn small ghost" type="button"
          onClick={() => { t.action?.onClick(); t.close(); }}>{t.action.label}</button>}
        <button class="toast-close" type="button" aria-label="Dismiss" onClick={t.close}>×</button>
      </div>))}
  </div>);
