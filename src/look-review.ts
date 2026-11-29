// The review rule: what a look needs before it is marked reviewed, and the review a version that plays the same
// already had (spec/looks "Versions").
import { canonical, playsOf } from '../shared/plays.ts';
import { flickerReason } from './frames.ts';
import type { Stored as Version } from './look-versions.ts';
import { bakeSeconds, layersHash, renderFields } from './render-key.ts';
import type { StoredLook as Look } from './store.ts';

/** The review of a version that plays exactly as `look` does, if one was reviewed. */
export function reviewFor(versions: Version[], look: Look) {
  const plays = canonical(playsOf(look));
  return versions.findLast((v) => v.reviewed && 'bpm' in v && canonical(playsOf(v)) === plays)?.reviewed;
}

/**
 * Why a look cannot be marked reviewed yet ('' when it can): it needs a passing bake of its code. Failing
 * only the flash check, it passes when a curator gives a reason (`override`).
 */
export function reviewBlocker(look: Look, { override = '', seconds = bakeSeconds(look) } = {}) {
  const b = look?.bake;
  const flashing = b?.status === 'done' && b.ok === false && b.analysis?.flicker?.ok === false;
  if (flashing && !override) {
    return `${flickerReason(b.analysis)} A look that fails the flash check needs a curator's reason to be marked `
      + 'reviewed.';
  }
  if (!b || !['done', 'failed'].includes(b.status)) {
    return 'Bake this look in the render box first: only looks with a passing bake can be marked reviewed.';
  }
  if (b.layersHash !== layersHash(renderFields(look))) {
    return 'The code changed since the last bake. Bake it again first.';
  }
  if (b.seconds !== seconds) return 'The length changed since the last bake. Bake it again first.';
  if (!b.ok && !flashing) return `The last bake failed: ${b.reason || 'no reason given'}`;
  return '';
}
