// npm run smoke, too: a look is shared from its My looks card, which tags it Waiting (spec/http "Moderation"); an
// admin deletes someone's look from the gallery (spec/http "Who may do what"): its card's Delete asks, naming the look
// and its owner, and the card goes; the Studio's gallery notice has the same Delete.
import { api, expect, shot, signupIn, test } from './studio.js';

test.use({ serverOptions: { admins: 'gallery-admin-390,gallery-admin-1366' } });

/** A signed-up account in `context`, sharing a look of its own for each title. */
async function account(context, origin, username, titles = []) {
  const call = api(context, origin);
  await signupIn(context.request, origin, username);
  for (const title of titles) {
    const { look } = await call('POST', '/api/looks', { chain: 2, title, layers: [] });
    await call('PUT', `/api/looks/${look.id}`, { shared: true });
  }
}

for (const width of [390, 1366]) {
  test(`an admin deletes a gallery look at ${width}`, async ({ browser, page, studio }, info) => {
    const snap = shot(page, info, `${width}-`);
    await page.setViewportSize({ width, height: width < 600 ? 844 : 768 });
    const owner = await browser.newContext();
    await account(owner, studio.origin, `gallery-owner-${width}`, ['Ember drift', 'Rose bloom']);
    await account(page.context(), studio.origin, `gallery-admin-${width}`);

    await page.goto(`${studio.origin}/gallery`);
    const waiting = page.getByRole('button', { name: /^Waiting \(\d+\)$/ });
    await waiting.click();                                                         // to see looks waiting for review
    const card = page.locator('.card', { hasText: 'Ember drift' });
    if (width < 900) {
      await expect(card.getByRole('button', { name: 'Delete Ember drift' })).toBeHidden();
      await card.locator('summary').click();
    }
    await expect(card.getByRole('button', { name: 'Delete Ember drift' })).toBeVisible();
    await snap('card-delete');
    await card.getByRole('button', { name: 'Delete Ember drift' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(`Delete “Ember drift” by gallery-owner-${width}? This cannot be undone.`);
    await snap('confirm');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(card).toHaveCount(0);

    await page.locator('.card', { hasText: 'Rose bloom' }).getByRole('link', { name: 'Rose bloom' }).click();
    const notice = page.locator('.studio-notice');
    await expect(notice).toContainText('From the gallery');
    await snap('studio-delete');
    await notice.getByRole('button', { name: 'Delete Rose bloom' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/gallery$/);
    await waiting.click();
    await expect(page.locator('.card', { hasText: 'Rose bloom' })).toHaveCount(0);

    await test.step('a look is shared from its My looks card, and stops', async () => {
      await page.context().request.post(`${studio.origin}/api/looks`,
        { data: { title: 'Own sky', chain: 2, layers: [] } });
      await page.goto(`${studio.origin}/looks`);
      const own = page.locator('.card', { hasText: 'Own sky' });
      await expect(own.locator('.tag')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Export all' })).toHaveCount(width < 900 ? 0 : 1);
      if (width < 900) await own.locator('summary').click();
      await own.getByRole('button', { name: 'Share to gallery Own sky' }).click();
      await expect(own.locator('.tag')).toHaveText('Waiting');
      await snap('shared');
      await own.getByRole('button', { name: 'Stop sharing Own sky' }).click();
      await expect(own.locator('.tag')).toHaveCount(0);
      await page.goto(`${studio.origin}/gallery`);
      await expect(page.getByRole('button', { name: 'Export all' })).toHaveCount(0);
    });
  });
}
