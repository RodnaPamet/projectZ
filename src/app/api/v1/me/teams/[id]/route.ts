import { type NextRequest } from 'next/server';

import { updateTeamBodySchema } from '@/app-layer/schemas/teams';
import { TeamNotFoundError, deleteTeam, getTeam, updateTeam } from '@/app-layer/usecases/teams';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { noContent, ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

type Params = { params: Promise<{ id: string }> };

/** GET /api/v1/me/teams/{id} — one team, for its owner or a player in it; 404 otherwise. */
async function getHandler(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const team = await getTeam(ctx.userId, id);
  if (!team) throw new TeamNotFoundError();
  return ok(team);
}

/** PATCH /api/v1/me/teams/{id} — the owner renames, resizes, reshapes or recolours it. */
async function patchHandler(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, updateTeamBodySchema, 'team');
  return ok(await updateTeam({ userId: ctx.userId, teamId: id, ...body }));
}

/** DELETE /api/v1/me/teams/{id} — the owner deletes it; its chat stays for the people in it. */
async function deleteHandler(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  await deleteTeam({ userId: ctx.userId, teamId: id });
  return noContent();
}

export const GET = defineV1Route(getHandler);
export const PATCH = defineV1Route(patchHandler);
export const DELETE = defineV1Route(deleteHandler);
