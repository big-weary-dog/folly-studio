// The rig's groups as the Studio picks and shows them: each one's LEDs (the core's membership rule), its tree and
// its ancestors.
import { pixelsForGroups, prepareScene } from '../../../../core/scene.ts';
import type { Rig, RigGroup } from '../../../../shared/schemas/rig.ts';

export type GroupIndex = ReturnType<typeof buildGroupIndex>;
/** Each group's LEDs as masks, its tree and its ancestors. */
export function buildGroupIndex(rig: Rig) {
  const scene = prepareScene(rig), byId = scene.groupById;
  const masks = new Map<string, Uint8Array>(), counts = new Map<string, number>();
  const children = new Map<string | null, RigGroup[]>();
  for (const g of scene.groups) {
    const idx = pixelsForGroups(scene, [g.id]), mask = new Uint8Array(scene.count);
    for (const k of idx) mask[k] = 1;
    masks.set(g.id, mask);
    counts.set(g.id, idx.length);
    const p = g.parent ?? null;
    children.set(p, [...(children.get(p) || []), g]);
  }
  return {
    masks, counts, children, byId, root: scene.root?.id ?? '',
    /** Where a layer plays (its groups, else its tags; neither: the whole rig) as a mask, with `also`'s groups lit. */
    layerMask(groups?: readonly string[], tags?: readonly string[], ...also: (string | null)[]) {
      const mask = new Uint8Array(scene.count);
      for (const k of pixelsForGroups(scene, groups, tags)) mask[k] = 1;
      for (const id of also) if (id) masks.get(id)?.forEach((on, k) => { if (on) mask[k] = 1; });
      return mask;
    },
    ancestors(id: string) {
      const out: string[] = [];
      for (let g = byId.get(id); g?.parent; g = byId.get(g.parent)) out.push(g.parent);
      return out;
    },
  };
}
