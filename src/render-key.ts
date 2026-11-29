// What a bake renders of a look, and the keys its frames are known by: bakes are deterministic, so a look that renders
// what another already baked (the same renderKey) takes its frames instead of baking again.
import { DEFAULT_DURATION, type LayerInput } from '../core/pattern-core.ts';
import { EXTRAS, type PlaysKey } from '../shared/schemas/look.ts';
import { sha256 } from './hash.ts';
import { findModule } from './look-walk.ts';

export const DEFAULT_BAKE_SECONDS = 120;

/** The seconds a bake of `look` renders: its duration (default 30), at most `max`. */
export function bakeSeconds(look: { duration?: unknown } | null | undefined, max = DEFAULT_BAKE_SECONDS) {
  const d = Number(look?.duration);
  return Math.min(max, Number.isFinite(d) && d > 0 ? d : DEFAULT_DURATION);
}

// A binding that counts beats (an LFO in beats, or the tempo): a number param's, a colour pick's rotate or a
// modulator's (a macro's mod).
const beatsLfo = (params: object | undefined | null): boolean => Object.values(params || {})
  .some((v) => v && typeof v === 'object' && (v.mod === 'lfo' ? v.unit === 'beats' : v.mod === 'beats'
    || beatsLfo({ r: v.rotate })));
/** What a bake renders of a look: what plays (PLAYS; the duration as the seconds baked). */
type Renders = { [K in PlaysKey]?: unknown } & { layers?: readonly LayerInput[] };

const readsBpm = (code: unknown) => typeof code === 'string'
  && /\bG(?:\s|\/\*[\s\S]*?\*\/)*(?:\.\s*bpm\b|\[\s*(['"])bpm\1\s*\])/.test(code);

/**
 * What a bake renders besides the duration: the plain `layers` when the look has no globals, no automation, no LFO
 * in beats and no code that may read tempo, else { layers, globals, automation, bpm }.
 */
export function renderFields(look: Renders | null | undefined) {
  const layers = look?.layers ?? [];
  const macros = (look?.globals as { macros?: Record<string, { mod?: unknown }> } | null)?.macros;
  const beats = !!findModule(layers, ({ module: m }) => m && (beatsLfo(m.params as object) || readsBpm(m.code)))
    || beatsLfo(Object.fromEntries(Object.entries(macros ?? {}).map(([k, m]) => [k, m?.mod])));
  if (!look?.globals && !look?.automation && !beats) return layers;
  // Keys in PLAYS order (layers, globals, automation, bpm): the hash of every bake made so far depends on it.
  return { layers, ...Object.fromEntries(EXTRAS.map((k) => [k, k === 'bpm' && !beats ? null : look![k] ?? null])) };
}

/** Which version of a look's code a bake belongs to: layersHash(renderFields(look)). */
export function layersHash(fields: unknown) {
  return sha256(JSON.stringify(fields ?? []));
}

/** What a bake's frames depend on: the look's render fields, the seconds baked and the box's own files. */
export function renderKey(look: Renders, seconds: number, boxDigest = '') {
  return sha256(JSON.stringify({ v: 1, fields: renderFields(look), seconds, boxDigest }));
}
