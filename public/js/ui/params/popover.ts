// Where a popover opens beside its button.

/** Places popover `e.currentTarget` (as it opens) beside `btn`, the button that opens it, `width` px wide (CSS sets
 * it; nothing is measured); a phone's is a sheet (CSS). In the side panel: to its left, over the 3D view, level with
 * the button, so it never covers the panel. Elsewhere: below the button, or above it when the room is there. */
export function placePopover(e: { newState: string; currentTarget: HTMLElement }, btn: HTMLElement | null,
  width: number, narrow: boolean) {
  const s = e.currentTarget.style;
  if (e.newState !== 'open' || narrow || !btn) { s.top = s.left = s.bottom = s.maxHeight = ''; return; }
  const r = btn.getBoundingClientRect(), side = btn.closest('.side')?.getBoundingClientRect();
  if (side && side.left >= width + 16) {
    const top = Math.max(8, Math.min(r.top, innerHeight - 420));
    Object.assign(s, { left: `${side.left - width - 8}px`, top: `${top}px`, bottom: '',
      maxHeight: `${innerHeight - top - 8}px` });
    return;
  }
  const below = innerHeight - r.bottom, up = below < 300 && r.top > below;
  s.left = `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`;
  s.top = up ? '' : `${r.bottom + 4}px`;
  s.bottom = up ? `${innerHeight - r.top + 4}px` : '';
  s.maxHeight = `${(up ? r.top : below) - 12}px`;
}
