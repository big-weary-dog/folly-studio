// The HTTP API under /api (SPEC "HTTP API"): the library here, signing in in api-session.ts, looks in api-looks.ts,
// baked frames in frames-http.ts, plumbing in http.ts. Each mutation passes the CSRF check first; then every route but
// the public ones needs a session.
import type { FastifyInstance } from 'fastify';

import type { FlashSettings } from '../shared/schemas/api.ts';
import { accountRoutes } from './api-account.ts';
import { peopleRoutes } from './api-people.ts';
import { lightRoutes } from './api-light.ts';
import { bakingRoutes } from './baking.ts';
import { reportRoutes } from './api-reports.ts';
import { lookRoutes } from './api-looks.ts';
import { sessionHook, sessionRoutes } from './api-session.ts';
import type { Auth } from './auth.ts';
import type { createBakeQueue } from './bake.ts';
import { removeFrames } from './frame-files.ts';
import type { createFramesCache } from './frames-cache.ts';
import { framesRoutes } from './frames-http.ts';
import type { LightStore } from './light.ts';
import type { Reports } from './reports/store.ts';
import type { createPreviews } from './previews/index.ts';
import { adminsDeclared, checkMutation, forAnyone, routes } from './http.ts';
import { sendJson } from './json-send.ts';
import type { createLoaders } from './library-loaders.ts';
import type { Log } from './log.ts';
import { perAccount, type RateLimits } from './rate-limit.ts';
import type { RigName } from '../shared/schemas/rig.ts';
import type { Store } from './store.ts';

/** The /api plugin. */
export function apiRoutes(o: { store: Store, auth: Auth, log: Log,
  loaders: ReturnType<typeof createLoaders>, framesDir: string,
  bakes: ReturnType<typeof createBakeQueue>, frames: ReturnType<typeof createFramesCache>, secureCookies?: boolean,
  rateLimit?: RateLimits,
  flash: FlashSettings, previews?: ReturnType<typeof createPreviews>, reports: Reports,
  build: string, tail: () => unknown[], light: LightStore, rig?: RigName,
  baking?: Parameters<typeof bakingRoutes>[0], stats?: Parameters<typeof routes>[1],
  codeGate?: Parameters<typeof lookRoutes>[0]['codeGate'] }) {
  const { store, auth, loaders, log } = o;
  const { bakes, framesDir, frames, secureCookies = false, flash } = o;
  const limits = { max: 10, ipMax: 100, windowMs: 60_000, writeMax: 120, ...o.rateLimit };
  const rig = o.rig ?? 'folly';
  return async (api: FastifyInstance) => {
    api.addHook('onRequest', checkMutation);
    api.addHook('onRoute', adminsDeclared);
    api.addHook('onRequest', sessionHook(auth));
    api.addHook('onSend', sendJson);

    const session = sessionRoutes(api, { auth, limits, secureCookies, flash, rig });
    const dropFrames = (id: string) => removeFrames(framesDir, id).then(() => frames.prune());
    const removal = { store, auth, dropFrames, previews: o.previews, log };
    const limitWrites = perAccount(api, { name: 'look', windowMs: limits.windowMs, max: limits.writeMax,
      why: 'Too many saves for now. Try again in a minute.' });
    const looks = lookRoutes({ store, auth, bakes, dropFrames, previews: o.previews, loadLibrary: loaders.loadLibrary,
      codeGate: o.codeGate, limitWrites, log });
    const reports = reportRoutes(api, { reports: o.reports, build: o.build, tail: o.tail });
    routes(api, {
      ...session.routes,
      ...accountRoutes(api, { ...removal, limit: { max: limits.max, windowMs: limits.windowMs },
        clearCookie: session.clearCookie }),
      ...peopleRoutes(removal),
      // Who is signed in, if anyone, and what the app needs either way (spec/http "Visitors").
      'GET /me': forAnyone(async (req) => ({ user: req.user && auth.publicUser(req.user), flash, rig })),
      ...lightRoutes({ light: o.light }),
      ...(o.baking ? bakingRoutes(o.baking) : {}),
      ...o.stats,
      ...reports,
      ...looks.routes,
      ...framesRoutes({ framesDir, cache: frames, visibleLook: looks.visibleLook, loadRig: loaders.loadRig,
        loadLight: o.light.current }),
      // How long bug reports stay, for the privacy page (spec/http "Privacy"), signed in or not.
      'GET /privacy': [async () => ({ reportDays: o.reports.days }), { public: true }],
      'GET /library': [async () => ({ patterns: loaders.loadLibrary()
        .map(({ name, title, summary, tags, kind, category, code, ...rest }) => ({ name, title, summary, tags, kind,
          category, code, ...('hidden' in rest && rest.hidden ? { hidden: true } : {}),
          ...(kind === 'preset' ? { layers: rest.layers, globals: rest.globals } : {}) })) }),
      { public: true }],
    });
  };
}
