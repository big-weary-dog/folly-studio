// Small helpers every view shares: class names, words, times, sizes, ids and downloads.
import { useState } from 'preact/hooks';

/** Class names, skipping the falsy ones. */
export const cx = (...names: unknown[]) => names.filter(Boolean).join(' ');
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** n and a word, plural unless n is 1: '1 look', '3 looks'. */
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const humanize = (key: string) => String(key).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  .replace(/^./, (c) => c.toUpperCase());

/** What a look with no title is called, and a look's title as shown. */
export const UNTITLED = 'Untitled look';
export const titleOf = (look: { title?: string }) => look.title || UNTITLED;

export function randomId(prefix = 'l') {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return prefix + a[0].toString(36) + a[1].toString(36).slice(0, 3);
}

/** A component's element id, kept across its renders. Not Preact's useId, which counts within a render root: the
 * dialogs and the drawer are roots of their own, so its ids repeat the app's (a label there would name a control
 * here). */
export const useDomId = (prefix = 'id-') => useState(() => randomId(prefix))[0];

export function timeAgo(when?: string | number) {
  const t = typeof when === 'number' ? when : Date.parse(when ?? '');
  if (!Number.isFinite(t)) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const d = Math.round(hrs / 24);
  if (d < 14) return `${d} d ago`;
  return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Bytes as decimal megabytes: '2.4 MB', '310 MB'. */
export const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e8 ? 1 : 0)} MB`;

export function slugify(s: string, fallback = 'look') {
  const slug = String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60);
  return slug || fallback;
}

export function download(data: BlobPart, filename: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
