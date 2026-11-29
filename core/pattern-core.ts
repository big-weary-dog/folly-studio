// pattern-core.ts: Folly Studio's pattern runtime (SPEC "Sandbox protocol"). Pure ES modules: no
// DOM, no globals touched. It runs in the sandbox's worker (Vite builds it in), in the boxes, from its source (the
// render box's realm takes it as one script: src/core-script.ts), and in the Node tests on our own library patterns.
export type { Colour, RGB } from './colour.ts';
export { DIRECTIONS, OLD_DIRECTIONS } from './directions.ts';
export type { Direction } from './directions.ts';
export { DEFAULT_PALETTE, PALETTE_ROLES } from './palette.ts';
export type { PaletteColours, PaletteHex, PaletteRole } from './palette.ts';
export { STDLIB } from './stdlib.ts';
export { compileModule, describeError } from './compile.ts';
export type { Compiled } from './compile.ts';
export {
  normalizeParams, readText, resolveParams, SOURCE_PARAMS, TEXT_MAX, upgradedParams, withSourceParams,
} from './params.ts';
export type { ParamSchema } from './params.ts';
export { pickText, readPick } from './picks.ts';
export { pictureProblem, readPicture } from './picture.ts';
export type { Picture } from './picture.ts';
export type { PickBlend } from './picks.ts';
export {
  automationAt, macroNameOk, MAX_LANES, MAX_MACROS, MAX_POINTS, normalizeGlobals, OLD_GLOBALS, prepareLook,
  upgradeGlobals,
} from './globals.ts';
export type { G, PreparedLook, Values } from './globals.ts';
export { isBinding } from './modulate.ts';
export { groupsByTag, pixelsForGroups, prepareScene, tagCentres, tagMask } from './scene.ts';
export type { Scene } from './scene.ts';
export { FLASH, flashLimits, FlashWatch } from './flash.ts';
export type { Flashes, FlashLimits } from './flash.ts';
export {
  DEFAULT_DURATION, layerEnvelope, lookDuration, MAX_CLIPS, MAX_DURATION, MIN_DURATION, normalizeClips, TRANSITIONS,
  transitionWeight,
} from './timeline.ts';
export { BLENDS, CHAIN_KINDS, MODULE_KINDS, SOURCE_BLENDS } from './kinds.ts';
export type { Blend, ModuleKind, SourceBlend } from './kinds.ts';
export { compileChain, compileLayer, layerModules, prepareLayer } from './layer.ts';
export type { LayerInput, PreparedLayer } from './layer.ts';
export { renderFrame } from './render.ts';
export { isStageEnd, stageOf } from './slots.ts';
export {
  LIGHT, type Light, LIGHT_LIMITS, ledChannels, ledLight, lightByte, lightOf, prepareLight,
} from './light.ts';
export { toChannels } from './output.ts';
export { BLUR_MODES, MAX_RADIUS, neighbourGraph } from './spatial.ts';
export type { BlurMode, Neighbours } from './spatial.ts';
export { linkMap, waveStep } from './links.ts';
export type { Links } from './links.ts';
export type { Pixel } from './pixel.ts';
export type { CompiledLink } from './chain.ts';
