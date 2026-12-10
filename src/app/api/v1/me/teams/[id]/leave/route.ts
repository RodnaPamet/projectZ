import { type NextRequest } from 'next/server';

import { leaveTeam } from '@/app-layer/usecases/teams';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { noContent } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/** POST /api/v1/me/teams/{id}/leave — a player leaves a team they are in, and its chat. */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  await leaveTeam({ userId: ctx.userId, teamId: id });
  return noContent();
}

export const POST = defineV1Route(handler);
