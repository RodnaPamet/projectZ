import { type NextRequest } from 'next/server';

import { cancelGameInvitation } from '@/app-layer/usecases/game-invitations';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * DELETE /api/v1/me/bookings/{id}/invitations/{invitationId} — the booker
 * takes an invitation back (#742): its place is free. Idempotent; the player
 * is not told.
 */
async function handler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invitationId: string }> },
) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id, invitationId } = await params;
  await cancelGameInvitation({ userId: ctx.userId, bookingId: id, invitationId });
  return ok({ cancelled: true });
}

export const DELETE = defineV1Route(handler);
