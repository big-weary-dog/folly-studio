// Preferences remembered in this browser.

/** A remembered preference: pref(key) reads it, pref(key, value) stores it. */
export function pref(key: string, value?: string): string | null {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* private mode etc. */ }
  return null;
}
