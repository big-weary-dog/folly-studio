// npm run smoke, too: a visitor, with no session (spec/http "Visitors"), at a laptop's and a phone's size. `/` is
// the gallery, with Privacy at its foot; a share link opens the look in the Studio, theirs to play with, their edits
// kept in the browser; Save asks them to sign up, and the new account takes the work to save.
import { SIZES } from './sizes.js';
import { expect, signup, test } from './studio.js';

/** An approved look of `owner`'s: shared, and marked reviewed in the store (no bake needed to open it). */
async function approvedLook(studio, owner) {
  const cookie = await signup(studio.origin, owner);
  const res = await fetch(`${studio.origin}/api/looks`, { method: 'POST', headers: { cookie,
    'content-type': 'application/json' }, body: JSON.stringify({ title: `Shared by ${owner}`, shared: true,
    layers: [{ id: 'l1', title: 'Wash', groups: ['cathedral'], blend: 'add', level: 1,
      modules: [{ id: 'm1', kind: 'source', ref: 'colour-wash' }] }] }) });
  expect(res.status).toBe(201);
  const { look } = await res.json();
  studio.app.store.looks.update(look.id, { reviewed: true });
  return look;
}

for (const [name, device] of Object.entries(SIZES)) {
  test.describe(`${name}, ${device.viewport.width} × ${device.viewport.height}`, () => {
    test.use(device);

    test('a visitor sees the gallery, opens a share link, edits, and signs up to save it', async ({ page, studio }) => {
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const look = await approvedLook(studio, `visited-${name}`), layers = page.locator('li.layer');
      const { store } = studio.app;

      await page.goto(`${studio.origin}/`);
      await expect(page).toHaveURL(`${studio.origin}/gallery`);
      await expect(page.locator('.card', { hasText: look.title })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.main-nav a')).toHaveText(['Gallery']);
      await expect(page.getByRole('link', { name: 'Privacy: what Studio keeps' })).toBeVisible();

      await page.goto(`${studio.origin}/studio/${look.id}`);
      await expect(layers).toHaveCount(1, { timeout: 60_000 });
      await page.getByRole('button', { name: 'Duplicate layer' }).click();
      await expect(layers).toHaveCount(2);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('folly-guest-work'))).toContain('"layers"');
      await expect(page.getByRole('button', { name: 'Try it' })).toHaveCount(0);

      await page.keyboard.press('Control+s');
      const ask = page.getByRole('dialog', { name: 'Log in to save' });
      await expect(ask).toBeVisible();
      await ask.getByRole('button', { name: 'Log in or sign up' }).click();
      await expect(page).toHaveURL(`${studio.origin}/login?mode=signup&next=/studio`);
      await page.fill('input[name=username]', `kept-${name}`);
      await page.fill('input[name=password]', 'correct horse');
      await page.locator('form button[type=submit]').click();
      await expect(page).toHaveURL(`${studio.origin}/studio`);
      await expect(layers).toHaveCount(2, { timeout: 60_000 });
      await expect(page.getByRole('dialog', { name: 'Start a look' })).toHaveCount(0);   // the kept work, not New look
      await page.keyboard.press('Control+s');
      if (name === 'phone') await expect(page.locator('.toast-msg').last()).toHaveText('Saved.');
      else await expect(page.locator('.save-state')).toHaveText('Saved');
      const me = store.users.list((u) => u.username === `kept-${name}`)[0];
      expect(store.looks.list((l) => l.owner === me.id).map((l) => l.layers.length)).toEqual([2]);
      expect(errors).toEqual([]);
    });
  });
}
