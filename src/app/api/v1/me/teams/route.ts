import { type NextRequest } from 'next/server';

import { createTeamBodySchema } from '@/app-layer/schemas/teams';
import { createTeam, myTeams } from '@/app-layer/usecases/teams';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/** GET /api/v1/me/teams — the caller's saved teams, then the ones they play in (#751). */
async function getHandler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok({ items: await myTeams(ctx.userId) });
}

/** POST /api/v1/me/teams — a new team; the caller stands in its first position. */
async function postHandler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, createTeamBodySchema, 'team');
  return ok(await createTeam({ userId: ctx.userId, ...body }), { status: 201 });
}

export const GET = defineV1Route(getHandler);
export const POST = defineV1Route(postHandler);
