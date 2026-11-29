// The reason a curator gives for approving frames that fail the flash check: from Check & bake (bake.tsx) and the
// gallery's Approve (approve.tsx).
import { askText } from '../kit/dialog.tsx';

/** A curator's reason for approving frames that fail the flash check (3–500 characters), or undefined. */
export const askWhy = (found: string) => askText({ title: 'Approve despite flashing?', label: 'Why is this flashing '
  + 'acceptable?', ok: 'Approve', min: 3, text: `${found} Approving it lets it play on the Folly. Your reason stays on `
  + 'the look, with your name.' });
