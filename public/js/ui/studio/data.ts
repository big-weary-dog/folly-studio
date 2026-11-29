// What the Studio loads once a page: the rig (SPEC "Rig"), the palettes and the pattern library.
import { api, fetchJSON } from '../../api.ts';
import type { Palette } from '../../../../shared/schemas/look.ts';
import type { Rig, RigName } from '../../../../shared/schemas/rig.ts';
import { rig } from '../session.ts';

/** load() once: its promise is shared, and forgotten if it fails so the next call tries again. */
const once = <T>(load: () => Promise<T>) => {
  let p: Promise<T> | null = null;
  return () => (p ||= load().catch((err) => { p = null; throw err; }));
};
/** Each rig's file (SPEC "Rig"), both built under their content hashes; the session's `rig` picks one. */
const RIG_URLS: Record<RigName, string> = { folly: new URL('../../../data/rig-folly.json', import.meta.url).href,
  cog: new URL('../../../data/rig.json', import.meta.url).href };
export const loadRig = once(() => fetchJSON<Rig>(RIG_URLS[rig.peek()]));
/** [{ name, theme, low, body, accent, high }] from data/palettes.json (td/palettes, by tools/build_palettes.py). */
export const loadPalettes = once(() => fetchJSON<{ palettes?: (Palette & { theme: string })[] }>(
  new URL('../../../data/palettes.json', import.meta.url).href).then((d) => d.palettes || []));
export const loadLibrary = once(() => api.library().then((r) => r.patterns || []));
