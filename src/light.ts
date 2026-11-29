// The light settings on the server (SPEC "Light and output"): <STUDIO_DATA>/light.json, the one stored place. The
// .fseq download, the bake checks and the preview read it; the Light page writes it. A missing or broken file is the
// defaults, field by field (the core's lightOf), so nothing needs migrating; edits by hand apply on the next read.
import { type Light, lightOf } from '../core/pattern-core.ts';
import { settingsFile } from './settings-file.ts';

type Log = { warn?: (...a: unknown[]) => void };

export function createLightStore({ file, log = console }: { file: string, log?: Log }) {
  const stored = settingsFile({ file, parse: lightOf, broken: 'using the defaults', log });
  return {
    /** The settings as stored now. */
    current: stored.current,
    /** Writes new settings (checked by the route), whole; resolves to them. */
    save: (next: Partial<Light>): Promise<Light> => stored.save(lightOf(next)),
  };
}
export type LightStore = ReturnType<typeof createLightStore>;
