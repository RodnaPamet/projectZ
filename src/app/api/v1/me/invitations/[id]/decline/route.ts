import { type NextRequest } from 'next/server';

import { answerGameInvitation } from '@/app-layer/usecases/game-invitations';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/invitations/{id}/decline — the invited player says no
 * (#742): the place is free again. Idempotent; the booker sees the place
 * free and may invite them again.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id } = await params;
  return ok(await answerGameInvitation({ userId: ctx.userId, invitationId: id, accept: false }));
}

export const POST = defineV1Route(handler);
