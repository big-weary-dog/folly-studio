// npm run smoke, too: the Studio's side at a laptop's size. Layers and Settings split the column; each folds to its
// head by its title (the other takes the column); the divider sizes the split; the view is kept per browser.
// Screenshots of each land in the test's output folder.
import { blankStudio, expect, signupIn, test } from './studio.js';

test.use({ viewport: { width: 1366, height: 768 } });

test('layers and settings fold, resize and stay so', async ({ page, studio }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (step) => page.screenshot({ path: info.outputPath(`${step}.png`), timeout: 60_000 });
  await signupIn(page.request, studio.origin, 'side-laptop');
  await blankStudio(page, studio.origin);
  await page.locator('.save-btn:visible').click();      // saved, so a reload keeps it
  await expect(page).toHaveURL(/\/studio\/[\w-]+$/);

  const side = page.locator('.side'), list = page.locator('.layer-list'), params = page.locator('.params-wrap');
  await expect(list).toBeVisible({ timeout: 30_000 });
  await expect(params).toBeVisible();
  await shot('1-normal');

  const layers = page.getByRole('button', { name: 'Layers', exact: true });
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await layers.click();            // its title folds it: Settings takes the column
  await expect(side).toHaveAttribute('data-side', 'params');
  await expect(layers).toHaveAttribute('aria-expanded', 'false');
  await expect(list).toBeHidden();
  await expect(params).toBeVisible();
  await shot('2-layers-folded');
  await layers.click();            // and unfolds it back to the split
  await expect(side).toHaveAttribute('data-side', 'split');

  await settings.click();
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(params).toBeHidden();
  await expect(list).toBeVisible();
  await shot('3-settings-folded');
  await page.reload();
  await expect(side).toHaveAttribute('data-side', 'layers');
  await settings.click();
  await expect(side).toHaveAttribute('data-side', 'split');
  await expect(params).toBeVisible();

  const bar = page.locator('.side-divider'), box = await bar.boundingBox();
  const before = (await page.locator('.pane-layers').boundingBox()).height;
  await page.mouse.move(box.x + box.width / 2, box.y + 3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 120, { steps: 4 });
  await page.mouse.up();
  expect((await page.locator('.pane-layers').boundingBox()).height).toBeGreaterThan(before + 80);
  await shot('4-resized');
  for (const width of [1366, 1100]) {     // the heads fit the side: nothing pushed out of sight
    await page.setViewportSize({ width, height: 768 });
    for (const head of await page.locator('.side .pane-head').all()) {
      expect(await head.evaluate((h) => h.scrollWidth - h.clientWidth)).toBe(0);
    }
  }
  await shot('5-at-1100');
  expect(errors).toEqual([]);
});
