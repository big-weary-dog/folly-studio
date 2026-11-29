// npm run smoke: a text param with `lines` (rhythm's Pattern) shows a line per place, stacked and in monospace, at a
// laptop's and a phone's size; what it stores is still the lines with spaces between.

import { expect, openLook, SIZES, shot, test } from './studio.js';
import { libraryCode as code } from '../fixtures/patterns.js';

const PATTERN = 'X...X...X...X... ..x...x...x...x. x.x.x.x.x.x.x.x.';
const look = { title: 'Drums', duration: 16, bpm: 120, layers: [{ title: 'Kit', modules: [
  { id: 'm1', kind: 'source', ref: 'bars', code: code('bars') },
  { id: 'm2', kind: 'filter', ref: 'rhythm', code: code('rhythm'),
    params: { pattern: PATTERN, tag: 'tower arch rose' } },
] }] };

for (const [name, device] of Object.entries(SIZES)) {
  test.describe(`${name}`, () => {
    test.use(device);
    test('rhythm\'s Pattern is a line per place', async ({ page, studio }, info) => {
      const snap = shot(page, info, name);
      await openLook(page, studio, `lines-${name}`, look);
      if (name === 'phone') await page.locator('.layer-name:visible').first().click({ timeout: 30_000 });
      if (name === 'phone') await page.locator('.phone-module-picker').click();
      await page.locator('.chain-name:visible', { hasText: /rhythm/i }).click({ timeout: 30_000 });
      const field = page.locator('.field.param', { hasText: 'Pattern' });
      await field.scrollIntoViewIfNeeded();
      await snap('');
      await snap('-field', {}, field);

      const box = field.locator('textarea.param-lines');
      await expect(box).toHaveValue(PATTERN.split(' ').join('\n'));
      const m = await box.evaluate((el) => ({ font: getComputedStyle(el).fontFamily,
        scroll: el.scrollWidth - el.clientWidth, rows: el.rows }));
      expect(m.font).toMatch(/mono/i);
      expect(m.scroll, '16 steps fit unscrolled').toBeLessThanOrEqual(1);
      expect(m.rows).toBeGreaterThanOrEqual(3);

      await box.fill('X.......\n\n  ..x.....  \nx.x.x.x.');   // blank lines and stray spaces fold away
      await box.blur();
      const saved = await page.evaluate(() => document.querySelector('textarea.param-lines').value);
      expect(saved).toBe('X.......\n..x.....\nx.x.x.x.');
    });
  });
}
