// Playwright Test fixtures for the smoke and perf specs: `studio`, the real server (src/app.ts) on a temporary data
// folder, serving the run's fresh build of the app (test/e2e/setup.mjs), one per worker; `serverOptions` are its
// createServer() options (the perf check turns the render box off); `errors`, what goes wrong in a page; and helpers
// that sign up, save and open looks and take screenshots.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, test as base } from '@playwright/test';

import { serve } from '../fixtures/app.js';
import { builtApp } from '../fixtures/build.js';

export { expect };

// The two screens the browser checks run each flow on: a laptop and a phone.
export const SIZES = {
  laptop: { viewport: { width: 1366, height: 768 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

const LOAD_REFUSED = /Failed to load resource: the server responded with a status of 40[14]/;

// Every context a test opens is closed when it ends, passed or failed, so no page keeps rendering into the next.
const opened = new Set();

export const test = base.extend({
  serverOptions: [{}, { scope: 'worker', option: true }],
  // The tutorial's welcome opens for a new account; every context starts as a browser that has shown it, unless a
  // spec asks for it (tour.spec.js).
  tourWelcome: [false, { scope: 'worker', option: true }],
  // Every context starts with Advanced editing chosen, unless a spec asks for Simple (simple.spec.js).
  advancedEditing: [true, { scope: 'worker', option: true }],
  browser: [async ({ browser, tourWelcome, advancedEditing }, use) => {
    const make = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = await make(options);
      opened.add(context);
      context.on('close', () => opened.delete(context));
      if (!tourWelcome) {
        await context.addInitScript(() => { try { localStorage.setItem('studio.tour.welcomed', '1'); } catch {} });
      }
      if (advancedEditing) {
        await context.addInitScript(() => {
          try { if (!localStorage.getItem('studio.advanced')) localStorage.setItem('studio.advanced', '1'); } catch {}
        });
      }
      return context;
    };
    await use(browser);
  }, { scope: 'worker' }],
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from this pattern: it needs none
  closeContexts: [async ({}, use) => {
    await use();
    await Promise.all([...opened].map((context) => context.close()));
  }, { auto: true }],
  // `errors(page)`: the errors thrown in the page, a list that fills as they come; with `{ console: true }`, its
  // console's errors too, but for the 401s and 404s a page asks for on purpose.
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from this pattern: it needs none
  errors: async ({}, use) => use((page, { console = false } = {}) => {
    const seen = [];
    page.on('pageerror', (e) => seen.push(String(e)));
    if (console) {
      page.on('console', (m) => {
        if (m.type() === 'error' && !LOAD_REFUSED.test(m.text())) seen.push(m.text());
      });
    }
    return seen;
  }),
  studio: [async ({ serverOptions }, use) => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'studio-browser-'));
    const app = await serve({ dataDir, distDir: await builtApp(), ...serverOptions });
    await use({ app, origin: app.base });
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }, { scope: 'worker', timeout: 120_000 }],
});

/** A new account on the server: its session cookie (`studio_session=…`). */
export async function signup(origin, username, password = 'correct horse') {
  const res = await fetch(`${origin}/api/signup`, { method: 'POST', body: JSON.stringify({ username, password }),
    headers: { 'content-type': 'application/json' } });
  if (res.status !== 201) throw new Error(`signup ${username}: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie()[0].split(';')[0];
}

/** Opens a blank Studio and closes the Start a look picker it opens with (spec/studio "New look"), keeping the blank
 * look. */
export async function blankStudio(page, origin) {
  await page.goto(`${origin}/studio`);
  const picker = page.getByRole('dialog', { name: 'Start a look' });
  await expect(picker).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
}

/** Signs `username` up in `request`'s context (a page's or a browser context's), which keeps its session. */
export async function signupIn(request, origin, username, password = 'correct horse') {
  const res = await request.post(`${origin}/api/signup`, { data: { username, password } });
  expect(res.status(), `signup ${username}`).toBe(201);
  return res;
}

/** Signs a browser context in with an account's session cookie (`signup`'s). */
export async function signIn(context, origin, cookie) {
  const [name, value] = cookie.split('=');
  await context.addCookies([{ name, value, url: origin }]);
}

/** A JSON caller in `context`'s session (a browser context, a page or their `request`): `(method, url, data)` sends,
 * expects a 2xx and returns the reply's body. */
export function api(context, origin) {
  const request = context.request ?? context;
  return async (method, url, data) => {
    const res = await request.fetch(origin + url, { method, data });
    expect(res.ok(), `${method} ${url}: ${res.status()} ${res.ok() ? '' : await res.text()}`).toBe(true);
    return res.json();
  };
}

/** Signs `user` up in the page's context, saves `body` as their look and opens it in the Studio: the look as saved. */
export async function openLook(page, studio, user, body) {
  await signupIn(page.context().request, studio.origin, user);
  const { look } = await api(page.context(), studio.origin)('POST', '/api/looks', body);
  await page.goto(`${studio.origin}/studio/${look.id}`);
  return look;
}

/** A screenshot taker for `page`: `(name, options, of = page)` saves `<prefix><name>.png` of the page or a locator in
 * the test's output folder, or in a folder of the same name (one per test) under STUDIO_SHOTS when that is set;
 * `options` are screenshot()'s. */
export function shot(page, info, prefix = '') {
  const dir = process.env.STUDIO_SHOTS
    && path.join(process.env.STUDIO_SHOTS, path.relative(info.project.outputDir, info.outputDir));
  return async (name, options = {}, of = page) => {
    const file = `${prefix}${name}.png`;
    if (dir) await mkdir(dir, { recursive: true });
    return of.screenshot({ ...options, path: dir ? path.join(dir, file) : info.outputPath(file) });
  };
}
