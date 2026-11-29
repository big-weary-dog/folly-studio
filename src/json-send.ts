// JSON out (SPEC "HTTP API"): revalidated by ETag, and sent br or gzip when that is worth it.
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

import { negotiate } from '@fastify/accept-negotiator';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { CACHE_PRIVATE } from './static.ts';

/** The best encoding a request accepts of `offered` (br before gzip), or null. */
export const pickEncoding = (header: string | undefined, offered = ['br', 'gzip']) =>
  negotiate((header ?? '').toLowerCase(), offered) as 'br' | 'gzip' | null;
/** A weak ETag for a body, and whether an If-None-Match header names it (weak comparison, lists and `*`). */
const etagOf = (body: string | Buffer) =>
  `W/"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`;
export function etagMatches(header: string | undefined, etag: string): boolean {
  const bare = (t: string) => t.trim().replace(/^W\//, '');
  return !!header && (header.trim() === '*' || header.split(',').some((t) => bare(t) === bare(etag)));
}

// Quality 5 is a millisecond for a large look and within 10 % of the best; JSON is made per request.
const Z = zlib.constants;
const ENCODE = {
  br: (b: Buffer) => zlib.brotliCompressSync(b, { params: { [Z.BROTLI_PARAM_QUALITY]: 5,
    [Z.BROTLI_PARAM_MODE]: Z.BROTLI_MODE_TEXT, [Z.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b: Buffer) => zlib.gzipSync(b, { level: 6 }),
};

/**
 * JSON out (an onSend hook): a GET's 200 is revalidated each time (ETag, 304), so a reload or a poll moves no body
 * when nothing changed; anything else is no-store. 1 KB or more goes br or gzip; the ETag is the plain body's.
 */
export async function sendJson(req: FastifyRequest, reply: FastifyReply, payload: unknown) {
  if (typeof payload !== 'string' || !String(reply.getHeader('content-type')).startsWith('application/json')) {
    return payload;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && reply.statusCode === 200) {
    const etag = etagOf(payload);
    reply.header('cache-control', CACHE_PRIVATE).header('etag', etag);
    if (etagMatches(req.headers['if-none-match'], etag)) {
      reply.code(304);
      return null;
    }
  } else if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  if (payload.length < 1024) return payload;
  reply.header('vary', 'Accept-Encoding');
  const enc = pickEncoding(req.headers['accept-encoding']);
  if (!enc) return payload;
  reply.header('content-encoding', enc);
  return ENCODE[enc](Buffer.from(payload));
}
