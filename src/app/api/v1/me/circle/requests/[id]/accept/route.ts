import { type NextRequest } from 'next/server';

import { acceptCircleRequest } from '@/app-layer/usecases/close-circle';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/circle/requests/{id}/accept — the addressee accepts: the
 * two are in each other's circle, and the requester is told. Idempotent. 404
 * CIRCLE_REQUEST_NOT_FOUND for a request that is not to the caller.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const { id } = await params;
  return ok(await acceptCircleRequest({ userId: ctx.userId, requestId: id }));
}

export const POST = defineV1Route(handler);
