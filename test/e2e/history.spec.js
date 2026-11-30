// npm run smoke, too: the History drawer at a laptop's and a phone's size. Steps: two edits are two steps, a click
// jumps back (the later ones grey), Ctrl+Shift+Z and Ctrl+Z walk them. Versions, under the steps: a look saved three
// times lists its versions, restores one in a click (Undo takes it back), saves a named version and names a past one.
// Ctrl+S saves a focused field's typing.
import { drawn } from './drawn.js';
import { api, expect, SIZES, shot, signupIn, test } from './studio.js';
const layer = (level) => ({ id: 'l1', title: 'Glow', level,
  modules: [{ id: 'm1', kind: 'source', ref: 'colour-wash', params: {} }] });
const palette = (body) => ({ low: ['#120a2a'], body: [body], accent: ['#ffb070'], high: ['#fff4e0'] });

/** A new account's look, saved three times (versions 1 red, 2 green and 3 blue, as saved), open in the Studio: its
 * id. */
async function savedThrice(page, origin, user) {
  await signupIn(page.request, origin, user);
  const call = api(page, origin);
  const { look } = await call('POST', '/api/looks', { chain: 2, title: 'Embers', summary: 'Earlier words',
    layers: [layer(1)],
    globals: { palette: palette('#c0281e') } });
  await call('PUT', `/api/looks/${look.id}`, { chain: 2, layers: [layer(0.6)],
    globals: { palette: palette('#2ec060') } });
  await call('PUT', `/api/looks/${look.id}`, { title: 'New embers', summary: 'Later words', chain: 2,
    layers: [layer(0.8)], globals: { palette: palette('#3060f0') } });
  await page.goto(`${origin}/studio/${look.id}`);
  return look.id;
}

for (const [name, device] of Object.entries(SIZES)) {
  test.describe(`${name}, ${device.viewport.width} × ${device.viewport.height}`, () => {
    test.use(device);

    test('History: each edit a step, a jump back, undo and redo', async ({ page, studio, errors }, info) => {
      const seen = errors(page), snap = shot(page, info, `${name}-`);
      await savedThrice(page, studio.origin, `steps-${name}`);

      if (name === 'phone') await page.locator('.phone-look-menu').click();
      await page.getByRole('button', { name: 'History', exact: true }).click();
      const drawer = page.locator('.history-drawer'), steps = drawer.locator('.hstep');
      await expect(steps).toHaveCount(1, { timeout: 30_000 });
      if (name === 'phone') {
        await drawer.getByRole('button', { name: 'Close' }).click();
        await page.locator('.phone-look-menu').click();
        await page.getByRole('textbox', { name: 'Look title', exact: true }).fill('Changed title');
        await page.locator('.studio-tabs .tab[data-tab=look]').click();
        await page.getByText('Share details', { exact: true }).click();
        await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Changed description');
        await page.locator('.phone-look-menu').click();
        await page.getByRole('button', { name: 'History', exact: true }).click();
        await expect(steps).toHaveCount(3);
      } else {
        await page.getByLabel('Blend for Glow').selectOption('over');
        await page.getByLabel('Level for Glow').press('ArrowUp');
        await expect(steps.locator('.hstep-label')).toHaveText(['Opened the look', 'Blend over', 'Level 81%']);
      }
      await expect(page.locator('.save-state')).not.toHaveText('Saved');
      await drawn(page);
      await snap('steps');

      await steps.first().locator('.hstep-btn').click();
      await expect(drawer.locator('.hstep.is-ahead')).toHaveCount(2);
      await expect(page.locator('.save-state')).toHaveText('Saved');
      await snap('jumped-back');

      await page.keyboard.press('Control+Shift+z');
      await expect(drawer.locator('.hstep.is-ahead')).toHaveCount(1);
      await page.keyboard.press('Control+z');
      await expect(drawer.locator('.hstep.is-now .hstep-label')).toHaveText('Opened the look');
      expect(seen).toEqual([]);
    });

    test('History: versions listed under the steps, one restored, undone', async ({ page, studio, errors }, info) => {
      const seen = errors(page), snap = shot(page, info, `${name}-`);
      const id = await savedThrice(page, studio.origin, `versions-${name}`);

      if (name === 'phone') await page.locator('.phone-look-menu').click();
      await page.getByRole('button', { name: 'History', exact: true }).click();
      const drawer = page.locator('.history-drawer'), versions = drawer.locator('.version');
      await expect(versions).toHaveCount(3, { timeout: 30_000 });
      await expect(versions.first()).toContainText('v3');
      await expect(versions.first().locator('.version-strip i')).toHaveCount(4);
      await drawn(page);
      await snap('versions');

      await expect(drawer.locator('.hstep')).toHaveCount(1);
      await drawer.getByRole('button', { name: 'Restore version 1' }).click();
      const title = page.getByRole('textbox', { name: 'Look title', exact: true });
      const details = () => (name === 'phone' ? page.locator('.phone-look-menu').click() : undefined);
      const titleIs = async (v) => { await details(); await expect(title).toHaveValue(v); await details(); };
      await titleIs('Embers');
      await expect(versions).toHaveCount(4);
      await expect(versions.first()).toContainText('Restored version 1');
      await expect(drawer.locator('.hstep.is-now .hstep-label')).toHaveText('Restored version 1');
      await expect(page.locator('.save-state')).toHaveText('Saved');
      const restored = await (await page.request.get(`${studio.origin}/api/looks/${id}`)).json();
      expect(restored.look.title).toBe('Embers');
      expect(restored.look.summary).toBe('Earlier words');
      await snap('restored');
      await drawer.getByRole('button', { name: 'Undo' }).click();
      await titleIs('New embers');
      await drawer.getByRole('button', { name: 'Redo' }).click();
      await titleIs('Embers');

      await drawer.getByRole('button', { name: 'Save a named version…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Save a named version' });
      await dialog.getByLabel('Name').fill('Before the drop rework');
      await snap('named-save');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(versions.first()).toContainText('Before the drop rework');
      await expect(versions.first().locator('.t-named')).toBeVisible();
      await versions.filter({ hasText: 'v2' }).getByRole('button', { name: 'Name version 2' }).click();
      await page.getByRole('dialog', { name: 'Name version 2' }).getByLabel('Name').fill('Green');
      await page.getByRole('dialog', { name: 'Name version 2' }).getByRole('button', { name: 'Name it' }).click();
      await expect(versions.filter({ hasText: 'v2' })).toContainText('Green');
      expect(seen).toEqual([]);
    });
  });
}

test('Ctrl+S saves what a focused field shows, before it is left', async ({ page, studio }) => {
  const id = await savedThrice(page, studio.origin, 'ctrl-s');
  const level = page.getByRole('spinbutton', { name: 'Level for Glow' });
  await level.fill('23');
  const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith(`/api/looks/${id}`));
  await page.keyboard.press('Control+s');
  expect((await put).postDataJSON().layers[0].level).toBe(0.23);
  await expect(level).toBeFocused();
});
