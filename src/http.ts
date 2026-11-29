// The API's HTTP plumbing on Fastify (SPEC "HTTP API"): errors as { error }, the CSRF check on every mutation, 405 for
// a known path's other methods. JSON goes out through json-send.ts.
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import type { z } from 'zod';

import { problem } from '../shared/schemas/look.ts';
import type { Log } from './log.ts';
import type { StoredUser } from './store.ts';

/** A route's needs (api-session.ts's sessionHook): `public` needs no session; `role`, that role or above. */
type RouteConfig = { public?: boolean, role?: 'curator' | 'admin' };
declare module 'fastify' {
  interface FastifyRequest { user: StoredUser | null }
  interface FastifyContextConfig extends RouteConfig {}
}

/** An error that becomes an HTTP response `{ error: message }`. */
export class HttpError extends Error {
  status: number; headers: Record<string, string> | undefined;
  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    [this.status, this.headers] = [status, headers];
  }
}

/** `value` by `schema`, or a 400 naming its first problem. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, problem(r.error));
  return r.data;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const bareHost = (host: string) => host.toLowerCase().replace(/:(80|443)$/, '');

/** CSRF (an onRequest hook): a mutation is JSON, and same-origin (scheme and host) when it sends an Origin. Behind
 * the tunnel the scheme is its X-Forwarded-Proto. */
export async function checkMutation(req: FastifyRequest) {
  if (!MUTATING.has(req.method)) return;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let from: URL | null = null;
    try { from = new URL(origin); } catch { /* "null" or garbage */ }
    if (!from || !req.host || from.protocol !== `${req.protocol}:` || bareHost(from.host) !== bareHost(req.host)) {
      throw new HttpError(403, 'Cross-origin request refused.');
    }
  }
  const type = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Content-Type must be application/json.');
}

/** Errors as `{ error }`: an HttpError's or a 4xx's own message; anything else is logged and a 500. */
export function errorHandler(log: Log) {
  return (err: FastifyError | HttpError, req: FastifyRequest, reply: FastifyReply) => {
    const ours = err instanceof HttpError;
    const status = ours ? err.status : err.statusCode ?? 500;
    if (ours && err.headers) reply.headers(err.headers);
    if (ours || status < 500) return reply.code(status).send({ error: err.message });
    log.error?.(`${req.method} ${req.url}:`, err);
    return reply.code(500).send({ error: 'Internal server error.' });
  };
}

type Handler = (req: any, reply: FastifyReply) => unknown;  // each route types its own params
/**
 * Every /admin route says who it is for (an onRoute hook): one that names no role stops the server at start, rather
 * than serving every member. (The 405 answers are public, and say nothing.)
 */
export function adminsDeclared(route: { url: string, method: string | string[], config?: RouteConfig }) {
  if (/(^|\/)admin(\/|$)/.test(route.url) && !route.config?.role && !route.config?.public) {
    throw new Error(`${route.method} ${route.url} needs a role in its routes() config`);
  }
}

/** A routes() entry: its handler, or [handler, its needs and its own `bodyLimit` in bytes]. */
type Entry = Handler | readonly [Handler, RouteConfig & { bodyLimit?: number }];
/** A route for admins only, for a routes() table. */
export const forAdmins = (handler: Handler) => [handler, { role: 'admin' }] as const;
/** A route anyone may call, signed in or not (`req.user` null then), for a routes() table. */
export const forAnyone = (handler: Handler) => [handler, { public: true }] as const;
/**
 * Routes from a table ({ 'POST /looks/:id/bake': handler }, or [handler, config]: { public: true } for one that needs
 * no session, { role } for one that needs a role, { bodyLimit } for a larger body), each path's other methods answered
 * 405 with Allow.
 */
export function routes(app: FastifyInstance, table: Record<string, Entry>) {
  const allowed = new Map<string, string[]>();
  for (const [key, entry] of Object.entries(table)) {
    const [method, url] = key.split(' ') as [string, string];
    const [handler, { bodyLimit, ...config } = {}] = typeof entry === 'function' ? [entry] : entry;
    app.route({ method, url, handler: handler as RouteHandlerMethod, config, ...(bodyLimit ? { bodyLimit } : {}) });
    allowed.set(url, [...allowed.get(url) ?? [], method]);
  }
  for (const [url, methods] of allowed) {
    const other = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].filter((m) => !methods.includes(m));
    app.route({ method: other, url, config: { public: true }, handler: async () => {
      throw new HttpError(405, 'Method not allowed.', { Allow: methods.join(', ') });
    } });
  }
}
