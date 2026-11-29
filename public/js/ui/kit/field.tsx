// Labelled fields and switches, and what a page shows until its data comes.
import { type ComponentChildren } from 'preact';

import { cx, useDomId } from './format.ts';
import { Check } from './inputs.tsx';

/** A `.field`, one row: its label, then the control (given the label's id), or a read-only value. A label too long
 * for the label column takes its own line; `stack` always does, for what one line cannot hold (multi-line text). */
export function Field({ label, children, hint, stack, class: cls, title, tour }: { label: ComponentChildren;
  children: ComponentChildren | ((id: string) => ComponentChildren); hint?: ComponentChildren; stack?: boolean;
  class?: string; title?: string; tour?: string }) {
  const id = useDomId(), control = typeof children === 'function';
  return (
    <div class={cx('field', stack && 'stack', cls)} title={title} data-tour={tour}>
      {control ? <label for={id}>{label}</label> : <span>{label}</span>}
      <div class="field-control">{control ? children(id) : children}</div>{hint}</div>);
}

/** A labelled switch (a checkbox) showing `checked`, which only the caller's state changes. */
export const Switch = ({ label, class: cls, checked, disabled, title, onChange }: { label: string; class: string;
  checked: boolean; disabled?: boolean; title?: string; onChange: (on: boolean) => void }) =>
  <Field label={label} class={cx('toggle', cls)} title={title}>{(id) => <Check class="switch" id={id} checked={checked}
    disabled={disabled} set={onChange} />}
  </Field>;

/** What a page shows until its data comes: Loading…, or why it failed. */
export const Pending = ({ error, hidden }: { error: string; hidden?: boolean }) => (
  <p class={error ? 'form-error' : 'pane-hint'} role={error ? 'alert' : undefined} hidden={hidden}>
    {error || 'Loading…'}</p>);
