// How a chain is drawn (tree.tsx): each module's joint on the came and the reaches beside it.
import { isStageEnd } from '../../../../core/slots.ts';
import type { Module } from '../../../../shared/schemas/look.ts';

export type Reach = { kind: Module['kind'] | 'input'; from: number; to: number; lane?: number };
/** Each module's joint on the came (how a source combines, 'input' if it only feeds a filter; else its kind), and the
 * reaches, rows `from` to `to`: each enabled warp or filter not attached to one module over everything above it up
 * to a stage's end (isStageEnd), and a filter's input feed. Lane 0 is outermost; one inside a longer one, lane 1. */
export function chainWires(mods: Module[]) {
  const on = (m: Module) => m.enabled !== false, isSrc = (m: Module) => m.kind === 'source' || m.kind === 'composite';
  const size = (r: Reach) => r.to - r.from, reaches: Reach[] = [];
  const first = mods.findIndex((m) => on(m) && isSrc(m) && m.as !== 'input');
  let top = 0;
  mods.forEach((m, i) => {
    if (!on(m) || isSrc(m) || m.on) return;       // an attached module works on its own module alone
    if (i > top) reaches.push({ kind: m.kind, from: top, to: i });
    const src = m.kind === 'filter' ? mods.findIndex((s) => s.id === m.input && on(s)) : -1;
    if (src >= 0 && src < i) reaches.push({ kind: 'input', from: src, to: i });
    if (isStageEnd(m)) top = i;
  });
  reaches.forEach((r, i) => { r.lane = reaches.some((o, j) => o.from <= r.to && r.from <= o.to
    && (size(o) > size(r) || (size(o) === size(r) && j < i))) ? 1 : 0; });
  return { first, reaches, joins: mods.map((m, i) => (!isSrc(m) ? m.kind : m.as === 'input' ? 'input'
    : m.blend || (i === first ? 'over' : 'add'))) };
}
