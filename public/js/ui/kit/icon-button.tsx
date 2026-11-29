// A button that is one glyph or a word or two, named by its label (also its hover text unless `title` says more).
import type { MouseEventHandler } from 'preact';

export const IconButton = ({ text, label, title = label, class: cls, tour, ...attrs }: { text: string;
  label: string; title?: string; class?: string; tour?: string; disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement> }) =>
  <button type="button" class={cls ?? 'icon-btn'} aria-label={label} title={title} data-tour={tour} {...attrs}>
    {text}</button>;
