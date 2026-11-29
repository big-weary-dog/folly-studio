// Layers and modules as the Studio holds them: making them, from the library and presets, and cleaning them to save.
import type { Globals, Layer as Saved, Module, SubLayer } from '../../../../shared/schemas/look.ts';
import type { LibraryEntry, ModuleEntry, PresetEntry, Rig } from '../../../../shared/schemas/rig.ts';
import { flatModules, mapEvery } from '../../../../shared/tree.ts';
import { randomId } from '../kit/format.ts';

/** A layer as the Studio holds it (SPEC "Modules"): a chain, never code and params; `enabled: false` when silent. */
export type Layer = Extract<Saved, { modules: unknown }> & { enabled?: boolean };
type Kind = Module['kind'];
type Blend = Layer['blend'];

export const BLEND_MODES: { value: Blend; label: string; help: string }[] = [
  { value: 'over', label: 'Over', help: 'Replaces what is below, by alpha × level' },
  { value: 'add', label: 'Add', help: 'Sums light' },
  { value: 'max', label: 'Max', help: 'Keeps the brighter channel' },
  { value: 'multiply', label: 'Multiply', help: 'Tints what is below' },
];
export const KIND_LABELS: Record<Kind, string> = { source: 'Source', warp: 'Warp', filter: 'Filter',
  composite: 'Composite' };
const isBlend = (b: unknown): b is Blend => BLEND_MODES.some((x) => x.value === b);
/** The one Blend list (spec/studio "Composition"): a layer's, or with `dflt` a module's or sub-layer's, Under too and
 * its default (Over first, Add after) the value '', as a saved blend left unset reads. */
export const blendOptions = (dflt?: 'over' | 'add'): [string, string, string][] => [
  ...BLEND_MODES.map((b): [string, string, string] => [b.value === dflt ? '' : b.value, b.label, b.help]),
  ...(dflt ? [['under', 'Under', 'Goes beneath what is already there'] as [string, string, string]] : [])];

/** A new module. */
function makeModule({ kind = 'source', title, code, ref, params = {} }: Partial<Module> = {}): Module {
  return { id: randomId('m'), kind, title: title || `New ${kind}`, ...(ref ? { ref } : {}), code: code || '',
    params: { ...params } };
}

/** A library entry as a module that remembers where it came from. */
export const moduleFromLibrary = (e: ModuleEntry) => makeModule({ kind: e.kind || 'source', title: e.title || e.name,
  ref: e.name, code: e.code });
export const isPreset = (e: { kind?: string }): e is PresetEntry => e.kind === 'preset';

/** The rig's whole: the root of its group tree. */
const rootId = (rig: Rig | null) => (rig?.groups || []).find((g) => g.parent == null)?.id ?? '';

export function makeLayer({ title = 'Layer', groups, tags, blend = 'add', level = 1, clips, modules }:
  Partial<Layer>, rig: Rig | null): Layer {
  return { id: randomId('l'), title, modules: modules?.length ? cloneModules(modules) : [makeModule({ title })],
    groups: groups ? [...groups] : tags?.length ? [] : [rootId(rig)],
    ...(tags?.length ? { tags: [...tags] } : {}), blend, level,
    ...(clips?.length ? { clips: clips.map((c) => ({ ...c })) } : {}) };
}

/** Copies of the whole module tree with fresh ids; inputs and attachments follow the copies. */
function cloneModules(modules: Module[]) {
  const ids = new Map(flatModules(modules).map((m) => [m.id, randomId('m')]));
  return mapEvery(modules.map(cleanModule), (m) => {
    const c = { ...m, id: ids.get(m.id)! };
    for (const key of ['input', 'on'] as const) if (c[key]) c[key] = ids.get(c[key]) ?? c[key];
    return c;
  });
}

export const layerFromPattern = (p: ModuleEntry, rig: Rig | null) => makeLayer({ title: p.title || p.name || 'Layer',
  modules: [moduleFromLibrary(p)] }, rig);

/** A preset's layers, bottom first (SPEC "Library"): each module the library's by its ref, with the preset's params,
 * blend and input, fresh ids; on the whole rig. Null when the library lacks a module. */
export function presetLayers(p: PresetEntry, library: LibraryEntry[], rig: Rig | null): Layer[] | null {
  const byName = new Map(library.filter((e): e is ModuleEntry => !isPreset(e)).map((e) => [e.name, e]));
  if (p.layers.some((l) => l.modules.some((m) => !byName.has(m.ref)))) return null;
  return p.layers.map((l, n) => makeLayer({
    title: l.title || (p.layers.length > 1 ? `${p.title} ${n + 1}` : p.title), blend: l.blend ?? 'add',
    level: l.level ?? 1,
    modules: l.modules.map((m) => {
      const e = byName.get(m.ref)!, made = moduleFromLibrary(e);
      return cleanModule({ ...made, id: m.id ?? made.id, title: m.title || made.title, params: m.params ?? {},
        blend: m.blend, as: m.as, input: m.input, enabled: m.enabled === false ? false : undefined });
    }),
  }, rig));
}

/** A look's globals with what a preset needs: its macros the look lacks, and its palette when the look has none;
 * everything else stays the look's. */
export function withPresetGlobals(look: Globals | null | undefined, p: PresetEntry): Globals | undefined {
  const want = p.globals;
  if (!want) return look ?? undefined;
  const macros = { ...want.macros, ...look?.macros };
  return { ...look, ...(!look?.palette && want.palette ? { palette: want.palette } : {}),
    ...(Object.keys(macros).length ? { macros } : {}) };
}

/** Only the fields a saved module keeps (SPEC "Modules"). */
function cleanModule(m: Partial<Module>): Module {
  const kind = m.kind && KIND_LABELS[m.kind] ? m.kind : 'source';
  return {
    id: String(m.id || 'm1'), kind, title: String(m.title || KIND_LABELS[kind]),
    ...(typeof m.ref === 'string' && m.ref ? { ref: m.ref } : {}), code: String(m.code || ''),
    params: m.params && typeof m.params === 'object' ? JSON.parse(JSON.stringify(m.params)) : {},
    ...(kind === 'filter' && m.input ? { input: String(m.input) } : {}),
    ...((kind === 'warp' || kind === 'filter') && m.on ? { on: String(m.on) } : {}),
    ...(kind === 'source' && m.as === 'input' ? { as: 'input' } : {}),
    ...(isBlend(m.blend) || m.blend === 'under' ? { blend: m.blend } : {}),
    ...(m.enabled === false ? { enabled: false } : {}),
    ...(kind === 'composite' ? { layers: (m.layers ?? []).map((l) => cleanSub(l)) } : {}),
  };
}

/** Only the fields a saved sub-layer keeps (spec/library "Composites"). */
const cleanSub = (l: SubLayer): SubLayer => ({ id: String(l.id), title: String(l.title || 'Sub-layer'),
  modules: l.modules.map(cleanModule), ...(l.blend ? { blend: l.blend } : {}),
  ...(typeof l.level === 'number' ? { level: l.level } : {}), ...(l.groups ? { groups: [...l.groups] } : {}),
  ...(l.tags?.length ? { tags: [...l.tags] } : {}), ...(l.enabled === false ? { enabled: false } : {}) });

/** mods with m after the selected module, so it works on it; a filter that reads its input (x) takes the nearest
 * hidden source above it. */
export function insertModule(mods: Module[], m: Module, selectedId?: string) {
  const i = mods.findIndex((x) => x.id === selectedId), at = i < 0 ? mods.length : i + 1;
  if (m.kind === 'filter' && /\bx\s*\[/.test(m.code ?? '')) {
    m.input = mods.slice(0, at).reverse().find((x) => x.kind === 'source' && x.as === 'input')?.id;
  }
  return [...mods.slice(0, at), m, ...mods.slice(at)];
}

/** Only the fields a saved look keeps (SPEC "Looks"). */
export function cleanLayer(l: Partial<Layer>): Layer {
  return {
    id: String(l.id), title: String(l.title || 'Layer'),
    modules: (Array.isArray(l.modules) ? l.modules : []).map(cleanModule),
    ...(Array.isArray(l.groups) ? { groups: [...l.groups] } : {}), ...(l.tags?.length ? { tags: [...l.tags] } : {}),
    blend: isBlend(l.blend) ? l.blend : 'add',
    level: Number.isFinite(Number(l.level)) ? Math.min(1, Math.max(0, Number(l.level))) : 1,
    // Timeline clips pass through untouched (the server validates them).
    ...(Array.isArray(l.clips) ? { clips: l.clips.map((c) => ({ ...c })) } : {}),
  };
}

/** Normalise layers from the server or a file: layer and module ids unique, fields present. */
export function normaliseLayers(layers: unknown, rig: Rig | null) {
  const seen = new Set<string>();
  return (Array.isArray(layers) ? layers : []).map((l: Partial<Layer>) => {
    const c = cleanLayer(l || {});
    if (!c.id || seen.has(c.id)) c.id = randomId('l');
    seen.add(c.id);
    const mods = new Set<string>();
    for (const m of flatModules(c.modules)) { if (mods.has(m.id)) m.id = randomId('m'); mods.add(m.id); }
    c.groups ??= c.tags ? [] : [rootId(rig)];      // none given: the whole rig; [] stays: nothing
    return c;
  });
}
