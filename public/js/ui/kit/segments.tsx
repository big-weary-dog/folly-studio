// A group of buttons, the one for the value pressed: windows on a came (`.seg`), or small pills (`.seg-pills`).
import type { ComponentChildren } from 'preact';

import { cx } from './format.ts';

type Option<T> = readonly [T, ComponentChildren, ...unknown[]];

/** A button per option ([value, words]); a press sets its value. `btn` and `attrs` add to each button, `children`
 * follow them in the group. */
export function Segments<T extends string>({ label, options, value, set, pills, class: cls, btn, attrs, disabled,
  tour, children }: { label: string; options: readonly Option<T>[]; value: T | null; set: (v: T) => void;
  pills?: boolean; class?: string; btn?: string; attrs?: (v: T) => Record<string, string>; disabled?: boolean;
  tour?: string; children?: ComponentChildren }) {
  return <div class={cx(pills ? 'seg-pills' : 'seg', cls)} role="group" aria-label={label} data-tour={tour}>
    {options.map(([v, text]) => <button key={v} type="button" class={cx(pills ? 'btn small seg-pill' : 'seg-btn', btn)}
      aria-pressed={value === v} disabled={disabled} {...attrs?.(v)} onClick={() => set(v)}>{text}</button>)}
    {children}</div>;
}
