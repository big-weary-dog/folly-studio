// The Studio's menus (Export, a phone's Look details and layer menu): platform popovers, as the user menu is, so
// Escape and a click away close them. Each opens under its button.
import { useState } from 'preact/hooks';

import { randomId } from '../kit/format.ts';

type Toggle = { newState: string; currentTarget: HTMLElement };

/** A menu's id: not useId, whose ids repeat in the drawer's and dialogs' own render roots (a label there would name
 * the menu). */
export const useMenuId = () => useState(() => randomId('menu-'))[0];

/** Places a menu (as it opens) under the button that opens it, its `edge` level with the button's, kept on screen. */
export function placeMenu(e: Toggle, edge: 'left' | 'right') {
  const pop = e.currentTarget, r = document.querySelector(`[popovertarget="${pop.id}"]`)?.getBoundingClientRect();
  if (e.newState !== 'open' || !r) return;
  pop.style.top = `${r.bottom + 6}px`;
  // Shown by the next frame, which comes before it paints: its width is known then.
  requestAnimationFrame(() => {
    const room = innerWidth - pop.offsetWidth - 8, left = edge === 'left' ? r.left : r.right - pop.offsetWidth;
    pop.style.left = `${Math.max(8, Math.min(left, room))}px`;
  });
}

/** A pick (a button in it, not a toggle such as Solo) closes the menu. */
export const closeOnPick = (e: { target: EventTarget | null; currentTarget: HTMLElement }) => {
  if ((e.target as Element).closest('button:not([aria-pressed])')) e.currentTarget.hidePopover();
};
