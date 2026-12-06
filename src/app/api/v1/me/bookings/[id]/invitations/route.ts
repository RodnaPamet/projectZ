import { type NextRequest } from 'next/server';
import { z } from 'zod';

import { inviteToGame } from '@/app-layer/usecases/game-invitations';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

const bodySchema = z.object({ userId: z.string().min(1).max(64) }).strict();

/**
 * POST /api/v1/me/bookings/{id}/invitations — the booker invites a player
 * found by name (#742). Their place is held until they answer, and they are
 * told (GAME_INVITED, bell and push). Idempotent while it waits. A circle
 * member or co-player is added straight away instead (`POST …/participants`).
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id } = await params;
  const body = await parseJsonBody(req, bodySchema, 'invitation');
  return ok(await inviteToGame({ userId: ctx.userId, bookingId: id, inviteeId: body.userId }));
}

export const POST = defineV1Route(handler);
