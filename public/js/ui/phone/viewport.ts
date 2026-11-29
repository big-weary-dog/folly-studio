// The phone breakpoint, the one place that reads it, including resizing a page between phone and laptop.
import { useEffect, useState } from 'preact/hooks';

/** The phone layout's media query (≤ 899 px wide; spec/studio "Phones"). */
export const PHONE = matchMedia('(max-width: 899px)');

export function usePhone() {
  const [phone, setPhone] = useState(() => PHONE.matches);
  useEffect(() => {
    const change = () => setPhone(PHONE.matches);
    PHONE.addEventListener('change', change);
    return () => PHONE.removeEventListener('change', change);
  }, []);
  return phone;
}
