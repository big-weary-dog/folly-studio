// Passwords: scrypt at OWASP's minimum cost (N = 2^17, r = 8, p = 1), a 16-byte salt each, compared with
// timingSafeEqual. Each hash carries its parameters, so one made at an older cost still verifies, and is made again
// at the current cost on its next successful login.
import { randomBytes, scrypt as scryptCb, type ScryptOptions, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number, o: ScryptOptions) =>
  Promise<Buffer>;
export type Cost = { N: number, r: number, p: number };
export const SCRYPT: Cost = Object.freeze({ N: 2 ** 17, r: 8, p: 1 });
const KEYLEN = 64;
// scrypt takes 128 × N × r bytes (128 MiB at N = 2^17); Node refuses past maxmem, 32 MiB unless told.
const options = ({ N, r, p }: Cost): ScryptOptions => ({ N, r, p, maxmem: 128 * N * r + 32 * 1024 * 1024 });

/** `scrypt$N$r$p$salt$key` (base64url). */
export async function hashPassword(password: string, cost: Cost = SCRYPT): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFC'), salt, KEYLEN, options(cost));
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** The cost a stored hash was made with, if it is one of ours (and not absurd: a store is data too). */
export function costOf(stored: unknown): Cost | null {
  const [kind, N, r, p] = String(stored).split('$').map((x, i) => (i ? Number(x) : x));
  const ok = kind === 'scrypt' && Number.isInteger(N) && Number.isInteger(r) && Number.isInteger(p)
    && (N as number) > 1 && (N as number) <= 2 ** 20 && (r as number) <= 32 && (p as number) <= 16;
  return ok ? { N: N as number, r: r as number, p: p as number } : null;
}

export async function verifyPassword(password: unknown, stored: unknown): Promise<boolean> {
  const cost = costOf(stored);
  if (typeof password !== 'string' || !cost) return false;
  const [, , , , salt = '', keyB64 = ''] = String(stored).split('$');
  const expected = Buffer.from(keyB64, 'base64url');
  const key = await scrypt(password.normalize('NFC'), Buffer.from(salt, 'base64url'), expected.length, options(cost))
    .catch(() => null);
  return !!key && expected.length > 0 && timingSafeEqual(key, expected);
}

/** Was this hash made at less than `cost`? Then a login makes it again. */
export const weaker = (stored: string, cost: Cost) => {
  const was = costOf(stored);
  return !!was && (was.N < cost.N || was.r < cost.r || was.p < cost.p);
};
