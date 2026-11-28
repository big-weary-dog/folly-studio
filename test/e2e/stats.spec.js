// npm run smoke, too: Admin → Stats (spec/http "Stats") at a laptop's and a phone's size: today's counts after a
// few page loads on laptop, in the table's first row; phone keeps health, queues and Refresh. Screenshots land in STATS_SHOTS when set, else the
// test's output folder.
import path from 'node:path';

import { expect, signupIn, test } from './studio.js';

test.use({ serverOptions: { admins: 'stats-admin-390,stats-admin-1366' } });

for (const width of [390, 1366]) {
  test(`stats at ${width}`, async ({ page, studio }, info) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width, height: width < 600 ? 844 : 768 });
    const request = page.context().request;
    await signupIn(request, studio.origin, `stats-admin-${width}`);
    await page.goto(`${studio.origin}/gallery`);
    await page.goto(`${studio.origin}/admin/stats`);
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
    if (width < 900) {
      await expect(page.getByText(/^Up \d+ min/)).toBeVisible();
      await expect(page.getByText(/Waiting now:/)).toBeVisible();
      await expect(page.locator('.stats-table,.stats-slow')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Admin page' })).toHaveValue('stats');
      await page.getByRole('button', { name: 'Refresh' }).click();
      await expect(page.getByText(/^Up \d+ min/)).toBeVisible();
      expect(errors).toEqual([]);
      return;
    }
    // Day, Visitors, Signed in, Pages, Requests, Errors, Slow
    const today = (col) => page.locator('.stats-table tbody tr').first().locator('th, td').nth(col);
    await expect(today(1)).not.toHaveText('0');
    await expect(today(3)).not.toHaveText('0');
    await expect(page.getByText(/^Up \d+ min/)).toBeVisible();
    await expect(page.locator('.stats-table tbody tr')).toHaveCount(1);
    const before = Number(await today(4).textContent());
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(today(4)).not.toHaveText(String(before));
    await expect(page.locator('[data-tab=stats]')).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ fullPage: true, path: process.env.STATS_SHOTS
      ? path.join(process.env.STATS_SHOTS, `stats-${width}.png`) : info.outputPath('stats.png') });
    expect(errors).toEqual([]);
  });
}
