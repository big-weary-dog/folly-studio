// The steps of a look's edit (PUT /api/looks/:id, and an import that overrules a look: spec/looks "Look files"), each
// a patch onto the look as it is: what plays, the version it makes, and a curator's review and hiding. Pure but for
// the log line an approved flash leaves; src/api-looks.ts loads, saves and does the rest.
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { DEFAULT_DURATION } from '../core/pattern-core.ts';
import type { LookPatch } from '../shared/schemas/api.ts';
import { automationFor, type Globals, playsChanged } from '../shared/schemas/look.ts';
import { HttpError, parse } from './http.ts';
import type { Logger } from './log.ts';
import { reviewBlocker, reviewFor } from './look-review.ts';
import { currentN, nameFields, revisedFields, versionsOf } from './look-versions.ts';
import { layersHash, renderFields } from './render-key.ts';
import type { StoredLook as Look } from './store.ts';

type Body = z.output<typeof LookPatch>;
export type How = 'auto' | 'import';

/** A look's automation against its globals (a 400 naming the lane when one does not fit); an import's lanes for
 * macros its globals lack are dropped. */
export const lanes = (automation: unknown, globals: Globals | null | undefined, imported = false) => {
  if (imported && automation && typeof automation === 'object' && !Array.isArray(automation)) {
    automation = Object.fromEntries(Object.entries(automation)
      .filter(([name]) => Object.hasOwn(globals?.macros ?? {}, name)));
  }
  return parse(z.object({ automation: automationFor(globals) }), { automation }).automation ?? undefined;
};

/** What plays (PLAYS) as `body` changes it (null clears bpm, globals and automation): only what differs. */
export function playsPatch(look: Look, body: Body, how: How): Partial<Look> {
  const patch: Partial<Look> = {};
  const changed = <K extends keyof Look>(k: K, v: Look[K], was = look[k]) => {
    if (!isDeepStrictEqual(v, was)) patch[k] = v;
  };
  if (body.bpm !== undefined) changed('bpm', body.bpm ?? undefined);
  if (body.layers !== undefined) changed('layers', body.layers, look.layers ?? []);
  if (body.duration !== undefined) changed('duration', body.duration, look.duration ?? DEFAULT_DURATION);
  if (body.globals !== undefined) changed('globals', body.globals ?? undefined);
  const globals = 'globals' in patch ? patch.globals : look.globals;
  if (body.automation !== undefined || 'globals' in patch) {
    changed('automation', lanes(body.automation === undefined ? look.automation ?? null : body.automation,
      globals, how === 'import'));
  }
  return patch;
}

const frames = (l: Look) => `${l.duration ?? DEFAULT_DURATION}:${layersHash(renderFields(l))}`;

/** The version `patch` makes: a change to what plays is one, made `how` (or a restore of `restoredFrom`); one that
 * changes the frames (not a tempo that is only a grid) also drops the bake and the review. `versionName` names the
 * version the look is then. Only the owner restores or names (404 for anyone else). */
export function versionStep(look: Look, patch: Partial<Look>, body: Body, how: How, isOwner: boolean) {
  const after = { ...look, ...patch };
  const versioned = playsChanged(look, after);
  const layersChanged = versioned && frames(look) !== frames(after);
  const from = body.restoredFrom;
  if (from !== undefined && !isOwner) throw new HttpError(404, 'Look not found.');
  if (from !== undefined && !versionsOf(look).some((v) => v.n === from)) {
    throw new HttpError(400, `restoredFrom: the look has no version ${from}.`);
  }
  const step: Partial<Look> = versioned ? revisedFields(look, from ? { how: 'restore', from } : { how }) : {};
  if (body.versionName !== undefined) {   // "Save a named version…": names the version the look is now
    if (!isOwner) throw new HttpError(404, 'Look not found.');
    const next = { ...after, ...step };
    Object.assign(step, nameFields(next, currentN(next), body.versionName));
  }
  if (!layersChanged) for (const k of ['bake', 'reviewed', 'reviewedBy', 'flashOverride'] as const) delete step[k];
  return { step, versioned, layersChanged };
}

/** A curator's `reviewed` (with a `flashOverride` reason for frames that fail the flash check) and `hidden`, as a
 * patch; 403 for anyone else, 409 when the look is not ready for review. */
export function moderation(look: Look, body: Body, { username, mayReview, layersChanged, seconds, log }: {
  username: string, mayReview: boolean, layersChanged: boolean, seconds: () => number, log: Logger }) {
  const patch: Partial<Look> = {};
  if (body.flashOverride !== undefined && body.reviewed !== true) {
    throw new HttpError(400, 'flashOverride goes with reviewed: true.');
  }
  if (body.reviewed !== undefined && body.reviewed !== (look.reviewed === true)) {
    if (!mayReview) throw new HttpError(403, 'Only curators can mark a look reviewed.');
    const override = body.flashOverride ?? '';
    const blocker = body.reviewed && (layersChanged ? 'The code changed. Bake it again first.'
      : reviewBlocker(look, { override, seconds: seconds() }));
    if (blocker) throw new HttpError(409, blocker);
    Object.assign(patch, { reviewed: body.reviewed, reviewedBy: body.reviewed ? username : undefined,
      flashOverride: undefined });
    // Approving frames that fail the flash check: the curator's reason stays on the look, and in the log.
    if (body.reviewed && override && look.bake?.analysis?.flicker?.ok === false && !look.bake.ok) {
      patch.flashOverride = { reason: override, by: username, at: new Date().toISOString() };
      log.info?.(`[review] look ${look.id}: ${username} approved its flashing frames: ${JSON.stringify(override)}`);
    }
  }
  if (body.hidden !== undefined && body.hidden !== (look.hidden === true)) {
    if (!mayReview) throw new HttpError(403, 'Only curators can hide a look.');
    Object.assign(patch, { hidden: body.hidden || undefined, hiddenBy: body.hidden ? username : undefined });
  }
  return patch;
}

/** New code needs a fresh review, unless it plays exactly as a version a curator reviewed (a restore, an undo): that
 * review, kept, as a patch (none when nothing is kept). */
export function keptReview(look: Look, patch: Partial<Look>) {
  const kept = reviewFor(versionsOf({ ...look, ...patch }), { ...look, ...patch });
  return kept ? { reviewed: true, reviewedBy: kept.by || undefined, flashOverride: kept.flashOverride } : undefined;
}
