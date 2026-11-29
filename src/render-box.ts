// The render box: render-box/render.ts as its own process under limits (SPEC "Baked frames"), off the server's event
// loop. It bakes stored looks, whose code is always the library's (src/library-refs.ts).

import { spawn } from 'node:child_process';
import { constants as FS, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_BAKE_SECONDS, framesBytesFor } from './bake.ts';
import { busEnv, scopeLimits } from './box-limits.ts';
import { BakeError, cleanBoxStats, readUntrusted } from './box-output.ts';
import { CONTROL } from './frames.ts';
import type { LayerInput } from '../core/pattern-core.ts';
import { type Config, configOf } from './config.ts';
import { rigFileOf, rigOf } from './rig-choice.ts';
import { bundle } from './core-script.ts';
import { FPS } from '../render-box/renderer.ts';
import type { Logger } from './http.ts';

const STUDIO = fileURLToPath(new URL('../', import.meta.url));
const SECOND = 1000;

async function which(cmd: string, PATH: string | undefined) {
  if (cmd.includes('/')) return cmd;
  for (const dir of String(PATH || '/usr/bin:/bin').split(':')) {
    const p = path.join(dir || '.', cmd);
    if (await fs.access(p, FS.X_OK).then(() => true, () => false)) return p;
  }
  return null;
}

/**
 * The box: probe(), render(job) → { bytes, boxStats, ms, seconds }. Each render gets a fresh folder with the core as
 * one script (src/core-script.ts, from its source), the box's files copied beside it, and an empty out/, in its own
 * systemd user scope (tasks, memory; src/box-limits.ts has the fallback), under prlimit (CPU, file size), a wall
 * clock and `env -i`. No RLIMIT_AS: V8 reserves large
 * ranges up front and it crashes; RLIMIT_DATA caps writable maps. Options (environment): seconds
 * (STUDIO_BAKE_SECONDS, 120, ≤ 600), timeoutMs (STUDIO_BAKE_TIMEOUT; 30 s + 1.5 s per second baked, ≥ 90 s),
 * cpuSeconds (STUDIO_BAKE_CPU; likewise, ≥ 120), tasks (STUDIO_BAKE_TASKS, 256), memoryBytes (STUDIO_BAKE_MEMORY,
 * 1 GB; 0 = none), maxFramesBytes (STUDIO_BAKE_MAX_FRAMES; 64 MB or what `seconds` needs), nice (STUDIO_BAKE_NICE, 10:
 * the box runs at low priority), frameTimeoutMs (2 CPU s; VM wall time and loading get ten times it),
 * publicDir, script, node, prlimit, systemdRun ('' = no scope), tmpRoot.
 */
type Options = Partial<Record<'publicDir' | 'script' | 'fseqFile' | 'rigFile' | 'coreFile' | 'patternsDir' | 'node'
  | 'prlimit' | 'systemdRun' | 'tmpRoot', string> & Record<'seconds' | 'timeoutMs' | 'cpuSeconds' | 'tasks'
  | 'nice' | 'memoryBytes' | 'maxFramesBytes' | 'frameTimeoutMs', number> & { env: NodeJS.ProcessEnv, config: Config,
  log: Logger }>;
export type RenderBox = ReturnType<typeof createRenderBox>;
/** What a bake renders: the look on the box's stdin; `nice` above the box's own runs it lower still. */
type Job = { layers: readonly LayerInput[], seconds?: number, globals?: unknown, automation?: unknown, bpm?: unknown,
  nice?: number };
type Probe = { ok: true } | { ok: false, reason: string };

export function createRenderBox(o: Options = {}) {
  const env = o.env || process.env, c = o.config ?? configOf(env);
  const publicDir = path.resolve(o.publicDir || path.join(STUDIO, 'public'));
  const asked = o.seconds ?? (c.STUDIO_BAKE_SECONDS || DEFAULT_BAKE_SECONDS);
  const seconds = Math.min(600, Math.max(1, Math.round(asked)));
  const cfg = {
    seconds,
    timeoutMs: o.timeoutMs ?? c.STUDIO_BAKE_TIMEOUT ?? null, // null: scaled per bake
    cpuSeconds: o.cpuSeconds ?? (c.STUDIO_BAKE_CPU || null),
    tasks: o.tasks ?? (c.STUDIO_BAKE_TASKS || 256),
    nice: Math.min(19, Math.max(0, Math.round(o.nice ?? c.STUDIO_BAKE_NICE ?? 10))),
    memoryBytes: o.memoryBytes ?? c.STUDIO_BAKE_MEMORY ?? 1024 ** 3,
    maxFramesBytes: o.maxFramesBytes ?? c.STUDIO_BAKE_MAX_FRAMES ?? framesBytesFor(seconds),
    frameTimeoutMs: o.frameTimeoutMs ?? 2 * SECOND,
    script: o.script || path.join(STUDIO, 'render-box/render.ts'),
    files: {   // what the box sees beside render.ts, and where it comes from
      'package.json': path.join(STUDIO, 'render-box/package.json'),
      'renderer.ts': path.join(STUDIO, 'render-box/renderer.ts'),
      'fseq.ts': o.fseqFile || path.join(STUDIO, 'core/fseq.ts'),
      'rig.json': o.rigFile || rigFileOf(publicDir, rigOf(c)),
    },
    coreFile: o.coreFile || path.join(STUDIO, 'core/pattern-core.ts'),
    patternsDir: o.patternsDir || path.join(publicDir, 'patterns'),    // the library, for use()
    node: o.node || process.execPath, prlimit: o.prlimit || 'prlimit',
    systemdRun: o.systemdRun ?? 'systemd-run',
    tmpRoot: o.tmpRoot || tmpdir(), log: o.log || console,
  };
  const children = new Set<ReturnType<typeof spawn>>();
  let probed: Promise<Probe> | undefined;
  let found: ReturnType<typeof findTools> | null = null;
  const tools = () => (found ||= findTools().catch((err) => { found = null; throw err; }));

  async function findTools() {
    const missing = (what: string) => new BakeError(`The render box is not available: ${what} is not installed on this `
      + 'server.');
    const prlimit = await which(cfg.prlimit, env.PATH);
    if (!prlimit) throw missing('prlimit (util-linux)');
    for (const f of [cfg.script, cfg.coreFile, ...Object.values(cfg.files)]) {
      if (!(await fs.stat(f).catch(() => null))?.isFile()) {
        throw new BakeError('The render box is not set up on this server.', { detail: `missing ${f}` });
      }
    }
    if (!(await fs.stat(cfg.patternsDir).catch(() => null))?.isDirectory()) {
      throw new BakeError('The render box is not set up on this server.', { detail: `missing ${cfg.patternsDir}` });
    }
    const nice = await which('nice', env.PATH), envBin = await which('env', env.PATH);
    if (!envBin) throw missing('env (coreutils)');
    const systemdRun = cfg.systemdRun ? await which(cfg.systemdRun, env.PATH) : null;
    const scope = await scopeLimits(systemdRun, cfg.node, env);
    const memory = cfg.memoryBytes > 0 ? (scope.pids && scope.memory ? 'MemoryMax' : 'RLIMIT_DATA') : 'no memory cap';
    if (scope.pids) cfg.log.info?.(`[bake] render box: a systemd user scope per bake (TasksMax, ${memory})`);
    else cfg.log.warn?.(`[bake] render box: no systemd user scope, so no task cap but the account's; ${memory}`);
    return { prlimit, nice, envBin, systemdRun: scope.pids ? systemdRun : null, scope,
      node: await fs.realpath(cfg.node) };
  }

  // Time budgets grow with the bake: 30 s plus 1.5 s per second of frames (a 25 ms frame is real time).
  const budget = (secs: number) => ({
    timeoutMs: cfg.timeoutMs ?? Math.max(90, 30 + 1.5 * secs) * SECOND,
    cpuSeconds: cfg.cpuSeconds ?? Math.ceil(Math.max(120, 30 + 1.5 * secs)),
  });

  type Ran = { code: number | null, signal: string | null, timedOut: boolean, stderr: string, error?: Error };
  type Run = { timeoutMs: number, cpuSeconds?: number, nice?: number };
  function run(t: Awaited<ReturnType<typeof findTools>>, work: string, command: string[], input: string,
    { timeoutMs, cpuSeconds = budget(cfg.seconds).cpuSeconds, nice = cfg.nice }: Run): Promise<Ran> {
    // The bake's own cgroup counts its tasks and memory alone (src/box-limits.ts).
    const scope = t.systemdRun ? [t.systemdRun, '--user', '--scope', '--quiet', '--collect', '-p',
      `TasksMax=${cfg.tasks}`] : [];
    const limits = [`--cpu=${cpuSeconds}`, `--fsize=${cfg.maxFramesBytes + 1024 * 1024}`, '--core=0'];
    if (cfg.memoryBytes > 0 && t.systemdRun && t.scope.memory) {
      scope.push('-p', `MemoryMax=${cfg.memoryBytes}`, '-p', 'MemorySwapMax=0');
    } else if (cfg.memoryBytes > 0) limits.push(`--data=${cfg.memoryBytes}`);
    const node = ['--max-old-space-size=512', '--disallow-code-generation-from-strings', ...command];
    const box = [t.envBin!, '-i', t.node, ...node];
    const argv = [...scope, ...(scope.length ? ['--'] : []), t.prlimit, ...limits, '--', ...box];
    return new Promise((resolve) => {
      // Under nice, so a bake never starves the server or the machine it shares.
      const [cmd, ...args] = t.nice && nice > 0 ? [t.nice, '-n', String(Math.min(19, nice)), ...argv] : argv;
      const child = spawn(cmd!, args, { stdio: ['pipe', 'ignore', 'pipe'], env: t.systemdRun ? busEnv(env) : {},
        cwd: path.join(work, 'box') });
      children.add(child);
      let stderr = '', timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
      child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4096)));
      child.stdin.on('error', () => {});
      child.stdin.end(input);
      const done = (code: number | null, signal: string | null, error?: Error) => {
        clearTimeout(timer);
        children.delete(child);
        resolve({ code, signal, timedOut, stderr: stderr.trim(), error });
      };
      child.on('error', (err) => done(null, null, err));
      child.on('close', (code, signal) => done(code, signal));
    });
  }

  /** Can this server run the box? Checked once, then remembered. */
  function probe() {
    probed ||= tools().then((): Probe => ({ ok: true }),
      (err) => ({ ok: false, reason: (err as BakeError).reason || String((err as Error).message) }));
    return probed;
  }

  /**
   * Bake layers (with their clips), globals and automation to FSEQ bytes, `seconds` long (at most the box's).
   * Throws BakeError.
   */
  async function render({ layers, seconds: want, globals, automation, bpm, nice }: Job) {
    const p = await probe();
    if (!p.ok) throw new BakeError(p.reason);
    const t = await tools();
    const secs = Math.round(Math.min(cfg.seconds, want! > 0 ? want! : cfg.seconds) * FPS) / FPS || 1 / FPS;
    const { timeoutMs, cpuSeconds } = budget(secs);
    const work = await fs.mkdtemp(path.join(cfg.tmpRoot, 'folly-bake-'));
    const out = path.join(work, 'out'), here = path.join(work, 'box');
    try {
      await fs.mkdir(out);
      await fs.mkdir(here);
      await fs.writeFile(path.join(here, 'pattern-core.js'), bundle(cfg.coreFile).text);
      const files = { [path.basename(cfg.script)]: cfg.script, ...cfg.files };
      for (const [name, from] of Object.entries(files)) await fs.copyFile(from, path.join(here, name));
      await fs.symlink(path.resolve(cfg.patternsDir), path.join(here, 'patterns'));
      const command = [path.join(here, path.basename(cfg.script)), '--out', out, '--seconds', String(secs),
        '--frame-ms', String(cfg.frameTimeoutMs), '--parent-pid', String(process.pid)];
      const started = Date.now();
      const look = { layers, ...(globals ? { globals } : {}), ...(automation ? { automation } : {}),
        ...(bpm ? { bpm } : {}) };
      const r = await run(t, work, command, JSON.stringify(look), { timeoutMs, cpuSeconds,
        nice: Math.max(cfg.nice, nice ?? 0) });
      const took = `The bake took longer than ${Math.round(timeoutMs / SECOND)} s and was stopped.`;
      if (r.timedOut) throw new BakeError(took);
      const result = await readUntrusted(path.join(out, 'result.json'), { maxBytes: 64 * 1024, within: out })
        .then((b) => JSON.parse(b.toString('utf8')), () => null);
      const boxStats = result && typeof result === 'object' ? cleanBoxStats(result) : undefined;
      if (r.code !== 0) {
        const said = typeof result?.error === 'string' ? result.error.replace(CONTROL, ' ').slice(0, 300) : '';
        const reason =
          r.code === 128 + 24 ? `The bake used more than ${cpuSeconds} CPU seconds and was stopped.`
          : r.code === 128 + 25 ? 'The bake wrote more than its file-size limit and was stopped.'
          : said ? `The look could not be baked: ${said}`
          : 'The render box stopped without baking the look.';
        if (!said) {
          const why = r.error?.message || r.stderr.split('\n').slice(-3).join(' | ');
          cfg.log.warn?.(`[bake] render box exit ${r.code}${r.signal ? ` (${r.signal})` : ''}: ${why}`);
        }
        throw new BakeError(reason, { boxStats });
      }
      const bytes = await readUntrusted(path.join(out, 'frames.fseq'), { maxBytes: cfg.maxFramesBytes, within: out })
        .catch((err: BakeError) => {
          const why = `The render box left no usable frames: ${err.reason || 'unreadable'}.`;
          throw new BakeError(why, { boxStats });
        });
      return { bytes, boxStats, ms: Date.now() - started, seconds: secs };
    } finally {
      await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }

  return { probe, render, stop: () => children.forEach((c) => c.kill('SIGKILL')), config: cfg };
}
