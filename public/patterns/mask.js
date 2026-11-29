// Mask: hides what is above by an input source's brightness, or by its own. Hidden is transparent; Show the rest
// reverses it. By input with no input leaves the source alone. Petal mask hides by rose petals and cells.
const params = {
  by: { value: 'input', type: 'choice', options: ['input', 'self'], label: 'Mask by',
    help: 'Input masks by another source fed in; self by what is above (textures to shapes).' },
  amount: { value: 1, min: 0, max: 1, step: 0.01, label: 'Mask strength',
    help: 'How fully the masked part is hidden. Zero hides nothing; one makes it fully transparent.' },
  cutoff: { value: 0.35, min: 0, max: 1, step: 0.01, label: 'Brightness where it opens',
    help: 'The brightness the mask opens at. Low lets most through; high shows only the brightest parts.' },
  scatter: { value: 0, min: 0, max: 1, step: 0.01, label: 'Scatter',
    help: 'Gives each LED its own cutoff (Seed deals them). Zero: one cutoff; one: dim parts break into dots.' },
  softness: { value: 0.3, min: 0.01, max: 1, step: 0.01, label: 'Edge softness',
    help: 'How gradual the edge is, a share of brightness. Low cuts hard; high fades wide.' },
  invert: { value: false, type: 'toggle', label: 'Show the rest',
    help: 'Off shows it where the mask source is bright; on shows the rest.' },
  seed: { value: 1, min: 0, max: 99, step: 1, label: 'Seed',
    help: 'Deals Scatter\'s cutoffs. Each seed is different, always the same.' },
};

function filter(c, q, t, P, G, x) {
  const s = P.by === 'self' ? c : x;
  if (!s) return c;
  const b = (P.by === 'self' ? luma(s) : max(s[0], s[1], s[2])) * s[3];
  const cut = P.scatter > 0 ? P.cutoff + (rand(q.k, P.seed) - 0.5) * P.scatter : P.cutoff;
  let m = smoothstep(cut - P.softness / 2, cut + P.softness / 2, b);
  if (P.invert) m = 1 - m;
  c[3] *= 1 - P.amount * (1 - m);        // c is the chain's colour: change it and hand it back
  return c;
}
