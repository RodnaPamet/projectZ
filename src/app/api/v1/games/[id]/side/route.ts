import { type NextRequest } from 'next/server';

import { moveSideBodySchema } from '@/app-layer/schemas/open-play';
import { getOpenGame, moveGameSide } from '@/app-layer/usecases/open-play';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { toOpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { NotFoundError, UnauthorizedError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * PUT /api/v1/games/{id}/side — put a player on a half (#796). Body
 * `{ side, participantId?, swapWith? }`: without `participantId` the caller
 * switches their own half; with it, the booker moves that player (or a player
 * names their own place). The half must have room, for the booker too. With
 * `swapWith` (the booker only) the two swap halves, whatever the room: the
 * one named (a place id, null for the booker) must be on `side`. Answers the
 * game as `GET /games/{id}` does; moving to the half a player is on already
 * changes nothing and answers the same. Rate limited per person.
 *
 * 403 NOT_BOOKER; 404 GAME_NOT_FOUND (also for somebody not on it),
 * PLAYER_NOT_FOUND; 409 SIDE_FULL, NO_SIDES, NOT_ON_SIDE,
 * BOOKING_PLAYERS_CLOSED; 429 RATE_LIMITED.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');

  const body = await parseJsonBody(req, moveSideBodySchema, 'side');
  await moveGameSide({
    userId: ctx.userId,
    gameId: id,
    side: body.side,
    participantId: body.participantId ?? null,
    // Left out is a move; null names the booker's own seat for a swap.
    ...(body.swapWith !== undefined ? { swapWith: body.swapWith } : {}),
  });
  const game = await getOpenGame(id, { viewerId: ctx.userId });
  if (!game) throw new NotFoundError('Game not found');
  return ok(toOpenGameDto(game));
}

export const PUT = defineV1Route(handler);
