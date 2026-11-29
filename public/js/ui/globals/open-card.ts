// A modulator's card on the Look panel, opened from elsewhere (a setting's ∿, a timeline lane): the dock shows
// Look, the card scrolls into view and its name takes focus.
import type { Studio } from '../studio/store.ts';

export function openCard(st: Studio, name: string) {
  st.showDock('look');
  st.reveal(`.mod-card[data-name="${CSS.escape(name)}"]`,
    (card) => card.querySelector<HTMLElement>('.macro-name')?.focus({ preventScroll: true }));
}
