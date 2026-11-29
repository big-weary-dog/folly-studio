// What a chain holds and how its parts combine (SPEC "Modules"): the module kinds and blends by name, and as the
// numbers the run reads. A leaf: it imports nothing.

export const MODULE_KINDS = Object.freeze(['source', 'warp', 'filter'] as const);
export type ModuleKind = (typeof MODULE_KINDS)[number];
/** What a chain may hold: the library's kinds, and a composite of sub-layers. */
export const CHAIN_KINDS = Object.freeze([...MODULE_KINDS, 'composite'] as const);
export const BLENDS = Object.freeze(['add', 'over', 'max', 'multiply'] as const);
export type Blend = (typeof BLENDS)[number];
/** How a source combines into its chain: a layer's blends, and `under` (beneath what is above it). */
export const SOURCE_BLENDS = Object.freeze([...BLENDS, 'under'] as const);
export type SourceBlend = (typeof SOURCE_BLENDS)[number];
// SPATIAL: a filter the core runs over the layer at once; COMPOSITE: sub-layers, a source to the chain round it.
export const SOURCE = 0, WARP = 1, FILTER = 2, SPATIAL = 3, COMPOSITE = 4;
export const OVER = 0, ADD = 1, MAX = 2, MULTIPLY = 3, UNDER = 4;
export const BLEND = { over: OVER, add: ADD, max: MAX, multiply: MULTIPLY, under: UNDER };
export const KIND: Record<string, number> = { source: SOURCE, warp: WARP, filter: FILTER, composite: COMPOSITE };
export const isSourceBlend = (b: unknown): b is SourceBlend => SOURCE_BLENDS.includes(b as SourceBlend);
export const isBlend = (b: unknown): b is Blend => BLENDS.includes(b as Blend);
