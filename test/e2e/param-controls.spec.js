// Settings show only controls used by the selected mode, without resetting the hidden saved values.
import { api, expect, SIZES, shot, signupIn, test } from './studio.js';
import { libraryCode as code } from '../fixtures/patterns.js';

const names = { bars: 'source', 'in-turn': 'warp', heartbeat: 'source', lightning: 'source',
  anchor: 'warp', mirror: 'warp', 'hue-shift': 'filter', 'petal-repeat': 'warp', noise: 'source', delay: 'filter',
  fireworks: 'source', 'petal-mask': 'filter', replay: 'filter', 'single-strand': 'source', streaks: 'source',
  reorder: 'warp', strobe: 'source', recolour: 'filter', 'ring-turn': 'warp', picture: 'source', waves: 'source',
  twist: 'warp' };
const look = { title: 'Pattern controls', duration: 16, layers: Object.entries(names).map(([name, kind]) => ({
  id: name, title: name, modules: [
    ...(kind === 'source' ? [] : [{ id: 'bed', kind: 'source', ref: 'colour-wash', code: code('colour-wash') }]),
    { id: name, title: name, ref: name, kind, code: code(name), params: name === 'bars' ? { duty: 0.37 } : {} },
  ],
})) };
for (const [device, settings] of Object.entries(SIZES)) {
  test.describe(device, () => {
    test.use(settings);
    test('mode controls retain hidden settings', async ({ page, studio }, info) => {
      await signupIn(page.request, studio.origin, `controls-${device}`);
      const call = api(page, studio.origin), snap = shot(page, info, `${device}-`);
      const row = (text) => page.locator('.params .field.param', { hasText: text });
      const select = (label, value) => row(label).locator('select').selectOption(value);
      const both = async (name) => {
        await page.locator('.params').scrollIntoViewIfNeeded();
        await snap(name);
        await snap(`${name}-panel`, { style: '.side, .pane-body { overflow: visible !important; }' },
          page.locator('.params'));
      };
      for (const name of Object.keys(names)) {
        const { look: { id } } = await call('POST', '/api/looks',
          { ...look, chain: 2, layers: look.layers.filter((l) => l.id === name) });
        await page.goto(`${studio.origin}/studio/${id}`);
        await page.locator('.layer-name:visible', { hasText: new RegExp(`^${name}$`) }).click();
        if (device === 'phone') await page.locator('.phone-module-picker').click();
        const button = page.locator(`[data-module="${name}"] .chain-name:visible`);
        if (await button.getAttribute('aria-current') !== 'true') await button.click();
        await expect(page.locator('.params .field.param').first()).toBeVisible();
        if (device === 'phone') await page.getByText('More settings', { exact: true }).click();
        await both(name);
        if (name === 'twist') {
          const input = row('Swirl').getByRole('spinbutton');
          await input.fill('-6');
          await input.press('Tab');
          await expect(input).toHaveValue('-6.00');
          await expect(input).toHaveAttribute('aria-valuenow', '-6');
          expect(await input.evaluate((el) => el.style.getPropertyValue('--fill'))).toBe('0.000');
          await both('twist-minus-six');
          await input.fill('6');
          await input.press('Tab');
          await expect(input).toHaveValue('6.00');
          expect(await input.evaluate((el) => el.style.getPropertyValue('--fill'))).toBe('1.000');
          await input.fill('-99');
          await input.press('Tab');
          await expect(input).toHaveValue('-8.00');
        } else if (name === 'bars') {
          await select('Profile', 'smooth');
          await expect(row('Duty')).toHaveCount(0);
          await expect(row('Edge softness')).toHaveCount(0);
          await both('bars-smooth');
          await select('Profile', 'step');
          await expect(row('Duty').locator('input').first()).toHaveValue('0.37');
        } else if (name === 'in-turn') {
          await expect(row('Drops at once')).toHaveCount(0);
          await select('Each', 'drops');
          await expect(row('Groups (tag)')).toHaveCount(0);
          await expect(row('Drops at once')).toBeVisible();
          await select('Gate', 'flash');
          await expect(row('Direction')).toHaveCount(0);
          await both('in-turn-drops');
        } else if (name === 'heartbeat') {
          await expect(row('Second beat')).toBeVisible();
          await select('Shape', 'single');
          await expect(row('Second beat')).toHaveCount(0);
          await both('heartbeat-single');
        } else if (name === 'noise') {
          await expect(row('Detail')).toHaveCount(0);
          await select('Kind', 'static');
          await expect(row('Size')).toHaveCount(0);
          await both('noise-static');
          await select('Kind', 'layered');
          await expect(row('Detail')).toBeVisible();
          await row('Speed').locator('.beat-clock').click();
          await expect(row('Speed')).toContainText('changes a beat');
        } else {
          if (name === 'single-strand') {
            await expect(row('Comet tail')).toHaveCount(0);
            await row('Gap').locator('input').first().fill('0.37');
            await row('Gap').locator('input').first().press('Tab');
            await select('Profile', 'comet');
            await expect(row('Gap')).toHaveCount(0);
            await expect(row('Comet tail')).toBeVisible();
            await select('Mode', 'out');
            await expect(row('Alternate strands')).toHaveCount(0);
            await both('single-strand-comet-out');
            await select('Profile', 'bands');
            await expect(row('Gap').locator('input').first()).toHaveValue('0.37');
          } else if (name === 'streaks') {
            await expect(row('Sway')).toHaveCount(0);
            await select('Profile', 'flake');
            await expect(row('Tail')).toHaveCount(0);
            await expect(row('Sway')).toBeVisible();
            await both('streaks-flake');
          } else if (name === 'replay') {
            await select('Play', 'hold');
            await expect(row('Length')).toHaveCount(0);
            await both('replay-hold');
          } else if (name === 'reorder') {
            await expect(row('Seed')).toHaveCount(0);
            await select('Order by', 'random');
            await expect(row('From')).toHaveCount(0);
            await expect(row('Reach')).toHaveCount(0);
            await expect(row('Seed')).toBeVisible();
            await both('reorder-random');
          }
        }
      }
    });
  });
}
