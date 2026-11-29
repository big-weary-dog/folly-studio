// Pure: a `petals` or `cells` text param's picks (SPEC "Pattern code"), read for the pickers and written back.

/** A `petals` or `cells` text param's picks (SPEC "Pattern code"), as petal-mask reads them: which of n its numbers
 *  (1–n) and runs (`a-b`, wrapping past n) name. */
export function readPicks(text: string, n: number) {
  const on = Array<boolean>(n).fill(false);
  for (const w of text.split(/[\s,]+/)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(w), a = m ? Number(m[1]) : 0, b = m?.[2] ? Number(m[2]) : a;
    if (a < 1 || a > n || b < 1 || b > n) continue;
    for (let i = a - 1; ; i = (i + 1) % n) {
      on[i] = true;
      if (i === b - 1) break;
    }
  }
  return on;
}

/** Picks as the pickers write them: sorted, runs of three or more as `a-b`. */
export function writePicks(on: readonly boolean[]) {
  const out: string[] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    let j = i;
    while (j < on.length - 1 && on[j + 1]) j++;
    out.push(j - i > 1 ? `${i + 1}-${j + 1}` : j > i ? `${i + 1} ${j + 1}` : `${i + 1}`);
    i = j;
  }
  return out.join(' ');
}
