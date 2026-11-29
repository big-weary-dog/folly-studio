// The app as Vite builds it into dist/ (`npm run build`), served by @fastify/static under the security headers. Vite
// names every file under assets/ by its content, so those are kept for a year; the shell (index.html, for every SPA
// route) revalidates on every load and names the current ones. The build precompresses text (.br and .gz beside each
// file: tools/vite-compress.ts).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

import { HttpError } from './http.ts';
import type { Log } from './log.ts';

export const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
export const DEFAULT_DIST_DIR = fileURLToPath(new URL('../dist/', import.meta.url));

export const CSP_APP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
  + "img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; worker-src 'self'; object-src 'none'; "
  + "base-uri 'none'; frame-ancestors 'none'";
// The pattern worker's (SPEC "Sandbox protocol"): no network or script loads; 'unsafe-eval' for new Function.
export const CSP_WORKER = "default-src 'none'; script-src 'unsafe-eval'";
export const CACHE_PAGE = 'no-cache';
export const CACHE_ASSET = 'public, max-age=300, must-revalidate';
// The URL names the content (its hash), so a copy never goes stale.
export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
// What only the signed-in person may see, never in a shared cache: content-named, revalidated, or not kept.
export const CACHE_PRIVATE_IMMUTABLE = 'private, max-age=31536000, immutable';
export const CACHE_PRIVATE = 'private, no-cache';
export const CACHE_PRIVATE_NONE = 'private, no-store';
const PATTERN_WORKER = /^assets\/sandbox-worker-[\w-]+\.js$/; // the pattern worker (sandbox-worker.ts)

/** serveApp(app, { distDir, log }): dist/ at /, the shell for SPA routes, 404 and 405 for the rest. */
export async function serveApp(app: FastifyInstance, { distDir = DEFAULT_DIST_DIR, log }: { distDir?: string,
  log: Log }) {
  const root = path.resolve(distDir);
  const shell = path.join(root, 'index.html');
  await app.register(fastifyStatic, {
    root, preCompressed: true, dotfiles: 'ignore', cacheControl: false, suppressWarning: true,
    setHeaders(reply, file) {
      const rel = path.relative(root, file).replace(/\.(?:br|gz)$/, '').split(path.sep).join('/');
      reply.header('cache-control', rel.startsWith('assets/') ? CACHE_IMMUTABLE
        : rel.endsWith('.html') ? CACHE_PAGE : CACHE_ASSET);
      if (PATTERN_WORKER.test(rel)) reply.header('content-security-policy', CSP_WORKER);
    },
  });
  // JavaScript's media type is text/javascript (RFC 9239), not the mime package's older name; a 304 has no body to
  // be encoded.
  app.addHook('onSend', async (req, reply) => {
    if (reply.statusCode === 304) reply.removeHeader('content-encoding');
    if (/^application\/javascript\b/.test(String(reply.getHeader('content-type')))) {
      reply.header('content-type', 'text/javascript; charset=utf-8');
    }
  });
  let warned = false;
  app.setNotFoundHandler(async (req, reply) => {
    let pathname = req.url.split('?')[0]!;
    try { pathname = decodeURIComponent(pathname); } catch { throw new HttpError(404, 'Not found.'); }
    if (/^\/api(?:\/|$)/.test(pathname)) {
      throw new HttpError(404, 'No such API route.', { 'Cache-Control': 'no-store' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'Method not allowed.', { Allow: 'GET, HEAD' });
    }
    // SPA routes (/studio, /looks/abc, …) get the app shell; dotfiles (.vite/, .env) nothing.
    if (!path.extname(pathname) && !/\/\./.test(pathname) && existsSync(shell)) return reply.sendFile('index.html');
    if (!warned && !existsSync(shell)) {
      warned = true;
      log.warn?.(`static: ${shell} is missing: run npm run build`);
    }
    throw new HttpError(404, 'Not found.');
  });
}
