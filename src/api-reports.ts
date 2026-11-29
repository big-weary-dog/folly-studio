// The bug report routes (SPEC "Bug reports"): anyone signed in files one, with its own body limit (a screenshot) and
// a limit per user; admins list and read them, and a report's screenshot.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { ReportBody } from '../shared/schemas/report.ts';
import { forAdmins, HttpError, parse } from './http.ts';
import { perAccount } from './rate-limit.ts';
import type { Reports } from './reports/store.ts';
import { CACHE_PRIVATE_NONE } from './static.ts';

const REPORT_BODY = 3 * 2 ** 20;
const PER_HOUR = 10;

export function reportRoutes(api: FastifyInstance, { reports, build, tail }: { reports: Reports, build: string,
  tail: () => unknown[] }) {
  const perUser = perAccount(api, { name: 'report', windowMs: 3_600_000, max: PER_HOUR,
    why: 'Too many reports for now. Try again later.' });
  const idOf = (req: FastifyRequest) => (req.params as { id: string }).id;
  return {
    'POST /reports': [async (req: FastifyRequest, reply: FastifyReply) => {
      await perUser(req);
      const user = req.user!;
      const id = await reports.save(parse(ReportBody, req.body), { user: { id: user.id, username: user.username },
        build, at: new Date().toISOString(), logs: tail() });
      reply.code(201);
      return { id };
    }, { bodyLimit: REPORT_BODY }] as const,
    'GET /admin/reports': forAdmins(async () => ({ reports: await reports.list() })),
    'GET /admin/reports/:id': forAdmins(async (req: FastifyRequest) => {
      const report = await reports.get(idOf(req));
      if (!report) throw new HttpError(404, 'No such report.');
      return { report };
    }),
    'GET /admin/reports/:id/shot': forAdmins(async (req: FastifyRequest, reply: FastifyReply) => {
      const jpeg = await reports.shot(idOf(req));
      if (!jpeg) throw new HttpError(404, 'That report has no screenshot.');
      return reply.type('image/jpeg').header('cache-control', CACHE_PRIVATE_NONE).send(jpeg);
    }),
  };
}
