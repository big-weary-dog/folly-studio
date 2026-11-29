// The Studio's menus (Export, a phone's Look details and layer menu): platform popovers, as the user menu is, so
// Escape and a click away close them. Each opens under its button.

type Toggle = { newState: string; currentTarget: HTMLElement };

/** Places a menu (as it opens) under the button that opens it, its `edge` level with the button's. */
export function placeMenu(e: Toggle, edge: 'left' | 'right') {
  const r = document.querySelector(`[popovertarget="${e.currentTarget.id}"]`)?.getBoundingClientRect();
  if (e.newState !== 'open' || !r) return;
  const s = e.currentTarget.style;
  s.top = `${r.bottom + 6}px`;
  if (edge === 'left') s.left = `${Math.max(8, r.left)}px`;
  else s.right = `${Math.max(8, innerWidth - r.right)}px`;
}

/** A pick (a button in it, not a toggle such as Solo) closes the menu. */
export const closeOnPick = (e: { target: EventTarget | null; currentTarget: HTMLElement }) => {
  if ((e.target as Element).closest('button:not([aria-pressed])')) e.currentTarget.hidePopover();
};
