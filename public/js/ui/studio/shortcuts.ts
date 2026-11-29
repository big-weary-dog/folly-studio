// The Studio's keys: Ctrl/⌘+S saves; Ctrl/⌘+Z undoes and Ctrl/⌘+Shift+Z (or Ctrl+Y) redoes, unless a text field has
// them (its own undo); Space plays or pauses unless a control or a dialog has it. A drag or a field's typing ending
// seals the step it made.
import type { Preview } from './preview.ts';
import type { Studio } from './store.ts';

/** Listens on the page: the returned function stops. */
export function bindShortcuts(st: Studio, pv: Preview) {
  const onKey = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, t = e.target as Element;
    if (mod && k === 's') {   // the focused field's typing counts: its change commits as leaving it would
      e.preventDefault();
      const field = document.activeElement;
      if (field instanceof HTMLElement && field.closest('input, select, textarea')) { field.blur(); field.focus(); }
      st.save();
      return;
    }
    if (mod && (k === 'z' || k === 'y') && !t.closest?.('input, textarea, select, [contenteditable], dialog')) {
      e.preventDefault();
      if (k === 'z' && !e.shiftKey) st.undo();
      else st.redo();
      return;
    }
    if (e.key !== ' ' || t.closest?.('button, input, select, textarea, [contenteditable], dialog')) return;
    e.preventDefault();
    pv.setPlaying(!st.playing.peek());
  };
  const seal = () => st.history.seal();
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerup', seal);
  document.addEventListener('focusout', seal);
  return () => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerup', seal);
    document.removeEventListener('focusout', seal);
  };
}
