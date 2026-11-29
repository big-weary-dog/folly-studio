// The server's logger, and the tail of its warnings and errors that bug reports carry.
import { scrubText } from '../shared/scrub.ts';

type Say = (...a: unknown[]) => void;
export type Log = Say & { info: Say, debug: Say, warn: Say, error: Say };
/** What the queues and caches log through: any of Log's levels (console will do). */
export type Logger = Partial<Record<'info' | 'warn' | 'error', Say>>;

/** A logger usable both as log(...) and log.info/warn/error(...). */
export function createLog(prefix = '[studio]'): Log {
  // oxlint-disable-next-line no-console -- the logger: the one place server output is written
  const log = (...a: unknown[]) => console.info(prefix, ...a);
  return Object.assign(log, { info: log, debug: () => {}, warn: (...a: unknown[]) => console.warn(prefix, ...a),
    error: (...a: unknown[]) => console.error(prefix, ...a) });
}

type LogLine = { at: string, level: 'warn' | 'error', text: string };
const lineOf = (a: unknown) => {
  if (a instanceof Error) return a.stack ?? a.message;
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a); } catch { return String(a); }
};
/** `log`, keeping its last `size` warn and error lines (scrubbed) for bug reports (SPEC "Bug reports"). */
export function keepTail(log: Log, size = 100): Log & { tail(): LogLine[] } {
  const lines: LogLine[] = [];
  const keep = (level: LogLine['level'], say: Say) => (...a: unknown[]) => {
    lines.push({ at: new Date().toISOString(), level, text: scrubText(a.map(lineOf).join(' ')) });
    if (lines.length > size) lines.shift();
    say?.(...a);
  };
  return Object.assign((...a: unknown[]) => log(...a), log, { warn: keep('warn', log.warn),
    error: keep('error', log.error), tail: () => [...lines] });
}
