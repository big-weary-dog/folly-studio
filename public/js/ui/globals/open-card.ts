// A modulator's card on the Look panel, opened from elsewhere (a setting's ∿, a timeline lane): the dock shows
// Look, the card scrolls into view and its name takes focus.
import type { Studio } from '../studio/store.ts';

export function openCard(st: Studio, name: string) {
  st.showDock('look');
  let tries = 20;
  const find = () => {
    const card = document.querySelector(`.mod-card[data-name="${CSS.escape(name)}"]`);
    if (!card) { if (--tries) requestAnimationFrame(find); return; }
    card.scrollIntoView({ block: 'nearest' });
    card.querySelector<HTMLElement>('.macro-name')?.focus({ preventScroll: true });
  };
  requestAnimationFrame(find);
}
