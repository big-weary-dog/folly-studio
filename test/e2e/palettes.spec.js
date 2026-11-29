// Vampire ball catalogue choices reach the saved look and its running preview.
import { readFile } from 'node:fs/promises';

import { drawn } from './drawn.js';
import { expect, openLook, shot, test } from './studio.js';
import { libraryCode } from '../fixtures/patterns.js';

test.use({ viewport: { width: 1366, height: 768 } });

test('vampire palettes: swatches, selection and preview', async ({ page, studio, errors }, info) => {
  const catalogue = JSON.parse(await readFile(new URL('../../public/data/palettes.json', import.meta.url), 'utf8'));
  const code = libraryCode('colour-wash');
  const look = await openLook(page, studio, 'vampire-palettes', {
    title: 'Vampire ball', chain: 2, duration: 30,
    layers: [{ id: 'l1', title: 'Vampire wash', modules: [
      { id: 'm1', kind: 'source', code, ref: 'colour-wash', params: { colours: 'all' } },
    ] }], globals: { palette: 'blood' },
  });
  await page.locator('.dock-tab[data-dock=look]').click();
  const panel = page.locator('.globals-palette');
  const seen = errors(page), snap = shot(page, info);
  for (const palette of ['blood', 'crimson', 'amethyst', 'requiem', 'dracula', 'gargoyle', 'nightshade']) {
    await panel.getByLabel('Palette', { exact: true }).selectOption(palette);
    const expected = catalogue.palettes.find((p) => p.name === palette);
    await expect(panel.locator('.swatch')).toHaveCount(9);
    await expect(panel.locator('.swatch').first()).toHaveAttribute('title', `low1 · ${expected.low[0]}`);
    await page.keyboard.press('Control+s');
    await expect(page.locator('.save-state')).toHaveText('Saved');
    const saved = await (await page.request.get(`${studio.origin}/api/looks/${look.id}`)).json();
    expect(saved.look.globals.palette.body).toEqual(expected.body);
    await expect(page.locator('canvas:visible').first()).toBeVisible();
    await drawn(page, 20);   // the changed palette has reached the sandbox and preview
    await snap(`${palette}-swatches`, {}, panel);
    await snap(`${palette}-preview`);
  }
  expect(seen).toEqual([]);
});
