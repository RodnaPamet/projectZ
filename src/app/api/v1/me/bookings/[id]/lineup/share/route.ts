import { type NextRequest } from 'next/server';

import { shareLineupToChat } from '@/app-layer/usecases/lineup';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/me/bookings/{id}/lineup/share — the booker posts the lineup
 * into the game chat (#750). Every member's card shows it as it is now.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok(await shareLineupToChat({ userId: ctx.userId, bookingId: id }), { status: 201 });
}

export const POST = defineV1Route(handler);
