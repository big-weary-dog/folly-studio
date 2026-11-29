// One tolerance check for numbers and colours.
import assert from 'node:assert/strict';

/** Asserts `a` is within `eps` of `b`: two numbers, or two lists of them item by item. */
export function near(a, b, eps = 1e-9, what = '') {
  const as = typeof a === 'number' ? [a] : Array.from(a), bs = typeof b === 'number' ? [b] : Array.from(b);
  assert.equal(as.length, bs.length, `${what}${what && ': '}${a} ≉ ${b}`);
  as.forEach((v, i) => assert.ok(Math.abs(v - bs[i]) <= eps, `${what}${what && ': '}${a} ≉ ${b}`));
}
