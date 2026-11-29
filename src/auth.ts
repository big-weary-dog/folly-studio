// Accounts and sessions (passwords.ts hashes the passwords). Sessions: 32 random bytes in the `studio_session` cookie
// for 30 days; the store only sees sha256(token), the session's id. At most HASH_SLOTS hashes run at once (each takes
// 128 MiB) and HASH_QUEUE wait: past that, signup and login answer 429 rather than exhaust memory.
import { randomBytes } from 'node:crypto';

import { type Action, can, ROLES, type Role } from '../shared/policy.ts';
import type { User } from '../shared/schemas/api.ts';
import { sha256 } from './hash.ts';
import { HttpError } from './http.ts';
import { type Cost, hashPassword, SCRYPT, verifyPassword, weaker } from './passwords.ts';
import type { Store, StoredUser as Stored } from './store.ts';

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY;
const MAX_SESSIONS_PER_USER = 20;
const HASH_SLOTS = 3, HASH_QUEUE = 30;

const names = (list: string | string[]) => new Set((typeof list === 'string' ? list.split(',') : list)
  .map((s) => String(s).trim().toLowerCase()).filter(Boolean));

/**
 * createAuth({ store, curators, admins, cost, slots, queue }): accounts, roles and sessions (cookies and limits
 * are the API's). Admins (STUDIO_ADMINS) choose the models on offer, and are curators too.
 */
export function createAuth({ store, curators = [], admins = [], cost = SCRYPT, slots = HASH_SLOTS,
  queue = HASH_QUEUE }: {
  store: Pick<Store, 'users' | 'sessions'>, curators?: string | string[], admins?: string | string[], cost?: Cost,
  slots?: number, queue?: number }) {
  const curatorSet = names(curators), adminSet = names(admins);
  let dummyHash: Promise<string> | null = null; // checked for unknown users, so timing does not reveal them
  let hashing = 0;
  const waiting: (() => void)[] = [];
  /** Runs `work` (its hashing) in one of the slots, after those waiting; 429 when the line is full too. */
  async function slot<T>(work: () => Promise<T>) {
    if (hashing >= slots) {
      if (waiting.length >= queue) {
        throw new HttpError(429, 'The server is busy: try again in a moment.', { 'Retry-After': '5' });
      }
      await new Promise<void>((go) => waiting.push(go));
    } else hashing++;
    try { return await work(); } finally {
      const next = waiting.shift();
      if (next) next(); else hashing--;
    }
  }

  /** The role STUDIO_ADMINS or STUDIO_CURATORS gives `username`, if any. */
  const serverRole = (username: string): Role | undefined => (adminSet.has(username) ? 'admin'
    : curatorSet.has(username) ? 'curator' : undefined);
  // The higher of the server's lists and People's.
  const roleOf = (user: { username: string, role?: Role } | null): Role => {
    if (!user) return 'member';
    const set = serverRole(user.username), kept = ROLES.includes(user.role!) ? user.role! : 'member';
    return set && ROLES.indexOf(set) > ROLES.indexOf(kept) ? set : kept;
  };
  const publicUser = (user: Stored): User => ({ id: user.id, username: user.username, role: roleOf(user),
    ...(user.tour ? { tour: user.tour } : {}) });
  const findUser = (username: string) => store.users.list((u) => u.username === username)[0] ?? null;

  async function signup({ username, password }: { username: string, password: string }) {
    if (findUser(username)) throw new HttpError(409, 'That username is taken.');
    const passwordHash = await slot(() => hashPassword(password, cost));
    if (findUser(username)) throw new HttpError(409, 'That username is taken.'); // lost a race during scrypt
    return store.users.create({ username, passwordHash });
  }

  const login = ({ username, password }: { username: string | null, password: string }) => slot(async () => {
    const user = username ? findUser(username) : null;
    dummyHash ??= hashPassword('not-a-real-password', cost);
    const ok = await verifyPassword(password, user ? user.passwordHash : await dummyHash);
    // A password changed while this one was checked: the old one no longer signs in, nor is it made again over it.
    const stale = () => !user || store.users.get(user.id)?.passwordHash !== user.passwordHash;
    if (!user || !ok || !password || stale()) throw new HttpError(401, 'Wrong username or password.');
    // Read again: People may have disabled the account while the password was checked or rehashed.
    const off = () => {
      if (store.users.get(user.id)?.disabled) throw new HttpError(403, 'This account is disabled.');
    };
    off();
    if (weaker(user.passwordHash, cost)) {
      const passwordHash = await hashPassword(password, cost);
      if (stale()) throw new HttpError(401, 'Wrong username or password.');
      off();
      return store.users.update(user.id, { passwordHash }) ?? user;
    }
    return user;
  });

  /** Throws 409 when `user`'s password changed, or `token`'s session ended, since `user` was read. */
  const current = (user: Stored, token: unknown) => {
    const keep = valid(token) ? sha256(token) : '';
    if (store.users.get(user.id)?.passwordHash !== user.passwordHash || (keep && !store.sessions.get(keep))) {
      throw new HttpError(409, 'Your password was just changed elsewhere: sign in again.');
    }
  };

  /** Throws 403 unless `password` is `user`'s (spec/http "Your account"), and 409 unless `user` and `token`'s
   * session are still current once it is checked. */
  const confirm = (user: Stored, password: string, token?: unknown) => slot(async () => {
    if (!password || !await verifyPassword(password, user.passwordHash)) {
      throw new HttpError(403, 'That is not your password.');
    }
    current(user, token);
  });

  /** `user`'s password made `next` once `password` is theirs; their sessions but `token`'s end. */
  async function changePassword(user: Stored, { password, next }: { password: string, next: string },
    token: unknown) {
    await confirm(user, password, token);
    const passwordHash = await slot(() => hashPassword(next, cost)), keep = valid(token) ? sha256(token) : '';
    current(user, token);   // another change (or sign-out) may have landed while this one hashed: then it stands
    store.users.update(user.id, { passwordHash });
    for (const s of store.sessions.list((x) => x.userId === user.id && x.id !== keep)) store.sessions.remove(s.id);
  }

  /** The account gone, with its sessions (its looks are the API's). */
  function removeUser(id: string) {
    endSessions(id);
    store.users.remove(id);
  }

  const endSessions = (id: string) => {
    for (const s of store.sessions.list((x) => x.userId === id)) store.sessions.remove(s.id);
  };

  /** People's change to `id` (spec/http "People"): its kept role, or disabled (its sessions end) or not. */
  function setAccount(id: string, change: { role?: Role, disabled?: boolean }) {
    const user = store.users.update(id, change);
    if (change.disabled) endSessions(id);
    return user;
  }

  /** A new session for `user` → its token. Each user keeps at most 20: past that the oldest go, as do expired ones. */
  function createSession(user: Stored) {
    const token = randomBytes(32).toString('base64url'), id = sha256(token);
    const now = Date.now(), expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
    store.sessions.create({ id, userId: user.id, expiresAt });
    const others = store.sessions.list((s) => s.id !== id && s.userId === user.id)
      .sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1));
    others.forEach((s, i) => {
      if (i >= MAX_SESSIONS_PER_USER - 1 || Date.parse(s.expiresAt) <= now) store.sessions.remove(s.id);
    });
    return token;
  }

  const valid = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

  /** → { user, session } for a live session token, else null. `user` is the full record. */
  function authenticate(token: unknown) {
    const session = valid(token) ? store.sessions.get(sha256(token)) : null;
    if (!session) return null;
    const user = Date.parse(session.expiresAt) > Date.now() ? store.users.get(session.userId) : null;
    if (!user || user.disabled) {   // expired, or its user is gone or disabled
      store.sessions.remove(session.id);
      return null;
    }
    return { user, session };
  }

  const logout = (token: unknown) => { if (valid(token)) store.sessions.remove(sha256(token)); };

  function pruneSessions() {
    const now = Date.now();
    for (const s of store.sessions.list((x) => !(Date.parse(x.expiresAt) > now))) store.sessions.remove(s.id);
  }

  return { signup, login, logout, authenticate, createSession, pruneSessions, roleOf, serverRole, publicUser,
    confirm, changePassword, removeUser, setAccount,
    /** shared/policy.ts's can(), by `user`'s role here. */
    can: (user: Stored | null, action: Action, look?: Parameters<typeof can>[2]) =>
      can(user && publicUser(user), action, look) };
}
export type Auth = ReturnType<typeof createAuth>;
