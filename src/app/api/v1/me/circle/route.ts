import { type NextRequest } from 'next/server';

import { myCircle } from '@/app-layer/usecases/close-circle';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * GET /api/v1/me/circle — the caller's «Близък кръг» (owner 2026-12-06):
 * `members` (most recently connected first), `incoming` (requests waiting for
 * the caller's answer) and `outgoing` (the caller's, waiting for the other's).
 * At most 500 in all, so not paged.
 */
async function handler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok(await myCircle(ctx.userId));
}

export const GET = defineV1Route(handler);
