// Signing in and out (SPEC "HTTP API"): signup, login and logout under the login limits (per IP, and failed ones per
// IP and username), the session cookie, and the hook that holds each route to its config.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { type FlashSettings, Login, Signup } from '../shared/schemas/api.ts';
import type { RigName } from '../shared/schemas/rig.ts';
import { type Auth, SESSION_TTL_MS } from './auth.ts';
import { HttpError, parse } from './http.ts';
import { limiter, TOO_MANY_TRIES, tooMany } from './rate-limit.ts';

export const COOKIE_NAME = 'studio_session';
type Stored = NonNullable<ReturnType<Auth['authenticate']>>['user'];

const NEEDS = { admin: 'admin', curator: 'curate' } as const;
/**
 * The session (an onRequest hook): `req.user` from the cookie. A route needs a session unless it is `public` (401
 * without one), and its `role` when it names one (403).
 */
export const sessionHook = (auth: Auth) => async (req: FastifyRequest) => {
  req.user = auth.authenticate(req.cookies[COOKIE_NAME])?.user ?? null;
  const { public: open, role } = req.routeOptions.config;
  if (!open && !req.user) throw new HttpError(401, 'Log in first.');
  if (role && !auth.can(req.user, NEEDS[role])) throw new HttpError(403, `Only ${role}s can do that.`);
};

/** The sign-in routes, and what clears the cookie (an account deleted). */
export function sessionRoutes(api: FastifyInstance, { auth, limits, secureCookies, flash, rig }: { auth: Auth,
  limits: { max: number, ipMax: number, windowMs: number }, secureCookies: boolean, flash: FlashSettings,
  rig: RigName }) {
  const nameOf = (req: FastifyRequest) => {
    const name = (req.body as { username?: unknown } | undefined)?.username;
    return typeof name === 'string' ? name.trim().toLowerCase().slice(0, 64) : '';
  };
  const { windowMs } = limits;
  const perIp = limiter(api, { windowMs, max: limits.ipMax, key: (req) => req.ip });
  const perName = limiter(api, { windowMs, max: limits.max, key: (req) => `${req.ip}|${nameOf(req)}` });
  /** Sign up or log in: a fresh session replaces any old one. */
  const signIn = (status: number, run: (req: FastifyRequest) => Promise<Stored>) => async (req: FastifyRequest,
    reply: FastifyReply) => {
    const [ip, name] = [await perIp(req), await perName(req, { increment: false })];
    const wait = !ip.isAllowed && ip.isExceeded ? ip.ttlInSeconds
      : !name.isAllowed && name.remaining === 0 ? name.ttlInSeconds : 0;
    if (wait) throw tooMany(TOO_MANY_TRIES, wait);
    const user = await run(req).catch(async (err) => { await perName(req); throw err; });
    auth.logout(req.cookies[COOKIE_NAME]);
    reply.setCookie(COOKIE_NAME, auth.createSession(user), cookie(SESSION_TTL_MS / 1000)).code(status);
    return { user: auth.publicUser(user), flash, rig };
  };
  const cookie = (maxAge: number) => ({ httpOnly: true, sameSite: 'lax' as const, path: '/', maxAge,
    secure: secureCookies });
  const clearCookie = (reply: FastifyReply) => reply.setCookie(COOKIE_NAME, '', cookie(0));
  return {
    clearCookie,
    routes: {
      'POST /signup': [signIn(201, (req) => auth.signup(parse(Signup, req.body))), { public: true }],
      'POST /login': [signIn(200, (req) => auth.login(Login.parse(req.body))), { public: true }],
      'POST /logout': [async (req: FastifyRequest, reply: FastifyReply) => {
        auth.logout(req.cookies[COOKIE_NAME]);
        clearCookie(reply);
        return { ok: true };
      }, { public: true }],
    } as const,
  };
}
