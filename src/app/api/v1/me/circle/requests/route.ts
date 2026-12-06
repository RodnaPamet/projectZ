import { type NextRequest } from 'next/server';
import { z } from 'zod';

import { requestCircle } from '@/app-layer/usecases/close-circle';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

const bodySchema = z.object({ userId: z.string().min(1).max(64) }).strict();

/**
 * POST /api/v1/me/circle/requests — ask a player into the caller's close
 * circle. Answers where the two now stand: REQUESTED, or MEMBER when the
 * other's own request was waiting (it is accepted) or they are connected
 * already. 404 PLAYER_NOT_FOUND for anybody who cannot be asked (not a
 * playing account, deleted, a block either way, the caller): the same as for
 * an unknown id.
 */
async function handler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, bodySchema, 'circle request');
  return ok(await requestCircle({ userId: ctx.userId, otherId: body.userId }));
}

export const POST = defineV1Route(handler);
