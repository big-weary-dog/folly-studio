// The looks routes of the HTTP API (SPEC "HTTP API"): list, create, read, edit (with versions and review), delete, bake
// and the gallery preview (spec/frames "Gallery previews"). Who may see a look: its owner, or anyone signed in when it
// is shared. Bodies are checked by the shared schemas (shared/schemas/api.ts, look.ts); an edit's steps are
// look-revise.ts's.
import { promises as fs } from 'node:fs';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { DEFAULT_DURATION } from '../core/pattern-core.ts';
import { keepStandardTitles } from '../shared/standard-modules.ts';
import { type Listed, LookCreate, LookPatch, LooksQuery } from '../shared/schemas/api.ts';
import { Layers } from '../shared/schemas/look.ts';
import type { LibraryEntry } from '../shared/schemas/rig.ts';
import { stamp } from './clock.ts';
import { type Action, approved } from '../shared/policy.ts';
import type { Auth } from './auth.ts';
import type { createBakeQueue } from './bake.ts';
import { BakeError } from './box-output.ts';
import type { CodeGate } from './library-gate.ts';
import { withCode } from './library-refs.ts';
import { forAnyone, HttpError, parse } from './http.ts';
import { etagMatches } from './json-send.ts';
import type { Logger } from './log.ts';
import { type How, keptReview, lanes, moderation, playsPatch, versionStep } from './look-revise.ts';
import { currentN, versionRoutes } from './look-versions.ts';
import { roomForLook, roomToGrow } from './look-cap.ts';
import type { createPreviews } from './previews/index.ts';
import { CACHE_PRIVATE_IMMUTABLE } from './static.ts';
import type { Store, StoredLook as Look, StoredUser as User } from './store.ts';

/** Newest `field` first (its creation time when unset). */
const newestBy = (field: string) => (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const x = String(a[field] ?? a.createdAt ?? ''), y = String(b[field] ?? b.createdAt ?? '');
  return x < y ? 1 : x > y ? -1 : 0;
};

const GALLERY_LIMIT = 200;

type Req = FastifyRequest<{ Params: { id: string } }>;

/** A look's layers as the API stores them (a 400 naming the first problem). */
export const validateLayers = (layers: unknown) => parse(z.object({ layers: Layers }), { layers }).layers;

export function lookRoutes({ store, auth, bakes, dropFrames, previews, codeGate, loadLibrary = () => [],
  limitWrites = async () => {}, log = console }: {
  store: Store, auth: Auth, bakes: ReturnType<typeof createBakeQueue>, dropFrames: (id: string) => Promise<unknown>,
  /** Counts a look write against its account (SPEC "HTTP API"); throws 429 past the limit. */
  limitWrites?: (req: FastifyRequest) => Promise<void>,
  codeGate?: CodeGate,
  previews?: Pick<ReturnType<typeof createPreviews>, 'want' | 'keyOf' | 'file'>,
  loadLibrary?: () => readonly LibraryEntry[], log?: Logger }) {
  const ownerName = (id: string) => store.users.get(id)?.username ?? '';
  /** 403 for a module that names no library module (src/library-gate.ts). */
  const allowCode = (layers: unknown) => codeGate?.check(layers, (why) => new HttpError(403, why));
  /** A body's layers, each standard module named as the library names it, and its code filled as a read fills it,
   * so a body compares with the look as read. */
  const named = (layers: z.output<typeof Layers>) => {
    const library = loadLibrary();
    return withCode(layers.map((l) => ({ ...l, modules: keepStandardTitles(l.modules, library) })), library);
  };

  /** A look as GET answers: `mine` adds the number of its version, `versions` the versions themselves. */
  function presentLook(look: Look, { versions = false, mine = false } = {}) {
    const { versions: list, version: _, ...rest } = look;
    return {
      ...rest, ownerName: ownerName(look.owner) || look.ownerName || '', summary: rest.summary ?? '',
      layers: rest.layers ?? [], duration: rest.duration ?? DEFAULT_DURATION, shared: rest.shared === true,
      reviewed: rest.reviewed === true, hidden: rest.hidden === true,
      versionCount: Array.isArray(list) ? list.length : 0,
      ...(mine ? { version: currentN(look) } : {}),
      ...(versions ? { versions: Array.isArray(list) ? list : [] } : {}),
    };
  }

  /** A look as lists show it: what a card needs, no layers or code (GET /api/looks/:id has those). A shared look
   * whose preview is missing or stale is queued for one. */
  function listed(look: Look): Listed {
    if (look.shared === true) previews?.want(look.id);
    const preview = previews?.keyOf(look.id);
    return { id: look.id, owner: look.owner, ownerName: ownerName(look.owner) || look.ownerName || '',
      title: look.title, summary: look.summary ?? '', duration: look.duration ?? DEFAULT_DURATION,
      layerCount: Array.isArray(look.layers) ? look.layers.length : 0, shared: look.shared === true,
      reviewed: look.reviewed === true, hidden: look.hidden === true,
      createdAt: look.createdAt, updatedAt: look.updatedAt,
      ...Object.fromEntries((['bpm', 'sharedAt'] as const).filter((k) => look[k] != null)
        .map((k) => [k, look[k]])), ...(preview ? { preview } : {}) };
  }

  /** The look, when `user` may `action` it (shared/policy.ts); else 404, so a look not theirs is never revealed. */
  function visibleLook(id: string, user: User | null, action: Action = 'see'): Look {
    const look = store.looks.get(id);
    if (!look || !auth.can(user, action, look)) throw new HttpError(404, 'Look not found.');
    return look;
  }
  const versionsFor = (req: FastifyRequest, look: Look) => (req.query as { versions?: string }).versions === '1'
    && auth.can(req.user, 'edit', look);

  /** `user`'s own looks, newest first, or the gallery's, newest shared first: the approved ones, or every shared one
   * for a curator (spec/http "Moderation"); without their versions. */
  const looksIn = (scope: 'mine' | 'gallery', user: User | null) => (scope === 'mine'
    ? store.looks.list((l) => l.owner === user?.id, ['versions']).reverse().sort(newestBy('updatedAt'))
    : store.looks.list((l) => l.shared === true && (auth.can(user, 'curate') || approved(l)), ['versions'])
      .reverse().sort(newestBy('sharedAt')).slice(0, GALLERY_LIMIT));

  async function list(req: FastifyRequest) {
    const { scope } = parse(LooksQuery, req.query);
    if (scope === 'mine' && !req.user) throw new HttpError(401, 'Log in first.');
    return { looks: looksIn(scope, req.user).map(listed) };
  }

  async function create(req: FastifyRequest, reply: FastifyReply) {
    const { automation, globals, bpm, origin, ...body } = parse(LookCreate, req.body);
    const user = req.user!;
    // An import of a look the importer has (spec/looks "Look files"): the file overrules it, as a PUT would.
    const had = origin && store.looks.list((l) => l.owner === user.id && (l.id === origin || l.origin === origin))[0];
    if (had) {
      const { look: updated, edited } = await revise(had, user, { title: body.title, summary: body.summary,
        layers: body.layers, duration: body.duration ?? DEFAULT_DURATION, bpm: bpm ?? null, globals: globals ?? null,
        automation: automation ?? null, chain: body.chain }, 'import');
      return { look: presentLook(updated, { mine: true }), imported: edited ? 'updated' : 'unchanged' };
    }
    const look: Partial<Look> = { owner: user.id, ownerName: user.username, ...body, layers: named(body.layers),
      reviewed: false, versions: [] };
    await allowCode(look.layers);
    // An account deleted during the waits (itself, or on People) keeps no look made after it went.
    if (!store.users.get(user.id)) throw new HttpError(401, 'Your account was deleted.');
    if (globals) look.globals = globals;
    const lanesNow = automation === undefined ? undefined : lanes(automation, globals, !!origin);
    if (lanesNow) look.automation = lanesNow;
    if (bpm != null) look.bpm = bpm;
    if (origin) look.origin = origin;
    if (look.shared) look.sharedAt = stamp();
    roomForLook(store, user.id, (why) => new HttpError(429, why), look);
    reply.code(201);
    const made = store.looks.create(look);
    previews?.want(made.id);
    return { look: presentLook(made, { mine: true }), ...(origin ? { imported: 'added' } : {}) };
  }

  async function edit(req: Req) {
    const user = req.user!;
    const look = visibleLook(req.params.id, user);
    const { look: updated } = await revise(look, user, parse(LookPatch, req.body));
    return { look: presentLook(updated, { versions: versionsFor(req, look), mine: auth.can(user, 'edit', look) }) };
  }

  /** `was` with `body` (PUT /api/looks/:id) applied by `user`, as saved, and whether anything changed: its words,
   * what plays and the version that makes (look-revise.ts), then a curator's review. The look is read again after the
   * code gate's wait; the rest is one synchronous update of the look as it is then. */
  async function revise(was: Look, user: User, body: z.output<typeof LookPatch>, how: How = 'auto') {
    const { id } = was;
    if (body.layers !== undefined) body.layers = named(body.layers);
    await allowCode(body.layers ?? was.layers);   // only new library layers change a custom look
    const look = visibleLook(id, user);
    const isOwner = auth.can(user, 'edit', look);
    const patch: Partial<Look> = {};
    // An import that reads as the look leaves it unchanged; a PUT saves its words as sent.
    const same = (k: 'title' | 'summary') => how === 'import' && body[k] === (look[k] ?? '');
    if (body.title !== undefined && !same('title')) patch.title = body.title;
    if (body.summary !== undefined && !same('summary')) patch.summary = body.summary;
    if (body.shared !== undefined) {
      patch.shared = body.shared;
      if (body.shared && look.shared !== true) patch.sharedAt = stamp();
    }
    Object.assign(patch, playsPatch(look, body, how));
    const { step, versioned, layersChanged } = versionStep(look, patch, body, how, isOwner);
    Object.assign(patch, step);
    const unset: Partial<Look> = { summary: '', shared: false };
    const changes = (['title', 'summary', 'shared', 'bpm'] as const)
      .filter((k) => k in patch && patch[k] !== (look[k] ?? unset[k]));
    // Only the owner edits; a curator may also set `reviewed` and `hidden` on a look shared with them.
    if (!isOwner && (changes.length || versioned || !auth.can(user, 'review', look))) {
      throw new HttpError(404, 'Look not found.');
    }
    Object.assign(patch, moderation(look, body, { username: user.username, mayReview: auth.can(user, 'review', look),
      layersChanged, seconds: () => bakes.seconds(look), log }));
    const kept = body.reviewed === undefined && layersChanged ? keptReview(look, patch) : undefined;
    if (kept) Object.assign(patch, kept);
    const edited = Object.keys(patch).length > 0;
    const updated = edited ? store.looks.update(id, roomToGrow(store, look, patch, (why) => new HttpError(429, why)))!
      : look;
    if ('bake' in patch) await dropFrames(id);
    if (kept) await bakes.request(id).catch(() => {});   // its frames again (the same render: often a stored bake)
    previews?.want(id);
    return { look: updated, edited };
  }

  async function remove(req: Req) {
    visibleLook(req.params.id, req.user!, 'delete');
    store.looks.remove(req.params.id);
    await dropFrames(req.params.id);
    return { ok: true };
  }

  async function bake(req: Req, reply: FastifyReply) {
    visibleLook(req.params.id, req.user!, 'bake');
    try {
      const queued = await bakes.request(req.params.id);
      reply.code(202);
      return { bake: queued };
    } catch (err) {
      if (err instanceof BakeError) throw new HttpError(err.status || 503, err.reason);
      throw err;
    }
  }

  async function read(req: Req) {
    const look = visibleLook(req.params.id, req.user);
    return { look: presentLook(look, { versions: versionsFor(req, look),
      mine: look.owner === req.user?.id }) };
  }

  /** The look's gallery preview (`<key>.webp`) or its still (`<key>-still.webp`), immutable. */
  async function preview(req: FastifyRequest<{ Params: { id: string, name: string } }>, reply: FastifyReply) {
    const { id, name } = req.params;
    visibleLook(id, req.user);
    const file = previews?.file(id, name);
    const body = file && await fs.readFile(file).catch(() => null);
    if (!body) throw new HttpError(404, 'No such preview.');
    const headers = { 'cache-control': CACHE_PRIVATE_IMMUTABLE, etag: `"${name}"` };
    if (etagMatches(req.headers['if-none-match'], headers.etag)) return reply.headers(headers).code(304).send();
    return reply.headers(headers).type('image/webp').send(body);
  }

  /** A write, counted against its account first. */
  const limited = <R extends FastifyRequest, A extends unknown[], T>(run: (req: R, ...rest: A) => Promise<T>) =>
    async (req: R, ...rest: A) => {
      await limitWrites(req);
      return run(req, ...rest);
    };
  const versions = versionRoutes({ visibleLook, update: (id, p) => store.looks.update(id,
    roomToGrow(store, store.looks.get(id)!, p, (why) => new HttpError(429, why)))! });
  // The reads forAnyone are a visitor's too, of approved looks (spec/http "Visitors").
  return { visibleLook, listed, looksIn, routes: { 'GET /looks': forAnyone(list), 'POST /looks': limited(create),
    'GET /looks/:id': forAnyone(read), 'PUT /looks/:id': limited(edit), 'DELETE /looks/:id': limited(remove),
    'POST /looks/:id/bake': bake, 'GET /looks/:id/preview/:name': forAnyone(preview), ...versions,
    'PUT /looks/:id/versions/:n': limited(versions['PUT /looks/:id/versions/:n']) } };
}
