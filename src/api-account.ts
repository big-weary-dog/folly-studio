// An account's own settings (spec/http "Your account"): a new password, or the account deleted with its looks.
// Each needs the password; wrong ones are limited per address and account, as failed sign-ins are. And where the
// person is in the tutorial, saved on their account.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AccountDelete, PasswordChange } from '../shared/schemas/api.ts';
import { Tour } from '../shared/schemas/tour.ts';
import { COOKIE_NAME } from './api-session.ts';
import { removeAccount, type Removal } from './account-removal.ts';
import { HttpError, parse } from './http.ts';
import { limiter, TOO_MANY_TRIES, tooMany } from './rate-limit.ts';

export function accountRoutes(api: FastifyInstance, { clearCookie, limit, ...removal }: Removal & {
  /** Clears the session cookie on `reply`. */ clearCookie: (reply: FastifyReply) => void,
  limit: { max: number, windowMs: number } }) {
  const { auth, store } = removal;
  const failures = limiter(api, { ...limit, key: (req) => `password|${req.ip}|${req.user?.id}` });
  /** Runs `work` once the request's password is the account's: past the failures, 429; a wrong one counts. */
  const withPassword = async <T>(req: FastifyRequest, password: string, work: () => Promise<T>) => {
    const now = await failures(req, { increment: false });
    if (!now.isAllowed && now.remaining === 0) throw tooMany(TOO_MANY_TRIES, now.ttlInSeconds);
    await auth.confirm(req.user!, password, req.cookies[COOKIE_NAME]).catch(async (err) => {
      if (err instanceof HttpError && err.status === 403) await failures(req);
      throw err;
    });
    return work();
  };

  return {
    'PUT /me/tour': async (req: FastifyRequest) => {
      const tour = parse(Tour, req.body);
      store.users.update(req.user!.id, { tour });
      return { tour };
    },
    'PUT /me/password': async (req: FastifyRequest) => {
      const body = parse(PasswordChange, req.body);
      await withPassword(req, body.password, () => auth.changePassword(req.user!, body, req.cookies[COOKIE_NAME]));
      return { ok: true };
    },
    'DELETE /me': async (req: FastifyRequest, reply: FastifyReply) => {
      const { password } = parse(AccountDelete, req.body);
      await withPassword(req, password, () => removeAccount(removal, req.user!.id));
      clearCookie(reply);
      return { ok: true };
    },
  };
}
