// What this browser remembers: preferences, a visitor's work, the tutorial's and a reload's markers. With storage off
// (private mode, say), each reads as its `init` and keeps nothing.

type Options<T> = { session?: boolean; text?: (v: T) => string };

/** A value kept under `key`, in localStorage (`session`: this tab's sessionStorage). get() reads it now: `parse` takes
 * the stored text (undefined, or a throw: not one of its values), and nothing stored reads as `init`. set() keeps
 * one as `text` writes it (default String), true when kept; drop() forgets it. */
export function persisted<T>(key: string, parse: (text: string) => T | undefined, init: T,
  { session = false, text = String }: Options<T> = {}) {
  const area = () => (session ? sessionStorage : localStorage);
  return {
    get(): T {
      try {
        const s = area().getItem(key);
        return s === null ? init : parse(s) ?? init;
      } catch { return init; }
    },
    set(v: T) {
      try { area().setItem(key, text(v)); return true; } catch { return false; }
    },
    drop() {
      try { area().removeItem(key); } catch { /* nothing kept */ }
    },
  };
}

/** An on/off kept as '1' or '0'. */
export const flag = <T extends boolean | null = boolean>(key: string, init: T, o: { session?: boolean } = {}) =>
  persisted<boolean | T>(key, (s) => (s === '1' ? true : s === '0' ? false : undefined), init,
    { ...o, text: (on) => (on ? '1' : '0') });

/** One of `of`, kept by name. */
export const choice = <T extends string>(key: string, of: readonly T[], init: T) =>
  persisted<T>(key, (s) => (of.includes(s as T) ? s as T : undefined), init);
