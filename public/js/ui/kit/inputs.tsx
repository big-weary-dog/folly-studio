// Inputs whose value the caller's state decides: a checkbox, and a field that commits what is typed when it changes.
import { useRef } from 'preact/hooks';

type Attrs = { id?: string; class?: string; title?: string; disabled?: boolean; 'aria-label'?: string;
  'data-tour'?: string };

/** A checkbox showing `checked`, which only the caller's state changes: a refused change shows as none. */
export const Check = ({ checked, set, ...attrs }: Attrs & { checked: boolean; indeterminate?: boolean;
  set: (on: boolean) => void }) =>
  <input type="checkbox" {...attrs} checked={checked}
    onChange={(e) => { const on = e.currentTarget.checked; e.currentTarget.checked = checked; set(on); }} />;

/** A field showing `value` (never over what is being typed) that commits the trimmed text when it changes; Enter
 * leaves it. A commit that returns false puts `value` back. */
export function CommitInput({ value, commit, type = 'text', ...attrs }: Attrs & { value: string;
  commit: (typed: string) => boolean; type?: 'text' | 'number'; maxlength?: number; spellcheck?: boolean;
  placeholder?: string; inputMode?: 'decimal'; min?: number; max?: number; step?: number }) {
  const ref = useRef<HTMLInputElement>(null);
  // One type at a time: Preact's types tell an input's attributes apart by a literal `type`.
  return <input type={type as 'text'} {...attrs} ref={ref} value={ref.current && document.activeElement === ref.current
    ? undefined : value} onChange={(e) => {
      const el = e.currentTarget;
      if (!commit(el.value.trim())) el.value = value;
    }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
