import { type NextRequest } from 'next/server';

import { removeFromCircle } from '@/app-layer/usecases/close-circle';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * DELETE /api/v1/me/circle/members/{userId} — take a player out of the
 * caller's circle (and the caller out of theirs). Idempotent; they are not
 * told.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { userId } = await params;
  await removeFromCircle({ userId: ctx.userId, otherId: userId });
  return ok({ removed: true });
}

export const DELETE = defineV1Route(handler);
