import { type NextRequest } from 'next/server';

import { readGameLineup } from '@/app-layer/usecases/lineup';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { NotFoundError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * GET /api/v1/games/{id}/lineup — a football game's lineup in Игри (#750):
 * which positions are taken and which are still wanted, so a player can ask
 * for one. Names only for somebody on the booking. Signed out works too. 404
 * for a game without a lineup.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  const view = await readGameLineup({ gameId: id, viewerId: ctx.userId ?? null });
  if (!view) throw new NotFoundError('Lineup not found');
  return ok(view);
}

export const GET = defineV1Route(handler);
