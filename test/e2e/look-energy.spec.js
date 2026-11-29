// npm run smoke, too: the Look panel at a laptop's and a phone's size. A fresh look has no Energy; a look from before
// the globals went (energy, speed, level, hue, saturation) opens with Energy as a fader of its own and nothing else
// of those.
import { expect, openLook, SIZES, shot, test } from './studio.js';
import { libraryCode as code } from '../fixtures/patterns.js';

const clouds = { title: 'Clouds', modules: [{ id: 'm1', kind: 'source', ref: 'clouds', code: code('clouds'),
  params: { speed: { mod: 'global', name: 'energy', from: 0.1, to: 0.6 } } }] };
const LOOKS = {
  fresh: { title: 'Fresh', layers: [{ ...clouds, modules: [{ ...clouds.modules[0], params: {} }] }] },
  energy: { title: 'Old storm', layers: [clouds],
    globals: { energy: 0.7, speed: 1.5, level: 0.8, hue: 0.1, saturation: 1.2, palette: 'ember' } },
};

for (const width of [1366, 1920]) {
  test(`automation endpoints and creation (${width})`, async ({ page, studio }, info) => {
    await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
    await openLook(page, studio, `automation-${width}`, { ...LOOKS.fresh,
      globals: { macros: { energy: { value: 0.5, min: -2, max: 2 }, storm: { value: 0.3 } } },
      automation: { energy: [[2, -2], [4, -2], [6, 0], [8, 2], [10, 2]] } });
    await page.locator('.dock-tab', { hasText: 'Timeline' }).click({ timeout: 30_000 });
    const lane = page.locator('.tl-auto-svg').first();
    await expect(lane).toBeVisible();
    const snap = shot(page, info, `${width}-`);
    await snap('lane');
    await expect(lane.locator('.tl-auto-dot[data-level=low]')).toHaveCount(2);
    await expect(lane.locator('.tl-auto-dot[data-level=high]')).toHaveCount(2);
    const colours = await lane.locator('.tl-auto-dot').evaluateAll((dots) => dots.map((dot) => ({
      stroke: getComputedStyle(dot).stroke, fill: getComputedStyle(dot).fill })));
    expect(colours[0].stroke).not.toBe(colours[2].stroke);
    expect(colours[3].stroke).not.toBe(colours[2].stroke);
    expect(colours[0].fill).not.toBe(colours[0].stroke);
    expect(colours[3].fill).toBe(colours[3].stroke);
    await expect(lane.locator('.tl-auto-half')).toHaveCount(1);
    const end = await lane.locator('.tl-auto-dot').last().boundingBox();     // a point's time and value on hover
    await page.mouse.move(end.x + 2, end.y + end.height / 2);
    await expect(lane.locator('.tl-auto-val').last()).toHaveText('0:10 · 2');
    await page.getByRole('combobox', { name: 'Automate a macro' }).selectOption('storm');
    await expect(page.locator('.tl-auto-row[data-name=storm]')).toBeVisible();
    await snap('created');
  });
}

for (const [size, device] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use(device);
    test(`the Look panel: Energy only on a look that uses it (${size})`, async ({ page, studio, errors }, info) => {
      const seen = errors(page), snap = shot(page, info, `${size}-`);
      for (const [which, look] of Object.entries(LOOKS)) {
        await openLook(page, studio, `energy-${size}-${which}`, look);
        if (size === 'laptop') await page.locator('.dock-tab', { hasText: 'Look' }).click({ timeout: 30_000 });
        else await page.locator('.tab[data-tab=look]').click({ timeout: 30_000 });
        const panel = page.locator('.look-globals:visible');
        await expect(panel).toBeVisible({ timeout: 30_000 });
        const names = panel.locator(size === 'phone' ? '.macro > label' : 'input.macro-name');
        if (which === 'fresh') await expect(names).toHaveCount(0);
        else {
          await expect(names).toHaveCount(1);
          if (size === 'phone') await expect(names).toHaveText('energy');
          else await expect(names).toHaveValue('energy');
        }
        for (const gone of ['Speed', 'Level', 'Hue', 'Saturation']) {
          await expect(panel.getByText(gone, { exact: true })).toHaveCount(0);
        }
        await snap(which, {}, panel);
      }
      expect(seen).toEqual([]);
    });
  });
}

test('create automation from a setting and from the timeline picker', async ({ page, studio }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openLook(page, studio, 'automation-actions', { ...LOOKS.fresh,
    globals: { macros: { energy: { value: 0.5 }, storm: { value: 0.3 } } },
    automation: { energy: [[0, 0], [10, 0.5], [20, 1]] } });
  const snap = shot(page, info);
  await page.locator('[data-tour="param:speed"] .param-mod').click({ timeout: 30_000 });
  const action = page.locator('.mod-drawer .mod-kinds button').filter({ hasText: /^Automate$/ });
  await expect(action).toBeVisible();
  await snap('setting-choice');
  await action.click();
  const settingLane = page.locator('.tl-auto-row[data-name=cloudsSpeed]');
  await expect(settingLane).toBeVisible();
  await expect(page.locator('[data-tour="param:speed"] .param-chip')).toContainText('cloudsSpeed');
  await page.keyboard.press('Control+z');
  await expect(settingLane).toHaveCount(0);
  await expect(page.locator('[data-tour="param:speed"] .param-chip')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(settingLane).toBeVisible();
  await snap('setting-created');   // the drawer's closing resize has settled through Undo/Redo
  const picker = page.locator('select.tl-auto-add');
  await picker.selectOption(':new');
  await expect(page.locator('.tl-auto-row[data-name=automation]')).toBeVisible();
  await snap('picker-created');
});
