import { type NextRequest } from 'next/server';

import { answerGameInvitation } from '@/app-layer/usecases/game-invitations';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/invitations/{id}/accept — the invited player says yes
 * (#742): they take the held place, and the booker is told. Idempotent. 409
 * INVITATION_CLOSED once it was taken back, lapsed, declined, or the booking
 * no longer takes players.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id } = await params;
  return ok(await answerGameInvitation({ userId: ctx.userId, invitationId: id, accept: true }));
}

export const POST = defineV1Route(handler);
