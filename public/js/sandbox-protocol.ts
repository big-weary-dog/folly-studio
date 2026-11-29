// The sandbox's messages (SPEC "Sandbox protocol"), as types: what the runtime sends the worker, what the worker
// sends back, and what the runtime receives, which pattern code can forge (sandbox-messages.ts reads it).
import type { ExtraKey } from '../../shared/plays.ts';
import type { Automation, Globals } from '../../shared/schemas/look.ts';
import type { LibraryEntry, Rig } from '../../shared/schemas/rig.ts';
import type { LayerInput } from '../../core/pattern-core.ts';

/** A look's globals, automation and tempo, as the sandbox takes them. */
export type Extra = { [K in ExtraKey]?: { globals: Globals | null, automation: Automation | null, bpm: number }[K] };
/** A layer of a look, as sent. */
export type Layer = LayerInput & { id: string };

/** What the runtime asks of the worker. */
export type ToSandbox = { type: 'init'; rig: Rig; library: Pick<LibraryEntry, 'name' | 'kind' | 'code'>[] }
  | ({ type: 'look'; layers: Layer[] } & Extra)
  | { type: 'frame'; seq: number; t: number };

type Compiled<Id = string> = { id: Id; ok: boolean; error?: string; params: Record<string, unknown> };
type Report<Id> = Compiled & { modules: (Compiled<Id> & { upgraded?: unknown })[] };
/** A layer's compile report: its own and each module's (flat, depth first). */
export type LayerReport = Report<string>;
/** A layer (or one of its modules) that failed this frame. */
export type FrameError = { id: string; module?: string; error: string };

/** What the worker answers. */
export type FromWorker = { type: 'ready' }
  | { type: 'compiled'; layers: Report<string | undefined>[] }   // a module may have no id
  | { type: 'frame'; seq: number; rgb: Float32Array; errors: { id: string | null; module?: string | null;
    error: string }[]; ms: number; layerMs: Record<string, number> }
  | { type: 'error'; seq?: number; request: ToSandbox['type']; error: string };
/** What the runtime receives: pattern code can post too, so every field but `type` is checked before it is used. */
export type FromWorkerRaw = { type: FromWorker['type'];
  seq?: unknown; layers?: unknown; rgb?: unknown; errors?: unknown; ms?: unknown; layerMs?: unknown;
  request?: unknown; error?: unknown };
