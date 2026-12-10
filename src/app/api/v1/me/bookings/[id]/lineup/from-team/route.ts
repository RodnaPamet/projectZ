import { type NextRequest } from 'next/server';

import { lineupFromTeamBodySchema } from '@/app-layer/schemas/open-play';
import { lineupFromTeam } from '@/app-layer/usecases/lineup';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/bookings/{id}/lineup/from-team — the booker starts side A
 * from a saved team (#757): its size, formation and kit, and its players who
 * are on the booking on their positions. Answers the lineup, and the team's
 * people who are not on the booking, to invite.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, lineupFromTeamBodySchema, 'team');
  return ok(await lineupFromTeam({ userId: ctx.userId, bookingId: id, teamId: body.teamId }));
}

export const POST = defineV1Route(handler);
