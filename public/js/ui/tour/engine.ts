// The tutorial's engine (spec/studio "Tutorial"): which step is open, when it is done, and the flag kept on the account
// (PUT /api/me/tour). It mounts the overlay in a root of its own and reads the Studio only through tourView; it moves
// between pages only through navigate(), so unsaved edits are asked about.
import '../../../css/tour.css';

import { computed, effect, signal } from '@preact/signals';
import { h, render } from 'preact';

import { api } from '../../api.ts';
import { navigate, user } from '../session.ts';
import { SHOWN, tourView } from './view.ts';
import { tick, watchPage } from './anchors.ts';
import { Overlay } from './overlay.tsx';
import { PATH } from './path.ts';
import type { Ctx } from './types.ts';

/** The open step: its index, its `memo`, whether it has been judged on the Studio as set up, and whether it is done. */
export type Open = { i: number; memo: Record<string, unknown>; judged: boolean; done: boolean };
export const open = signal<Open | null>(null);
/** How long (ms) the ring and card stay on what was just done before moving to the next control: a pause, kept with
 * reduced motion too. */
export const PAUSE = 500;

export const ctx = computed((): Ctx => {
  void tick.value;
  return { v: tourView.value };
});
export const step = computed(() => (open.value ? PATH.steps[open.value.i] : null));

/** Seen, on the account and in this browser. Offline, the browser's flag keeps it from opening again here. */
function save() {
  try { localStorage.setItem(SHOWN, '1'); } catch { /* storage off: the account keeps it */ }
  const u = user.peek();
  if (!u || u.tour) return;
  user.value = { ...u, tour: { seen: true } };
  api.saveTour({ seen: true }).catch(() => {});
}

let root: HTMLElement | null = null, unwatch = () => {}, stop = () => {}, later = 0;
function mount() {
  if (root) return;
  root = Object.assign(document.createElement('div'), { id: 'tour', className: 'tour-root' });
  root.setAttribute('popover', 'manual');
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  document.body.append(root);
  render(h(Overlay, null), root);
  root.showPopover();
  unwatch = watchPage(root);
  stop = effect(check);
}

/** Close the tutorial. */
export function close() {
  clearTimeout(later);
  stop();
  unwatch();
  if (root) { render(null, root); root.remove(); root = null; }
  open.value = null;
}

/** Each change the step reads, on the Studio once it is set up: judge it once, then mark it done (and move on, unless
 * it waits for Next). A step its setup already met waits for Next, never rushed past. */
function check() {
  const o = open.value, c = ctx.value;
  if (!o || o.done || !c.v?.ready.value) return;
  const s = PATH.steps[o.i], done = s.done(c, o.memo);
  if (!o.judged) { open.value = { ...o, judged: true, done }; return; }
  if (!done) return;
  open.value = { ...o, done: true };
  if (!s.next) later = window.setTimeout(next, PAUSE);
}

const at = (i: number): Open => ({ i, memo: {}, judged: false, done: false });

/** Start the path at step 1, on its practice look; keeping unsaved edits (the app's Cancel) leaves it closed. */
export async function start() {
  close();
  await navigate(PATH.start);
  if (location.pathname + location.search !== PATH.start) return;
  mount();
  save();
  open.value = at(0);
}

export function next() {
  clearTimeout(later);
  const o = open.value;
  if (!o) return;
  if (o.i + 1 < PATH.steps.length) open.value = at(o.i + 1);
  else close();
}
