// Compiling pattern and module source: the stdlib as locals, browser globals shadowed, readable errors.
import { type Clocks, newClocks } from './clocks.ts';
import type { G, Values } from './globals.ts';
import { HISTORY_MAX, type History, newHistory } from './history.ts';
import type { ModuleKind } from './kinds.ts';
import { isNum } from './maths.ts';
import { normalizeParams, type ParamSchema, withSourceParams } from './params.ts';
import { newPicks, type Picks } from './picks.ts';
import type { Pixel } from './pixel.ts';
import { STAGES } from './slots.ts';
import { STDLIB, STDLIB_NAMES } from './stdlib.ts';

type RGBA = number[];
/** What each kind defines (SPEC "Modules"); a module compiled: its function, `frame`, params, colours (picks), and
 * for a spatial filter its op (SPEC "Spatial modules"); for one that keeps the frames above it, their buffer. */
export type Compiled = { kind: ModuleKind, params: ParamSchema, frame?: (t: number, P: Values, G: G) => void,
  spatial?: (typeof SPATIAL_OPS)[number], history?: History,
  pixel?: (p: Pixel, t: number, P: Values, G: G) => unknown, warp?: (q: Pixel, t: number, P: Values, G: G) => void,
  filter?: (c: RGBA, q: Pixel, t: number, P: Values, G: G, x?: RGBA) => unknown, picks: Picks, clocks: Clocks,
  bright?: boolean, upgrade?: (saved: Record<string, unknown>) => unknown };
// Browser globals hidden from pattern code as undefined locals: defence in depth (the sandbox is the boundary).
const SHADOWED = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'self', 'window',
  'globalThis', 'document', 'parent', 'top', 'opener', 'frames', 'postMessage', 'location',
  'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'Worker', 'SharedWorker',
  'BroadcastChannel', 'history', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'queueMicrotask',
];
// Each instance's scope: the stdlib, pal() and swatch() bound to its own colours (picks.ts), clock() to its
// own speeds (clocks.ts) and past() to its own frames (history.ts).
const scopeOf = (picks: Picks, clocks: Clocks, frames: History) => Object.freeze({ ...STDLIB, pal: picks.pal,
  swatch: picks.swatch, clock: clocks.clock, past: frames.past });
const SCOPE = scopeOf(newPicks(), newClocks(), newHistory());
// What `const spatial = …` may name (SPEC "Spatial modules")
const SPATIAL_OPS = Object.freeze(['blur', 'sort'] as const);
const PRELUDE =
  '"use strict";\n' +
  `const { ${[...STDLIB_NAMES, 'swatch', 'clock', 'past'].join(', ')} } = __stdlib;\n` +
  `const ${SHADOWED.map((n) => `${n} = undefined`).join(', ')};\n` +
  'return (function () {\n';
const EPILOGUE =
  '\n;return { pixel: typeof pixel === "function" ? pixel : undefined,' +
  ' warp: typeof warp === "function" ? warp : undefined, filter: typeof filter === "function" ? filter : undefined,' +
  ' frame: typeof frame === "function" ? frame : undefined,' +
  ' upgrade: typeof upgrade === "function" ? upgrade : undefined,' +
  ' spatial: typeof spatial === "string" ? spatial : undefined, stage: typeof stage === "string" ? stage : undefined,' +
  ' history: typeof history === "undefined" ? undefined : history,' +
  ' params: typeof params === "undefined" ? undefined : params };\n})();';

// Where pattern line 1 lands in the generated function, probed once, so errors say "line N" in every engine.
let lineOffset: number | null | undefined;
const STACK_LINE = /(?:<anonymous>|> (?:Function|eval)):(\d+):\d+/;
function patternLine(err: unknown) {
  if (lineOffset === undefined) {
    lineOffset = null;
    try {
      new Function('__stdlib', PRELUDE + 'throw new Error("probe");' + EPILOGUE)(SCOPE);
    } catch (e) {
      const m = STACK_LINE.exec(String((e as Error)?.stack));
      if (m) lineOffset = +m[1]! - 1;
    }
  }
  const m = lineOffset === null ? null : STACK_LINE.exec(String((err as Error)?.stack));
  const line = m ? +m[1]! - lineOffset! : 0;
  return line > 0 ? line : 0;
}

/** A pattern error as one line: "TypeError: … (line 12)". */
export function describeError(err: unknown) {
  if (err === undefined || err === null) return 'Error';
  if (typeof err !== 'object') return String(err);
  const { name = 'Error', message } = err as Partial<Error>;
  const msg = message ? `${name || 'Error'}: ${message}` : name || 'Error';
  const line = patternLine(err);
  return line ? `${msg} (line ${line})` : msg;
}

const syntax = (...args: string[]) => {
  try {
    return new Function(...args);
  } catch (e) {
    throw new Error(`Syntax error: ${(e as Error)?.message || e}`, { cause: e });
  }
};

// The function each kind defines, as its error messages name it.
const KINDS: Record<string, [keyof Compiled, string]> = { source: ['pixel', 'pixel(p, t, P)'],
  warp: ['warp', 'warp(q, t, P, G)'], filter: ['filter', 'filter(c, q, t, P, G, x)'] };
const FACTORIES = new Map<string, Function>(); // source → its compiled wrapper; each call makes a fresh instance

/** A module's source → a fresh instance (own top-level state) of its kind's function; throws a readable Error. */
export function compileModule(code: string | undefined, kind: string = 'source'): Compiled {
  const k = KINDS[kind];
  if (!k) throw new Error(`unknown module kind "${kind}" (source, warp or filter)`);
  const what = kind === 'source' ? 'pattern' : kind;
  if (typeof code !== 'string' || !code.trim()) throw new Error(`${what} is empty: define function ${k[1]}`);
  // Patterns are plain scripts, but forgive `export function pixel` and the like (same lines).
  code = code.replace(/^([ \t]*)export[ \t]+(?=(?:async[ \t]+)?function\b|const\b|let\b|var\b|class\b)/gm, '$1');
  let factory = FACTORIES.get(code);
  if (!factory) {
    // Parse the code on its own first: clean syntax messages, and the code cannot close our wrapper.
    syntax('"use strict";\n' + code);
    factory = syntax('__stdlib', PRELUDE + code + EPILOGUE);
    if (FACTORIES.size >= 64) FACTORIES.delete(FACTORIES.keys().next().value!);
    FACTORIES.set(code, factory);
  }
  let made: Record<string, unknown>;
  const picks = newPicks(), clocks = newClocks(), frames = newHistory();
  try {
    made = factory(scopeOf(picks, clocks, frames));
  } catch (e) {
    throw new Error(`Error while loading the ${what}: ${describeError(e)}`, { cause: e });
  }
  if (!made || typeof made[k[0]] !== 'function') throw new Error(`${what} defines no function ${k[1]}`);
  const spatial = kind === 'filter' ? made.spatial : undefined;
  if (spatial !== undefined && !SPATIAL_OPS.includes(spatial as never)) {
    throw new Error(`spatial must be ${SPATIAL_OPS.map((o) => `'${o}'`).join(' or ')}`);
  }
  const stage = kind === 'filter' ? made.stage : undefined;      // isStageEnd reads it from the code
  if (stage !== undefined && (!STAGES.includes(stage as never) || (stage === 'spatial') !== !!spatial)) {
    throw new Error("stage must be 'history', or 'spatial' beside a spatial op (const spatial = 'blur')");
  }
  const history = kind === 'filter' ? made.history : undefined;
  if (history !== undefined) {
    if (!isNum(history) || !(history > 0 && history <= HISTORY_MAX) || stage !== 'history') {
      throw new Error(`history must be seconds, above 0 and at most ${HISTORY_MAX}, in a stage 'history' filter`);
    }
    frames.keep(history);
  }
  const own = normalizeParams(made.params), bright = kind === 'source' && !('brightness' in own);
  const params = kind === 'source' ? withSourceParams(own) : own;
  picks.bind(params, null, {});
  return { kind, [k[0]]: made[k[0]], frame: made.frame, params, picks, clocks, ...(spatial ? { spatial } : {}),
    ...(history !== undefined ? { history: frames } : {}), ...(bright ? { bright } : {}),
    ...(made.upgrade ? { upgrade: made.upgrade } : {}) } as Compiled;
}

