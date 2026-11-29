// A param's row (params.tsx, picks.tsx, picture-row.tsx): its label and control, its help, and ↺ to reset it. Unused,
// the reset keeps its place (hidden), and a missing clock, ∿ or ⓘ a Slot: the rows line up in columns.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

import { cx } from '../kit/format.ts';
import { Field } from '../kit/field.tsx';

/** An empty button's place in a param's row, so the rows' boxes and buttons line up in columns. */
export const Slot = () => <span class="param-slot" aria-hidden="true" />;

/** A param's help as its row shows it: hover text, or an ⓘ and the text it opens. */
export type Help = { title?: string; button?: ComponentChildren; hint?: ComponentChildren };

/** A param's help (SPEC "Pattern code"): its row's hover text; on a touch screen, an ⓘ that opens it under the row. */
export function useHelp(label: string, help: string | undefined, narrow: boolean): Help {
  const [open, setOpen] = useState(false);
  if (!help) return narrow ? { button: <Slot /> } : {};
  if (!narrow) return { title: help };
  return { hint: open && <p class="field-hint param-help">{help}</p>,
    button: <button type="button" class="param-info" aria-expanded={open} aria-label={`About ${label}`}
      onClick={() => setOpen(!open)}>ⓘ</button> };
}

/** The row: `children` given the label's id, then the help's ⓘ and ↺ (`unused` when the param is at its default). */
export const ParamRow = ({ label, class: cls, help, tour, unused, reset, children }: { label: string;
  class?: string; help: Help; tour?: string; unused: boolean; reset: () => void;
  children: (id: string) => ComponentChildren }) =>
  <Field label={label} class={cx('param end', cls)} title={help.title} hint={help.hint} tour={tour}>
    {(id) => <>{children(id)}{help.button}
      <button type="button" class={cx('param-reset', unused && 'unused')} title="Reset to default"
        aria-label={`Reset ${label} to default`} onClick={reset}>↺</button></>}</Field>;
