// npm run smoke, too: where bakes run (spec/frames "Where bakes run"), on a real render box. An admin sees on Admin →
// Stats that it runs and throttles baking; with baking off, Check & bake (1366) says an admin turned it off.
import { createRenderBox } from '../../src/render-box.ts';
import { quiet } from '../fixtures/quiet.js';
import { api, expect, shot, signupIn, test } from './studio.js';

const PEOPLE = 'baking-admin-390,baking-admin-1366';
test.use({ serverOptions: { admins: PEOPLE, curators: PEOPLE,
  renderBox: createRenderBox({ seconds: 4, log: quiet }) } });

for (const width of [390, 1366]) {
  test(`baking at ${width}: the setting, and baking off`, async ({ page, studio, errors }, info) => {
    const snap = shot(page, info, `${width}-`);
    const seen = errors(page);
    await page.setViewportSize({ width, height: width < 600 ? 844 : 768 });
    const call = api(page, studio.origin);
    await signupIn(page.request, studio.origin, `baking-admin-${width}`);
    const { look } = await call('POST', '/api/looks', { chain: 2, title: `Wash ${width}`,
      duration: 2, layers: [{ id: 'l1', title: 'Sea', groups: ['cathedral'],
        modules: [{ id: 'm1', kind: 'source', ref: 'colour-wash' }] }] });

    await page.goto(`${studio.origin}/admin/stats`);
    await expect(page.getByText('The render box runs on this server.')).toBeVisible();
    await page.getByRole('button', { name: 'Throttled' }).click();
    await expect(page.getByText('Baking is throttled.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Throttled' })).toHaveAttribute('aria-pressed', 'true');
    await snap('1-admin-throttled', { fullPage: true });
    await page.getByRole('group', { name: 'Baking' }).getByRole('button', { name: 'On', exact: true }).click();
    await expect(page.getByText('Baking is on.')).toBeVisible();

    if (width >= 600) {
      await call('PUT', '/api/admin/baking', { mode: 'off' });
      await page.goto(`${studio.origin}/studio/${look.id}`);
      await page.getByRole('button', { name: 'Export' }).click();
      await page.getByRole('menuitem', { name: 'Check & bake…' }).click();
      const bake = page.locator('dialog section.bake');
      await expect(bake).toContainText('An admin turned baking off, so looks cannot be baked here for now.');
      await expect(bake.getByRole('button', { name: 'Bake', exact: true })).toBeDisabled();
      await snap('2-off', { fullPage: true });
      await call('PUT', '/api/admin/baking', { mode: 'on' });
    }
    expect(seen).toEqual([]);
  });
}
