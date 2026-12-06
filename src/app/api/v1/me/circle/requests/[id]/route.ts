import { type NextRequest } from 'next/server';

import { endCircleLink } from '@/app-layer/usecases/close-circle';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * DELETE /api/v1/me/circle/requests/{id} — end a request: the addressee
 * declines it, the requester cancels it. Idempotent, and the other is not
 * told.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id } = await params;
  await endCircleLink({ userId: ctx.userId, requestId: id });
  return ok({ ended: true });
}

export const DELETE = defineV1Route(handler);
