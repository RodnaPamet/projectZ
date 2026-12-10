import { type NextRequest } from 'next/server';

import { updateTeamPlayerBodySchema } from '@/app-layer/schemas/teams';
import { removeTeamPlayer, updateTeamPlayer } from '@/app-layer/usecases/teams';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

type Params = { params: Promise<{ id: string; memberId: string }> };

/**
 * PATCH /api/v1/me/teams/{id}/players/{memberId} — the owner moves a player
 * (`index`; whoever stood there swaps), benches them, sets the number (`0`
 * takes it off) or the captain. Answers the team.
 */
async function patchHandler(req: NextRequest, { params }: Params) {
  const { id, memberId } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, updateTeamPlayerBodySchema, 'player');
  return ok(await updateTeamPlayer({ userId: ctx.userId, teamId: id, memberId, ...body }));
}

/** DELETE /api/v1/me/teams/{id}/players/{memberId} — off the team, and out of its chat. */
async function deleteHandler(req: NextRequest, { params }: Params) {
  const { id, memberId } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok(await removeTeamPlayer({ userId: ctx.userId, teamId: id, memberId }));
}

export const PATCH = defineV1Route(patchHandler);
export const DELETE = defineV1Route(deleteHandler);
