import { type NextRequest } from 'next/server';

import { myGameInvitations } from '@/app-layer/usecases/game-invitations';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * GET /api/v1/me/invitations — the invitations to games waiting for the
 * caller's answer (#742), across every club, soonest game first. Only the
 * ones still answerable: before the club's cutoff (`answerBy`).
 */
async function handler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok(await myGameInvitations(ctx.userId));
}

export const GET = defineV1Route(handler);
