// npm run smoke: text params with `petals` and `cells` (petal-mask's Petals and Cells shown) are a rose and a petal to
// click, side by side, at a laptop's and a phone's size: a click flips one and rewrites the text; typed text relights.

import { drawn } from './drawn.js';
import { expect, openLook, SIZES, shot, test } from './studio.js';
import { libraryCode as code } from '../fixtures/patterns.js';

const look = { title: 'Picked petals', duration: 16, layers: [{ title: 'Rose', groups: ['rose-window'], modules: [
  { id: 'm1', kind: 'source', ref: 'bars', code: code('bars'), params: { direction: 'clockwise', bars: 4 } },
  { id: 'm2', kind: 'filter', ref: 'petal-mask', code: code('petal-mask'),
    params: { petals: '1-3 7 9-11 15', cells: '1-4 7-9 12-14' } },
] }] };

for (const [name, device] of Object.entries(SIZES)) {
  test.describe(`${name}`, () => {
    test.use(device);
    test('petal-mask\'s Petals and Cells shown are a rose and a petal to click', async ({ page, studio }, info) => {
      const snap = shot(page, info, name);
      await openLook(page, studio, `petals-${name}`, look);
      const pick = page.locator('.view-select:visible, .view-btn[data-view=rose]:visible').first();
      if (name === 'phone') await pick.selectOption('rose', { timeout: 30_000 });
      else await pick.click({ timeout: 30_000 });
      if (name === 'phone') await page.locator('.layer-name:visible').first().click({ timeout: 30_000 });
      if (name === 'phone') await page.locator('.phone-module-picker').click();
      await page.locator('.chain-name:visible', { hasText: /petal mask/i }).click({ timeout: 30_000 });
      const field = page.locator('.field.param', { hasText: 'Petals shown' });
      const text = field.locator('input.param-text'), petal = (n) => field.getByRole('checkbox', { name: `Petal ${n}`,
        exact: true });
      await expect(text).toHaveValue('1-3 7 9-11 15');
      await expect(petal(7)).toHaveAttribute('aria-checked', 'true');
      await expect(petal(8)).toHaveAttribute('aria-checked', 'false');
      const cells = page.locator('.field.param', { hasText: 'Cells shown' }), cell = (n) => cells.getByRole('checkbox',
        { name: `Cell ${n}`, exact: true });
      await expect(page.locator('.rose-pickers .field.param')).toHaveCount(2);
      await expect(cell(12)).toHaveAttribute('aria-checked', 'true');
      await expect(cell(5)).toHaveAttribute('aria-checked', 'false');
      await drawn(page);
      await snap('');
      await page.locator('.rose-pickers').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await snap('-field', {}, page.locator('.rose-pickers'));
      await cell(5).click();
      await expect(cells.locator('input.param-text')).toHaveValue('1-5 7-9 12-14');
      await cell(1).press(' ');
      await expect(cells.locator('input.param-text')).toHaveValue('2-5 7-9 12-14');

      await petal(8).click();
      await expect(text).toHaveValue('1-3 7-11 15');
      await petal(2).press('Enter');
      await expect(text).toHaveValue('1 3 7-11 15');
      await petal(2).press(' ');
      await expect(text).toHaveValue('1-3 7-11 15');
      await petal(2).press(' ');
      await text.fill('16-2, 5');
      await text.blur();
      await expect(petal(16)).toHaveAttribute('aria-checked', 'true');
      await expect(petal(5)).toHaveAttribute('aria-checked', 'true');
      await expect(petal(7)).toHaveAttribute('aria-checked', 'false');
      await snap('-typed');
    });
  });
}
