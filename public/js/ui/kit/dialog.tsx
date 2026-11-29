// Modal dialogs: one with any body, a yes-or-no question, and text asked for.
import { type ComponentChildren, render } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { Field } from './field.tsx';
import { cx, randomId } from './format.ts';

interface DialogOptions<T> {
  title: string; className?: string; dismissable?: boolean; onClose?: (result: T | undefined) => void;
  /** The dialog's body (hooks belong in a component it renders); close(value) resolves the dialog. */
  body: (close: (value?: T) => void) => ComponentChildren;
}

/** A modal <dialog>; resolves with what close() was given (undefined when dismissed). */
export function openDialog<T>({ title, className, dismissable = true, onClose, body }: DialogOptions<T>) {
  return new Promise<T | undefined>((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    let result: T | undefined, dlg: HTMLDialogElement | null = null;
    const close = (value?: T) => { result = value; if (dlg?.open) dlg.close(); };
    const closed = () => { render(null, host); host.remove(); onClose?.(result); resolve(result); };
    function Dialog() {
      // Not useId: this is a render root of its own, whose ids would repeat the app's.
      const ref = useRef<HTMLDialogElement>(null), [titleId] = useState(() => randomId('dlg-'));
      useLayoutEffect(() => { dlg = ref.current; dlg?.showModal(); }, []);
      return (
        <dialog ref={ref} class={cx('dialog', className)} aria-labelledby={titleId} onClose={closed}
          onCancel={(e) => { if (!dismissable) e.preventDefault(); }}>
          <header class="dialog-head">
            <h2 id={titleId}>{title}</h2>
            {dismissable && <button class="icon-btn" type="button" aria-label="Close" onClick={() => close()}>
              ×</button>}
          </header>
          <div class="dialog-body">{body(close)}</div>
        </dialog>);
    }
    render(<Dialog />, host);
  });
}

/** A dialog's foot: `children` (a status) first, then Cancel and `ok`, a form's submit unless `onOk` is given. */
export const DialogActions = ({ ok, cancel, onOk, danger, disabled, children }: { ok: string; cancel: () => void;
  onOk?: () => void; danger?: boolean; disabled?: boolean; children?: ComponentChildren }) => (
  <div class="dialog-actions">{children}
    <button class="btn ghost" type="button" onClick={cancel}>Cancel</button>
    <button class={cx('btn', danger ? 'danger' : 'primary')} type={onOk ? 'button' : 'submit'} autofocus={!!onOk}
      disabled={disabled} onClick={onOk}>{ok}</button>
  </div>);

export function confirmDialog(message: string, { title = 'Are you sure?', ok = 'OK', danger = false } = {}) {
  return openDialog<boolean>({ title, body: (close) => <>
    <p class="dialog-text">{message}</p>
    <DialogActions ok={ok} danger={danger} cancel={() => close(false)} onOk={() => close(true)} />
  </> }).then(Boolean);
}

/** Text asked for in a dialog, `min`–`max` characters, trimmed; undefined when cancelled. */
export function askText({ title, text, label, ok, min = 1, max = 500 }: { title: string; text: ComponentChildren;
  label: string; ok: string; min?: number; max?: number }) {
  return openDialog<string>({ title, body: (close) => <AskText text={text} label={label} ok={ok} min={min} max={max}
    close={close} /> });
}

function AskText({ text, label, ok, min, max, close }: { text: ComponentChildren; label: string; ok: string;
  min: number; max: number; close: (text?: string) => void }) {
  const [value, setValue] = useState('');
  return <form class="details-form" onSubmit={(e) => { e.preventDefault(); close(value.trim()); }}>
    <p class="dialog-text">{text}</p>
    <Field label={label} stack>{(id) => <textarea id={id} rows={3} required minlength={min} maxlength={max}
      value={value} onInput={(e) => setValue(e.currentTarget.value)} />}</Field>
    <DialogActions ok={ok} cancel={() => close()} />
  </form>;
}
