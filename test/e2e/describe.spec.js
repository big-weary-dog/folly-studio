// npm run smoke, too: a look's description is edited in place in the Studio (under the title on a laptop, the Look
// tab on a phone), saves with the look, and shows on its card (the gallery's, once approved).
import { api, expect, shot, signupIn, test } from './studio.js';

const WORDS = 'Ember waves roll up the spires and settle into a slow red glow.';

for (const width of [390, 1366]) {
  test(`a look is described for the gallery at ${width}`, async ({ page, studio }, info) => {
    const snap = shot(page, info, `${width}-`);
    await page.setViewportSize({ width, height: width < 600 ? 844 : 768 });
    const call = api(page, studio.origin), username = `describe-${width}`;
    await signupIn(page.request, studio.origin, username);
    const { look } = await call('POST', '/api/looks', { chain: 2, title: `Ember drift ${width}`, layers: [] });
    await call('PUT', `/api/looks/${look.id}`, { shared: true });

    await page.goto(`${studio.origin}/studio/${look.id}`);
    let field;
    if (width < 600) {
      await page.locator('.tab[data-tab=look]').click();
      await page.getByText('Share details', { exact: true }).click();
      field = page.getByRole('textbox', { name: 'Description' });
    } else field = page.getByRole('textbox', { name: 'Look description' });
    await expect(field).toHaveAttribute('placeholder', 'Describe it for the gallery');
    await field.fill(WORDS);
    await field.blur();
    await snap('studio-describe');
    await page.locator('.save-btn').click();
    await expect(page.locator('.save-btn')).toBeEnabled();
    await expect.poll(async () => (await (await page.context().request.get(`${studio.origin}/api/looks/${look.id}`))
      .json()).look.summary).toBe(WORDS);

    await page.goto(`${studio.origin}/looks`);
    await expect(page.locator('.card', { hasText: `Ember drift ${width}` }).locator('.card-summary')).toHaveText(WORDS);
    await snap('looks-card');
  });
}
