// The looks routes of the HTTP API (SPEC "HTTP API"): list, create, read, edit (with versions and review), delete, bake
// and the gallery preview (spec/frames "Gallery previews"). Who may see a look: its owner, or anyone signed in when it
// is shared. Bodies are checked by the shared schemas (shared/schemas/api.ts, look.ts); chains from before the one rule
// are converted (chain-order.ts).
import { promises as fs } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { DEFAULT_DURATION, upgradeGlobals } from '../core/pattern-core.ts';
import { CHAIN, convertLayers, upgradeLook } from './chain-order.ts';
import { keepStandardTitles } from '../shared/standard-modules.ts';
import { type Listed, LookCreate, LookPatch, LooksQuery } from '../shared/schemas/api.ts';
import {
  automationFor, dropRemaps, type Globals, type Layer, Layers, playsChanged,
} from '../shared/schemas/look.ts';
import type { LibraryEntry } from '../shared/schemas/rig.ts';
import { stamp } from './clock.ts';
import { type Action, approved } from '../shared/policy.ts';
import type { Auth } from './auth.ts';
import type { createBakeQueue } from './bake.ts';
import { reviewBlocker } from './look-review.ts';
import { layersHash, renderFields } from './render-key.ts';
import { BakeError } from './box-output.ts';
import type { CodeGate } from './library-gate.ts';
import { withCode } from './library-refs.ts';
import { forAnyone, HttpError, parse } from './http.ts';
import { etagMatches } from './json-send.ts';
import type { Logger } from './log.ts';
import { reviewFor } from './look-review.ts';
import { currentN, nameFields, revisedFields, versionRoutes, versionsOf } from './look-versions.ts';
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

/** A body's layers and summary as the one rule reads them: converted when it has no `chain: 2`, by the code its refs
 * name in `library`, noted where inexact. */
function ruled(body: { layers: Layer[], summary?: string, chain?: number }, library: readonly LibraryEntry[]) {
  if (body.chain === CHAIN) return { layers: body.layers, summary: body.summary };
  const layers = withCode(structuredClone(body.layers), library);
  const { look } = upgradeLook({ layers, summary: body.summary ?? '', chain: body.chain });
  return { layers: validateLayers(look.layers), summary: look.summary };
}

/** A stored look without layer role remaps (dropRemaps), its versions too; itself when it had none. */
function withoutRemaps(look: Look): Look {
  const layers = Array.isArray(look.layers) ? dropRemaps(look.layers) : look.layers;
  const versions = look.versions?.map((v) => (Array.isArray(v.layers) && dropRemaps(v.layers) !== v.layers
    ? { ...v, layers: dropRemaps(v.layers) } : v));
  const changed = layers !== look.layers || versions?.some((v, i) => v !== look.versions![i]);
  return changed ? { ...look, layers, ...(versions ? { versions } : {}) } : look;
}

/** What the start-up upgrade asks of the library (src/library-refs.ts): a look as a read gives it, its code filled;
 * as a write keeps it, refs alone; and the hash of the code it was saved with, carried into its new order. */
type Refs = { filled: (look: Look) => Look, write: (look: Look) => Look,
  carryHash: (from: object, to: object) => void };

/**
 * A stored look at start: role remaps dropped; from before the one rule, its layers and versions converted, marked, and
 * kept as refs. The conversion goes by the code as played (a blur's stage end is in its code). A bake keeps its place
 * when the conversion is exact (same frames); otherwise the look needs a fresh bake and review.
 */
export function upgradeStored(stored: Look, refs: Refs): Look {
  const look = withoutRemaps(stored);
  if (look.chain === CHAIN) return look;
  const read = refs.filled(look);
  const { look: up, exact } = upgradeLook({ ...look, layers: read.layers });
  const versions = look.versions?.map((v, i) => {
    const layers = read.versions?.[i]?.layers;
    return Array.isArray(layers) ? { ...v, layers: convertLayers(layers as Layer[]).layers } : v;
  });
  const out = refs.write(structuredClone({ ...up, ...(versions ? { versions } : {}) }));
  refs.carryHash(look, out);
  out.versions?.forEach((v, i) => refs.carryHash(look.versions![i]!, v));
  if (!exact) {
    delete out.reviewedBy;
    return { ...out, reviewed: false };
  }
  if (look.bake?.layersHash === layersHash(renderFields(read))) {
    out.bake = { ...look.bake, layersHash: layersHash(renderFields(refs.filled(out))) };
  }
  return out;
}
/** A look's automation against its globals (a 400 naming the lane when one does not fit). */
const lanes = (automation: unknown, globals: Globals | null | undefined, imported = false) => {
  if (imported && automation && typeof automation === 'object' && !Array.isArray(automation)) {
    automation = Object.fromEntries(Object.entries(automation)
      .filter(([name]) => Object.hasOwn(globals?.macros ?? {}, name)));
  }
  return parse(z.object({ automation: automationFor(globals) }), { automation }).automation ?? undefined;
};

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
  /** A body's layers as the one rule reads them, each standard module named as the library names it, and its code
   * filled as a read fills it, so a body compares with the look as read. */
  const ruledNamed = (body: Parameters<typeof ruled>[0]) => {
    const library = loadLibrary(), out = ruled(body, library);
    return { ...out, layers: withCode(out.layers.map((l) => ({ ...l,
      modules: keepStandardTitles(l.modules, library) })), library) };
  };

  /** A look as GET answers, its globals as they play now (upgradeGlobals): `mine` adds the number of its version,
   * `versions` the versions themselves. */
  function presentLook(look: Look, { versions = false, mine = false } = {}) {
    const { versions: list, version: _, ...rest } = upgradeGlobals(look);
    return {
      ...rest, ownerName: ownerName(look.owner) || look.ownerName || '', summary: rest.summary ?? '',
      layers: rest.layers ?? [], duration: rest.duration ?? DEFAULT_DURATION, shared: rest.shared === true,
      reviewed: rest.reviewed === true, hidden: rest.hidden === true,
      versionCount: Array.isArray(list) ? list.length : 0,
      ...(mine ? { version: currentN(look) } : {}),
      ...(versions ? { versions: Array.isArray(list) ? list.map(upgradeGlobals) : [] } : {}),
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
    const look: Partial<Look> = { owner: user.id, ownerName: user.username, ...body, ...ruledNamed(body),
      chain: CHAIN,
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

  /** `was` with `body` (PUT /api/looks/:id) applied by `user`, as saved, and whether anything changed. A change to
   * what plays is a version made `how`. The look is read again after the code gate's wait; the rest
   * (the version, its number, the history) is one synchronous update of the look as it is then. */
  async function revise(was: Look, user: User, body: z.output<typeof LookPatch>, how: 'auto' | 'import' = 'auto') {
    const { id } = was;
    const ruledNow = body.layers === undefined ? undefined
      : ruledNamed({ ...body, layers: body.layers, summary: body.summary ?? was.summary });
    await allowCode(ruledNow ? ruledNow.layers : was.layers);   // only new library layers change a custom look
    const look = visibleLook(id, user);
    const isOwner = auth.can(user, 'edit', look);
    const patch: Partial<Look> = {};
    const changed = <K extends keyof Look>(k: K, v: Look[K], was = look[k]) => {
      if (!isDeepStrictEqual(v, was)) patch[k] = v;
    };
    // An import that reads as the look leaves it unchanged; a PUT saves its words as sent.
    const same = (k: 'title' | 'summary') => how === 'import' && body[k] === (look[k] ?? '');
    if (body.title !== undefined && !same('title')) patch.title = body.title;
    if (body.summary !== undefined && !same('summary')) patch.summary = body.summary;
    if (ruledNow) {
      body.layers = ruledNow.layers;
      if (ruledNow.summary !== (body.summary ?? was.summary)) patch.summary = ruledNow.summary;
    }
    if (body.shared !== undefined) {
      patch.shared = body.shared;
      if (body.shared && look.shared !== true) patch.sharedAt = stamp();
    }
    // What plays (PLAYS; null clears bpm, globals and automation). A change is a new version; one that changes the
    // frames (not a tempo that is only a grid) also drops the bake and the review.
    if (body.bpm !== undefined) changed('bpm', body.bpm ?? undefined);
    if (body.layers !== undefined) changed('layers', body.layers, look.layers ?? []);
    if (body.duration !== undefined) changed('duration', body.duration, look.duration ?? DEFAULT_DURATION);
    if (body.globals !== undefined) changed('globals', body.globals ?? undefined);
    const globals = 'globals' in patch ? patch.globals : look.globals;
    if (body.automation !== undefined || 'globals' in patch) {
      changed('automation', lanes(body.automation === undefined ? look.automation ?? null : body.automation,
        globals, how === 'import'));
    }
    const after = { ...look, ...patch };
    const frames = (l: Look) => `${l.duration ?? DEFAULT_DURATION}:${layersHash(renderFields(l))}`;
    const versioned = playsChanged(look, after);
    const layersChanged = versioned && frames(look) !== frames(after);
    const from = body.restoredFrom;
    if (from !== undefined && !isOwner) throw new HttpError(404, 'Look not found.');
    if (from !== undefined && !versionsOf(look).some((v) => v.n === from)) {
      throw new HttpError(400, `restoredFrom: the look has no version ${from}.`);
    }
    if (versioned) Object.assign(patch, revisedFields(look, from ? { how: 'restore', from } : { how }));
    if (body.versionName !== undefined) {   // "Save a named version…": names the version the look is now
      if (!isOwner) throw new HttpError(404, 'Look not found.');
      const next = { ...look, ...patch };
      Object.assign(patch, nameFields(next, currentN(next), body.versionName));
    }
    for (const k of ['bake', 'reviewed', 'reviewedBy', 'flashOverride'] as const) {
      if (!layersChanged) delete patch[k];   // set below as the change asks
    }
    const unset: Partial<Look> = { summary: '', shared: false };
    const changes = (['title', 'summary', 'shared', 'bpm'] as const)
      .filter((k) => k in patch && patch[k] !== (look[k] ?? unset[k]));
    // Only the owner edits; a curator may also set `reviewed` and `hidden` on a look shared with them.
    if (!isOwner && (changes.length || versioned || !auth.can(user, 'review', look))) {
      throw new HttpError(404, 'Look not found.');
    }
    if (body.flashOverride !== undefined && body.reviewed !== true) {
      throw new HttpError(400, 'flashOverride goes with reviewed: true.');
    }
    if (body.reviewed !== undefined && body.reviewed !== (look.reviewed === true)) {
      if (!auth.can(user, 'review', look)) throw new HttpError(403, 'Only curators can mark a look reviewed.');
      const override = body.flashOverride ?? '';
      const blocker = body.reviewed && (layersChanged ? 'The code changed. Bake it again first.'
        : reviewBlocker(look, { override, seconds: bakes.seconds(look) }));
      if (blocker) throw new HttpError(409, blocker);
      Object.assign(patch, { reviewed: body.reviewed, reviewedBy: body.reviewed ? user.username : undefined,
        flashOverride: undefined });
      // Approving frames that fail the flash check: the curator's reason stays on the look, and in the log.
      if (body.reviewed && override && look.bake?.analysis?.flicker?.ok === false && !look.bake.ok) {
        patch.flashOverride = { reason: override, by: user.username, at: new Date().toISOString() };
        log.info?.(`[review] look ${id}: ${user.username} approved its flashing frames: ${JSON.stringify(override)}`);
      }
    }
    if (body.hidden !== undefined && body.hidden !== (look.hidden === true)) {
      if (!auth.can(user, 'review', look)) throw new HttpError(403, 'Only curators can hide a look.');
      Object.assign(patch, { hidden: body.hidden || undefined, hiddenBy: body.hidden ? user.username : undefined });
    }
    // New code needs a fresh review, unless it plays exactly as a version a curator reviewed (a restore, an undo).
    const kept = body.reviewed === undefined && layersChanged
      ? reviewFor(versionsOf({ ...look, ...patch }), after) : undefined;
    if (kept) {
      Object.assign(patch, { reviewed: true, reviewedBy: kept.by || undefined, flashOverride: kept.flashOverride });
    }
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
