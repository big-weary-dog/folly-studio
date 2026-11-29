// The app side of the pattern sandbox (SPEC "Sandbox protocol"). Pattern code never runs on this thread, which a
// `while (true) {}` would freeze: it runs in a module Worker (sandbox-worker.ts) served under a CSP of its own, with
// no network (src/static.ts). The runtime sends it the look, asks for frames (one in flight, at 40, 30 or 20 fps by
// their cost), reads its answers as data (sandbox-messages.ts), and restarts it when the look hangs.
import type { LibraryEntry, Rig } from '../../shared/schemas/rig.ts';
import { compiledReport, frameErrors, frameRgb, isTime, layerTime, text } from './sandbox-messages.ts';
import type {
  Extra, FrameError, FromWorkerRaw, Layer as Sent, LayerReport, ToSandbox,
} from './sandbox-protocol.ts';
import type { Layer } from './ui/studio/model.ts';

const BUSY_MS = 1000;            // owed an answer and the worker silent this long: the look has stopped responding
const INIT_MS = 6000;            // preparing the scene (no pattern code runs)
const TICK_MS = 200;
const FROZEN_GAP_MS = 600;       // a watchdog tick this late: this thread was busy, throttled or frozen
const RESTARTS = 5;              // more restarts than this in RESTART_WINDOW_MS: give up
const RESTART_WINDOW_MS = 20000;
export const RATES = [40, 30, 20];
export const BUDGET = 0.8;       // a frame's budget: this share of its interval (the rest: messages, the draw)
const HEAVY = 0.4;        // a layer over this share of a 40 fps frame's budget is heavy
const budget = (rate: number) => (BUDGET * 1000) / rate;
const SLACK_MS = 4;              // a frame due this soon goes now, on this display frame
const ema = (old: number | undefined, v: number) => (old ? old + (v - old) * 0.15 : v);  // smoothed over ~10 frames
const REPLY: Record<string, string | undefined> = {   // each request's answer
  init: 'ready', look: 'compiled', frame: 'frame' };
const STOPPED = 'This look stopped responding: a frame or its code ran for over 1 s, so the preview stopped. '
  + 'Change the look to try again.';

type Status = 'loading' | 'ready' | 'warning' | 'stopped' | 'dead';
/** A request the worker has not answered: its type, the look version it is for, and a look's layers as sent. */
type Job = { type: ToSandbox['type']; look: number; layers?: Sent[] };

/** A pattern worker: one place for the URL, so the build emits it once (sandbox-worker-<hash>.js). */
const spawnWorker = () => new Worker(new URL('./sandbox-worker.ts', import.meta.url),
  { type: 'module', name: 'folly-patterns' });

export class Runtime {
  rig!: Rig; library: Pick<LibraryEntry, 'name' | 'kind' | 'code'>[] = []; worker: Worker | null = null;
  black = new Float32Array(0);                      // the frame for an rgb that is not the rig's
  playing = false; held = false; stopped = false;   // stopped: the look stopped responding, until it changes
  phase: 'idle' | 'init' | 'ready' | 'dead' = 'idle';
  layers: Layer[] = []; extra: Extra = {}; lookDirty = false; lookVersion = 0; frameLookVersion = -1; lastT = NaN;
  sent: Sent[] = [];                                // the newest look's layers, as given to the worker
  seq = 0; restarts: number[] = [];
  // The one frame in flight, its message and its job: reused, no garbage per frame.
  frameMsg: Extract<ToSandbox, { type: 'frame' }> = { type: 'frame', seq: 0, t: 0 };
  frameJob: Job = { type: 'frame', look: 0 };
  jobs: Job[] = [];                                 // oldest (what the worker is on) first
  heard = 0; overdue = false; timer = 0; lastTick = 0;   // when the worker last spoke or was given work; the watchdog
  rate = RATES[0]; due = 0; rateAt = 0; layerMs = new Map<string, number>(); stats = { fps: 0, ms: 0 };
  fpsCount = 0; fpsSince = performance.now();
  time!: () => number;    // the show time now
  onFrame!: (rgb: Float32Array, t: number) => void; onCompiled!: (layers: LayerReport[]) => void;
  onFrameErrors!: (errors: readonly FrameError[]) => void; onStatus!: (state: Status, detail?: string) => void;

  constructor(o: Pick<Runtime, 'time' | 'onFrame' | 'onCompiled' | 'onFrameErrors' | 'onStatus'>) {
    Object.assign(this, o);
  }

  /** The rig, and every library module, hidden ones too: the code the look's refs name. */
  start(rig: Rig, modules: Pick<LibraryEntry, 'name' | 'kind' | 'code'>[]) {
    const library = modules.map(({ name, kind, code }) => ({ name, kind, code }));
    Object.assign(this, { rig, library, black: new Float32Array(Math.max(0, rig.count | 0) * 3) });
    this._spawn();
  }

  /** layers as saved (+ enabled: false). A look that stopped responding plays again. */
  setLook(layers: Layer[], extra: Extra = {}) {
    this.layers = layers;
    this.extra = extra;
    this.lookDirty = true;
    if (this.stopped) { this.stopped = false; if (this.phase === 'ready') this.onStatus('ready'); }
    for (const id of this.layerMs.keys()) if (!layers.some((l) => l.id === id)) this.layerMs.delete(id);
  }

  get ready() { return this.phase === 'ready'; }
  /** Layers whose time takes over HEAVY of a 40 fps frame's budget: Map id → ms. */
  heavy() {
    return new Map([...this.layerMs].filter(([, ms]) => ms > HEAVY * budget(RATES[0])));
  }

  get frameInFlight() { return this.jobs.includes(this.frameJob); }

  /** Something else has the picture (baked playback): no frames, and a reply on its way is dropped, until a pump. */
  hold() { this.held = true; this.playing = false; }

  /** Per animation frame: a pending look, then frame `t` when due and changed (always while playing). */
  pump(t: number, playing = false) {
    this.held = false;
    this.playing = playing;
    if (this.phase !== 'ready' || this.stopped) return;
    if (this.lookDirty) this._sendLook();
    if (playing || t !== this.lastT || this.frameLookVersion !== this.lookVersion) this._request(t);
  }

  _request(t: number) {
    const now = performance.now(), iv = 1000 / this.rate;
    if (this.frameInFlight || now < this.due - SLACK_MS) return;
    this.due = now - this.due < iv ? this.due + iv : now + iv;       // keep the cadence unless far behind
    this.frameMsg.seq = ++this.seq;
    this.frameMsg.t = t;
    this.frameJob.look = this.lookVersion;
    this._post(this.frameMsg, this.frameJob);   // cloned synchronously, so the message can be reused
  }

  /** Should a paused loop keep ticking for time t? */
  pending(t: number) {
    return this.phase === 'ready' && !this.stopped && (this.lookDirty || this.frameInFlight
      || t !== this.lastT || this.frameLookVersion !== this.lookVersion);
  }

  destroy() {
    this.phase = 'dead';
    this._kill();
  }

  _spawn() {
    let w: Worker;
    try {
      w = spawnWorker();
    } catch (e) {
      return this._die(`The pattern worker could not start: ${(e as Error)?.message || e}`);
    }
    w.onmessage = (e) => { if (this.worker === w) this._message(e.data); };
    w.onerror = (e) => {
      e.preventDefault();       // stray async errors from pattern code
      // Before `ready` its script did not load: a fresh one would not either.
      if (this.worker === w && this.phase === 'init') this._die('The pattern worker could not load. Reload the page.');
    };
    Object.assign(this, { worker: w, phase: 'init' });
    this.onStatus('loading');
    this._post({ type: 'init', rig: this.rig, library: this.library });
  }

  _kill() {
    this.worker?.terminate();
    clearInterval(this.timer);
    Object.assign(this, { worker: null, jobs: [], timer: 0, overdue: false });
  }

  _restart() {
    const now = performance.now();
    this.restarts = [...this.restarts.filter((t) => now - t < RESTART_WINDOW_MS), now];
    this._kill();
    if (this.restarts.length > RESTARTS) return this._die('The pattern engine keeps stopping. Reload the page.');
    this._spawn();
  }

  _die(detail: string) {
    this._kill();
    this.phase = 'dead';
    this.onStatus('dead', detail);
  }

  /** Owed anything: the scene, a frame, a compile? */
  get owed() { return this.jobs.length > 0; }

  _post(msg: ToSandbox, job: Job = { type: msg.type, look: this.lookVersion }) {
    if (!this.worker) return;
    if (!this.owed || !this.timer) this.heard = performance.now();   // the silence that counts starts now
    this.worker.postMessage(msg);
    this.jobs.push(job);
    if (!this.timer) {
      this.lastTick = performance.now();
      this.timer = window.setInterval(() => this._tick(), TICK_MS);
    }
  }

  _sendLook() {
    this.lookDirty = false;
    this.lookVersion++;
    const layers = this.layers;
    this._post({ type: 'look', ...this.extra, layers }, { type: 'look', look: this.lookVersion, layers });
    this.sent = layers;
  }

  /** The frame in flight came back; while playing, one that came late asks for the next at once. */
  _frame(m: FromWorkerRaw) {
    const t = this.frameMsg.t;
    this.lastT = t;
    this.frameLookVersion = this.frameJob.look;
    const now = performance.now(), st = this.stats, sent = this.sent;
    this.fpsCount++;
    if (now - this.fpsSince >= 1000) {
      st.fps = (this.fpsCount * 1000) / (now - this.fpsSince);
      this.fpsCount = 0;
      this.fpsSince = now;
    }
    if (isTime(m.ms)) st.ms = ema(st.ms, m.ms);
    for (let i = 0; i < sent.length; i++) {
      const id = sent[i].id, ms = layerTime(m.layerMs, id);
      if (ms >= 0) this.layerMs.set(id, ema(this.layerMs.get(id), ms));
    }
    // Step down while frames cost over budget; back up once well under the faster rate's, a second apart.
    const i = RATES.indexOf(this.rate);
    const next = st.ms > budget(this.rate) ? RATES[i + 1] : st.ms < 0.7 * budget(RATES[i - 1]) ? RATES[i - 1] : 0;
    if (next && now - this.rateAt > 1000) { this.rate = next; this.rateAt = now; }
    if (!this.held) this.onFrame(frameRgb(m.rgb, this.black.length / 3, this.black), t);
    this.onFrameErrors(frameErrors(m.errors, sent));
    if (this.playing && !this.lookDirty) this._request(this.time());
  }

  _message(m: FromWorkerRaw) {
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
    const head = this.jobs[0];
    // Pattern code can post too, even from a loop that hangs: only the answer to the request at the head ends it.
    if (!head || (head === this.frameJob && m.seq !== this.frameMsg.seq)) return;
    if (!(m.type === 'error' ? m.request === head.type : m.type === REPLY[head.type])) return;
    this.jobs.shift();
    this.heard = performance.now();
    this.overdue = false;
    switch (m.type) {
      case 'ready':
        if (this.phase !== 'init') break;
        this.phase = 'ready';
        this.lookDirty = !this.stopped;
        if (this.stopped) this.onStatus('stopped', STOPPED); else this.onStatus('ready');
        break;
      case 'compiled':
        this.onCompiled(compiledReport(head.layers!, m.layers));
        break;
      case 'frame':
        this._frame(m);
        break;
      case 'error': {
        const error = text(m.error);
        if (m.request === 'init') return this._die(`The pattern engine could not start: ${error}`);
        this.onStatus('warning', error);
        break;
      }
      default:
    }
  }

  _tick() {
    const now = performance.now(), gap = now - this.lastTick;
    this.lastTick = now;
    // Replies may be queued behind a late tick: no blame, the clock starts again.
    if (gap > FROZEN_GAP_MS) { this.heard += gap; this.overdue = false; return; }
    if (!this.owed) { clearInterval(this.timer); this.timer = 0; return; }
    if (now - this.heard <= (this.phase === 'init' ? INIT_MS : BUSY_MS)) return;
    if (!this.overdue) { this.overdue = true; return; }   // overdue on two ticks in a row: a queued reply had its turn
    // The look the worker was on stops, unless a newer one is sent or waiting: that one gets its turn.
    if (this.phase === 'ready' && !this.lookDirty && this.jobs[0].look === this.lookVersion) this.stopped = true;
    this._restart();
  }
}
