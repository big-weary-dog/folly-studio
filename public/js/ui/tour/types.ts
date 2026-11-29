// What a tutorial path is (spec/studio "Tutorial"): plain data, steps that wait on what the Studio shows.
import { tourName, type TourView } from './view.ts';

/** What a step reads: the Studio (null on other pages). */
export type Ctx = { v: TourView | null };

export type Step = {
  id: string;
  title: string;
  /** One instruction. `{param:x.key}` is the library's label for param `key` of its entry `x`, so a rename in the
   * library changes the text. */
  text: string;
  /** Where to point, by `data-tour` name, outermost first: the ring goes to the last one on screen. */
  anchor: string[] | ((c: Ctx) => string[]);
  /** Whether the Studio shows the step's goal; `memo` is the step's own, fresh each time it opens. */
  done: (c: Ctx, memo: Record<string, unknown>) => boolean;
  /** Wait for Next even once done (a step to read, the last one). */
  next?: boolean;
};

export type Path = {
  id: string; title: string;
  /** Where it starts: its practice look (`/studio?tour=<id>`). */
  start: string; steps: Step[];
};

/** The look's layer whose `data-tour` name is `slug` (its title, tourName'd). */
export const layerBy = ({ v }: Ctx, slug: string) => v?.layers.value.find((l) => tourName(l.title) === slug) ?? null;
/** The selected layer is `slug` and its open module is library `ref`. */
export const at = (c: Ctx, slug: string, ref: string) => !!c.v && c.v.selected.value?.id === layerBy(c, slug)?.id
  && c.v.module.value?.ref === ref;
/** The open module's param `key`, when that module is `ref` on layer `slug`. */
export const param = (c: Ctx, slug: string, ref: string, key: string) => (at(c, slug, ref)
  ? c.v!.params.value[key] : undefined);
/** An anchor on layer `slug`'s settings (in its module `ref`, when given): that layer first, then that module, then
 * `names`. With no Studio, all of them. */
export const on = (slug: string, ref: string | null, ...names: string[]) => (c: Ctx) => {
  const layer = [`layer:${slug}`], mod = ref ? [`module:${ref}`] : [];
  if (!c.v) return [...layer, ...mod, ...names];
  if (c.v.selected.value?.id !== layerBy(c, slug)?.id) return layer;
  return ref && c.v.module.value?.ref !== ref ? mod : names;
};
/** A pick's tokens (a colour param's value). */
export const tokens = (x: unknown) => (typeof x === 'string' ? x.split(/\s+/) : []);
/** A step done once `first` has held and then `then` holds: a switch off and on again, pause then play. */
export const twice = (first: (c: Ctx) => boolean, then: (c: Ctx) => boolean): Pick<Step, 'done'> => ({
  done: (c, memo) => {
    if (first(c)) memo.seen = true;
    return !!memo.seen && then(c);
  },
});
