import { type NextRequest } from 'next/server';

import { lineupSlotBodySchema } from '@/app-layer/schemas/open-play';
import { setLineupSlot } from '@/app-layer/usecases/lineup';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * PATCH /api/v1/me/bookings/{id}/lineup/slots/{slotId} — the booker changes one
 * position (#750): who stands there (somebody on the booking; whoever stood
 * there swaps to where they came from; `free: true` empties it), the shirt
 * number (`0` takes it off), the captain (one a side). Answers the whole
 * lineup.
 */
async function handler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; slotId: string }> },
) {
  const { id, slotId } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, lineupSlotBodySchema, 'position');
  return ok(
    await setLineupSlot({
      userId: ctx.userId,
      bookingId: id,
      slotId,
      ...(body.free
        ? { playerUserId: null }
        : body.userId !== undefined
          ? { playerUserId: body.userId }
          : {}),
      ...(body.number !== undefined ? { number: body.number === 0 ? null : body.number } : {}),
      ...(body.captain !== undefined ? { captain: body.captain } : {}),
    }),
  );
}

export const PATCH = defineV1Route(handler);
