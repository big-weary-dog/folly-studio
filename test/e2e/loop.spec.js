// npm run smoke: looks that loop with the timeline open, on classic scrollbars (headless Chromium hides them, and a
// scrollbar that comes and goes is what made the timeline and the 3D view jump at each wrap). The new look's wrap moves
// no box. A look with a module the Studio has no code for and one that throws as it plays (the page's library lacks
// one module and has another throw): those two layers add nothing and say why on their cards; the rest keeps playing
// through every loop, lit, every box still. A clip's numbers: one typed and left by a click away (the ruler, an
// empty lane) or a drag of the clip is kept, and Esc closes them.
import { blankStudio, expect, signIn, signup, test } from './studio.js';

test.use({ viewport: { width: 1366, height: 768 }, launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

const source = (ref, params = {}) => ({ id: ref, kind: 'source', title: ref, ref, params });
const layer = (id, title, modules) => ({ id, title, tags: ['all'], blend: 'add', level: 1, modules });
const LOOK = {
  title: 'Loops with broken layers',
  duration: 2,
  layers: [
    layer('bed', 'Bed', [source('colour-wash', { speed: 0.5 })]),
    layer('gone', 'Gone', [source('sparkle')]),
    layer('throws', 'Throws', [source('clouds')]),
    layer('bars', 'Bars', [source('bars')]),
  ],
};

/** Pixels of a PNG brighter than a dim grey, decoded on a blank page (the app's CSP refuses data: fetches). */
async function litPixels(blank, png) {
  return blank.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 120) n++;
    return n;
  }, png.toString('base64'));
}

/** Starts noting, every frame, the timeline's, the view pane's and the 3D view's boxes; boxes() reads what it saw. */
async function watchBoxes(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.boxes = new Set();
    const box = (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(',') : '-';
    };
    const tick = () => {
      w.boxes.add(`timeline ${box('.tl-scroll')} | pane ${box('.pane-viewer')} | view ${box('canvas.viewer-canvas')}`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => [.../** @type {any} */ (window).boxes]);
}

/** Opens the Timeline dock and plays. */
async function playWithTimeline(page) {
  await expect(page.locator('.viewer-msg').first()).toHaveAttribute('hidden', '', { timeout: 30_000 });   // ready
  await page.locator('.dock-tab', { hasText: 'Timeline' }).click();
  await expect(page.locator('.tl-rows:visible').first()).toBeVisible();
  const play = page.locator('.tp-play').first();
  if (await play.getAttribute('aria-label') === 'Play') await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Pause');
  return play;
}

test('the new look loops with the timeline open and nothing jumps', async ({ page, studio }) => {
  const { origin } = studio;
  await signIn(page.context(), origin, await signup(origin, 'wrap'));
  await blankStudio(page, origin);
  const bar = await page.evaluate(() => {
    const d = Object.assign(document.createElement('div'), { style: 'overflow: scroll; width: 100px' });
    document.body.append(d);
    const w = d.offsetWidth - d.clientWidth;
    d.remove();
    return w;
  });
  expect(bar, 'scrollbars take room here, as on a desktop').toBeGreaterThan(0);
  await playWithTimeline(page);
  const length = page.getByLabel('Length').first();
  await length.fill('2');
  await length.press('Enter');
  await page.waitForTimeout(500);
  const boxes = await watchBoxes(page);
  await page.waitForTimeout(5000);      // two wraps and more
  expect(await page.locator('.tp-time, .tp-clock').first().textContent()).toMatch(/\/ 0:02\.00/);
  expect(await boxes(), 'the timeline, the view pane and the 3D view hold still through the wraps').toHaveLength(1);
});

test('a clip keeps a number typed before a click away; Esc closes its numbers', async ({ page, studio }) => {
  const { origin } = studio;
  await signIn(page.context(), origin, await signup(origin, 'clipper'));
  await blankStudio(page, origin);
  await page.locator('.dock-tab', { hasText: 'Timeline' }).click();
  await page.getByRole('button', { name: '+ Clip' }).click();
  const numbers = page.getByRole('group', { name: 'Selected clip', exact: true }), fade = numbers.getByLabel('Fade in');
  await expect(numbers).toBeVisible();
  await fade.fill('1');
  await page.locator('.tl-ruler').click();
  await expect(numbers).toHaveCount(0);
  await page.locator('.tl-clip').first().click();
  await expect(fade).toHaveValue('1');
  await fade.fill('2');
  const lane = page.locator('.tl-row .tl-lane').first(), box = await lane.boundingBox();
  const c = await page.locator('.tl-clip').first().boundingBox();
  const left = c.x - box.x > box.x + box.width - c.x - c.width;
  await lane.click({ position: { x: left ? 5 : box.width - 5, y: box.height / 2 } });   // the side the clip is not on
  await expect(numbers).toHaveCount(0);
  await page.locator('.tl-clip').first().click();
  await expect(fade).toHaveValue('2');
  await fade.fill('3');
  const at = await page.locator('.tl-clip').first().boundingBox(), y = at.y + at.height - 3;   // under the fade handles
  await page.mouse.move(at.x + at.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + (left ? -20 : 20), y, { steps: 4 });   // toward the room
  await page.mouse.up();
  await expect(fade).toHaveValue('3');
  await fade.focus();
  await page.keyboard.press('Escape');
  await expect(numbers).toHaveCount(0);
});

test('a looping look: broken layers say why, the rest plays on, nothing jumps', async ({ page, studio }, info) => {
  const { origin } = studio;
  const cookie = await signup(origin, 'looper');
  await signIn(page.context(), origin, cookie);
  const res = await fetch(`${origin}/api/looks`, { method: 'POST', body: JSON.stringify(LOOK),
    headers: { cookie, 'content-type': 'application/json' } });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  const { look } = await res.json();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // The page plays each module by ref from the library: here it has no Sparkle, and Clouds throws.
  await page.route('**/api/library', async (route) => {
    const body = await (await route.fetch()).json();
    const throws = (code) => code.replace('function pixel(p, t, P) {', '$&\n  throw new Error(\'boom\');');
    body.patterns = body.patterns.filter((p) => p.name !== 'sparkle')
      .map((p) => (p.name === 'clouds' ? { ...p, code: throws(p.code) } : p));
    await route.fulfill({ json: body });
  });

  await page.goto(`${origin}/studio/${look.id}`);
  const play = await playWithTimeline(page);

  const card = (title) => page.locator('.layer', { has: page.locator('.layer-name', { hasText: title }) });
  await expect(card('Gone').locator('.layer-issue')).toHaveText(/^Problem: /, { timeout: 15_000 });
  await expect(card('Throws').locator('.layer-issue')).toHaveText(/^Problem: .*boom/, { timeout: 15_000 });
  await expect(card('Bars').locator('.layer-issue')).toHaveCount(0);

  const boxes = await watchBoxes(page);
  const blank = await page.context().newPage();
  const lit = [];
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(1000);
    lit.push(await litPixels(blank, await page.locator('canvas.viewer-canvas').screenshot()));
  }
  await blank.close();
  await page.screenshot({ path: info.outputPath('looping.png') });
  expect(await boxes(), 'the timeline, the view pane and the 3D view hold still through the loops').toHaveLength(1);
  expect(Math.min(...lit), `bright pixels each second: ${lit.join(', ')}`).toBeGreaterThan(2000);
  expect(await page.locator('.tp-time, .tp-clock').first().textContent()).toMatch(/\/ 0:02\.00/);
  await expect(play).toHaveAttribute('aria-label', 'Pause');
  expect(errors.filter((e) => !/Failed to load resource: the server responded with a status of 40[14]/.test(e)),
    'console errors').toEqual([]);
});
