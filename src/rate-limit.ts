// Request limits (@fastify/rate-limit), each keyed as its caller says: logins, wrong passwords, look writes, bug
// reports. Past one, 429 with Retry-After.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { HttpError } from './http.ts';

/** The API's limits: tries per username (`max`) and per address (`ipMax`), and look writes (`writeMax`), in
 * `windowMs`. */
export type RateLimits = { max?: number, ipMax?: number, windowMs?: number, writeMax?: number };

/** A counter of the requests each `key` makes, `max` in `windowMs`. */
export const limiter = (api: FastifyInstance, { key, max, windowMs }: { key: (req: FastifyRequest) => string,
  max: number, windowMs: number }) => api.createRateLimit({ timeWindow: windowMs, max, keyGenerator: key });

/** What a sign-in or a password past its limit hears. */
export const TOO_MANY_TRIES = 'Too many attempts. Try again in a minute.';

/** The 429 for a limit reached: `why`, and Retry-After `ttl` seconds. */
export const tooMany = (why: string, ttl: number) => new HttpError(429, why, { 'Retry-After': `${ttl}` });

/** A check that counts the request against its account's `max` in `windowMs` and throws 429 `why` past it. */
export function perAccount(api: FastifyInstance, { name, max, windowMs, why }: { name: string, max: number,
  windowMs: number, why: string }) {
  const limit = limiter(api, { max, windowMs, key: (req) => `${name}|${req.user?.id}` });
  return async (req: FastifyRequest) => {
    const now = await limit(req);
    if (!now.isAllowed && now.isExceeded) throw tooMany(why, now.ttlInSeconds);
  };
}
