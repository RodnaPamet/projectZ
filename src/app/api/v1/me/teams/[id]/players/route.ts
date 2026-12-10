import { type NextRequest } from 'next/server';

import { addTeamPlayerBodySchema } from '@/app-layer/schemas/teams';
import { addTeamPlayer } from '@/app-layer/usecases/teams';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/teams/{id}/players — the owner adds somebody from their
 * close circle (`userId`) or a typed name (`name`), on `index` if it is free,
 * else on the bench. Answers the team.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, addTeamPlayerBodySchema, 'player');
  return ok(
    await addTeamPlayer({
      userId: ctx.userId,
      teamId: id,
      playerUserId: body.userId ?? null,
      name: body.name ?? null,
      index: body.index ?? null,
    }),
  );
}

export const POST = defineV1Route(handler);
