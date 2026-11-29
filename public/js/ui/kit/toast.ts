// Toasts: a list of messages, each closing itself after `timeout` ms (0: never) unless the pointer rests on it.
import { signal, type Signal } from '@preact/signals';

import { reducedMotion } from './format.ts';

export type ToastKind = 'info' | 'ok' | 'warn' | 'error';
/** How long each kind shows, and one with an action at least ACTION_MS, time to press it. */
const KIND_MS: Record<ToastKind, number> = { info: 4200, ok: 2500, warn: 8000, error: 9000 };
const ACTION_MS = 8000;
interface ToastOptions { kind?: ToastKind; timeout?: number; action?: { label: string; onClick: () => void } }
export interface ToastItem extends ToastOptions {
  id: number; message: string; leaving: Signal<boolean>; close(): void; hold(): void; release(): void;
}
/** The toasts showing (Toasts draws them). */
export const toasts = signal<ToastItem[]>([]);
let toastId = 0;
/** The last 50 toasts shown, oldest first, for bug reports. */
export const toastHistory: { at: string; kind: ToastKind; message: string }[] = [];

/** Shows a message; returns its close(). */
export function toast(message: string, { kind = 'info', action, ...o }: ToastOptions = {}) {
  const timeout = o.timeout ?? Math.max(KIND_MS[kind], action ? ACTION_MS : 0);
  let timer = timeout ? setTimeout(close, timeout) : 0;
  const t: ToastItem = { id: ++toastId, message, kind, action, leaving: signal(false), close,
    hold() { clearTimeout(timer); timer = 0; },
    release() { if (timeout && !timer) timer = setTimeout(close, 1800); } };
  function close() {
    clearTimeout(timer);
    t.leaving.value = true;
    setTimeout(() => { toasts.value = toasts.value.filter((x) => x !== t); }, reducedMotion() ? 0 : 180);
  }
  toasts.value = [...toasts.value, t];
  toastHistory.push({ at: new Date().toISOString(), kind, message });
  if (toastHistory.length > 50) toastHistory.shift();
  return close;
}

/** Says what failed: err's message after `prefix`, as an error toast. */
toast.fail = (err: unknown, prefix = '', o: Omit<ToastOptions, 'kind'> = {}) =>
  toast(`${prefix}${(err as Error).message}`, { ...o, kind: 'error' });
