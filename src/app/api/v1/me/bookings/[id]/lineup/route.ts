import { type NextRequest } from 'next/server';

import { lineupBodySchema } from '@/app-layer/schemas/open-play';
import { readBookingLineupState, saveBookingLineup } from '@/app-layer/usecases/lineup';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { NotFoundError, UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/me/bookings/{id}/lineup — a football booking's lineup (#750):
 * `football`, the sizes the court holds, and the lineup, or null before the
 * host picks a size. For anybody on the booking; 404 otherwise, as every
 * booking read.
 */
async function getHandler(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const state = await readBookingLineupState({ userId: ctx.userId, bookingId: id });
  if (!state) throw new NotFoundError('Booking not found');
  return ok(state);
}

/**
 * PUT /api/v1/me/bookings/{id}/lineup — the booker sets the size (5, 8 or 11
 * a side, as the court holds), the formations and the kits. Who stands where
 * is kept, by position where it can be.
 */
async function putHandler(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const body = await parseJsonBody(req, lineupBodySchema, 'lineup');
  return ok(await saveBookingLineup({ userId: ctx.userId, bookingId: id, ...body }));
}

export const GET = defineV1Route(getHandler);
export const PUT = defineV1Route(putHandler);
