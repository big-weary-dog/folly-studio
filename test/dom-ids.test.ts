// @vitest-environment happy-dom
// A labelled field's id is unique across render roots (a dialog or the drawer is a root of its own, where Preact's
// useId would repeat the app's ids) and kept across its re-renders.
import assert from 'node:assert/strict';

import { h, render } from 'preact';
import { test } from 'vitest';

import { Field } from '../public/js/ui/kit/field.tsx';

const field = (label: string) => h(Field, { label, children: (id: string) => h('input', { id }) });
const ids = (root: Element) => [...root.querySelectorAll('input')].map((el) => el.id);

test('fields in two render roots get different ids, each kept when its root renders again', () => {
  const a = document.body.appendChild(document.createElement('div'));
  const b = document.body.appendChild(document.createElement('div'));
  render(h('div', null, field('One'), field('Two')), a);
  render(h('div', null, field('Three')), b);
  const first = [...ids(a), ...ids(b)];
  assert.equal(new Set(first).size, 3);
  assert.ok(first.every(Boolean));
  assert.equal(a.querySelector('label')?.htmlFor, first[0]);
  render(h('div', null, field('One again'), field('Two')), a);
  assert.deepEqual(ids(a), first.slice(0, 2));
});
