// Audit regressions: drafts, reporting eligibility and tutorial availability.
import { expect, shot, signupIn, test } from './studio.js';

test.use({ serverOptions: { admins: 'pages-admin-1366,pages-admin-390,pages-admin-360' } });

for (const width of [1366, 390, 360]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });
    const snap = (page, name) => shot(page, test.info())(`${name}-${width}`, { fullPage: true });
    const menu = async (page) => {
      await page.locator(width < 900 ? '#nav-toggle' : '#user-menu-btn').click();
    };

    test('a draft survives cancelled navigation', async ({ page, studio }) => {
      await signupIn(page.request, studio.origin, `pages-admin-${width}`);
      await page.goto(`${studio.origin}/admin`);
      await expect(page).toHaveURL(width < 900 ? /\/admin\/stats$/ : /\/admin\/light$/);
      if (width < 900) {
        const picker = page.getByRole('combobox', { name: 'Admin page' });
        await expect(picker.getByRole('option')).toHaveText(['People', 'Stats']);
        await page.goto(`${studio.origin}/admin/reports`);
        await expect(page.getByText('Open Reports on a laptop.')).toBeVisible();
        await expect(page.locator('.reports-page')).toBeHidden();
        return;
      }
      const gamma = page.getByRole('spinbutton', { name: 'Output gamma' });
      await gamma.fill('1.5');
      await gamma.press('Enter');
      await expect(page.getByRole('button', { name: 'Download light.json' })).toBeDisabled();
      await snap(page, 'light-draft');
      await page.locator('.admin-tabs').getByRole('link', { name: 'People' }).click();
      const leave = page.getByRole('dialog', { name: 'Unsaved changes' });
      await expect(leave).toBeVisible();
      await leave.getByRole('button', { name: 'Cancel' }).click();
      await expect(gamma).toHaveValue(/^1\.50/);
      await page.getByRole('button', { name: 'Revert', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Download light.json' })).toBeEnabled();
    });

    test('signed-out visitors cannot enter an unsendable report',
      async ({ page, studio }) => {
        await page.goto(`${studio.origin}/login?mode=signup`);
        await snap(page, 'signup');
        await page.keyboard.press('F8');
        await expect(page.getByRole('dialog', { name: 'Report a problem' })).toHaveCount(0);
        await expect(page.getByText(/Reporting a problem needs an account/).last()).toBeVisible();
        await snap(page, 'report-signedout');
        await page.getByText(/Reporting a problem needs an account/).hover();
        await page.fill('input[name=username]', `pages-member-${width}`);
        await page.fill('input[name=password]', 'correct horse');
        await page.locator('input[name=password]').press('Enter');
        await expect(page).toHaveURL(/\/gallery$/);
        await expect(page.getByText(/Reporting a problem needs an account/)).toHaveCount(0);
        await snap(page, 'looks');
        await page.keyboard.press('F8');
        const report = page.getByRole('dialog', { name: 'Report a problem' });
        await expect(report).toBeVisible();
        await report.getByLabel('What went wrong?').fill('An account can report.');
        await snap(page, 'report-account');
        const sent = page.waitForResponse((r) => r.url().endsWith('/api/reports') && r.request().method() === 'POST');
        await report.getByRole('button', { name: 'Send', exact: true }).click();
        expect((await sent).status()).toBe(201);
        await expect(report).toContainText('Sent. Thanks!');
        await expect(report).toBeHidden();
        await menu(page);
        const tutorials = page.getByRole('button', { name: 'Tutorials', exact: true });
        if (width < 900) await expect(tutorials).toBeHidden();
        else await expect(tutorials).toBeVisible();
        const logOut = page.getByRole('button', { name: 'Log out', exact: true });
        for (const button of ['Report a problem', 'Log out']) {
          const box = await page.getByRole('button', { name: button, exact: true }).boundingBox();
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        await snap(page, 'account-menu');
        await logOut.click();
        await expect(page).toHaveURL(/\/login$/);
        await page.goto(`${studio.origin}/gallery`);
        await page.keyboard.press('F8');
        await expect(page.getByRole('dialog', { name: 'Report a problem' })).toHaveCount(0);
        await expect(page.getByText(/Reporting a problem needs an account/).last()).toBeVisible();
        await snap(page, 'report-visitor');
      });
  });
}
