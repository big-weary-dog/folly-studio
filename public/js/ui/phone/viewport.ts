// The phone breakpoint, the one place that reads it, including resizing a page between phone and laptop.
import { useEffect, useState } from 'preact/hooks';

const PHONE_QUERY = '(max-width: 899px)';
let query: MediaQueryList | undefined;
/** The phone layout's media query (≤ 899 px wide; spec/studio "Phones"), read on first use: a module that imports
 * this loads without a browser. */
export const phoneQuery = () => (query ??= matchMedia(PHONE_QUERY));

export function usePhone() {
  const [phone, setPhone] = useState(() => phoneQuery().matches);
  useEffect(() => {
    const q = phoneQuery(), change = () => setPhone(q.matches);
    q.addEventListener('change', change);
    return () => q.removeEventListener('change', change);
  }, []);
  return phone;
}
