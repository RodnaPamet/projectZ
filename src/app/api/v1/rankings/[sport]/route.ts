import { type NextRequest } from 'next/server';

import { nationalRanking, RANKING_PAGE_MAX } from '@/app-layer/usecases/national-ranking';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { toNationalRankingDto } from '@/app/api/v1/_lib/ranking-dto';
import { NotFoundError, UnauthorizedError, ValidationError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';
import { isSportKey } from '@/lib/sports/registry';

/** A place on the list: the last one of the page before. */
const CURSOR_RE = /^[1-9][0-9]{0,8}$/;

/**
 * GET /api/v1/rankings/{sport}?cursor=…&limit=20 (#795): the sport's national
 * ranking, from the top, a page at a time. Players whose rating is public
 * with 5 or more counted results, by the level's mean, as a club's
 * leaderboard orders them (`national-ranking.ts`); each by first name and
 * picture, nobody in a block with the caller. `total` is everyone ranked;
 * `nextCursor` asks for the next page.
 *
 * For signed-in callers only, as the leaderboards (decision 49). An unknown
 * sport is a 404: it names a list that does not exist.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ sport: string }> }) {
  const { sport: raw } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  if (!isSportKey(raw)) throw new NotFoundError('No such sport');
  const sport = raw;
  const search = req.nextUrl.searchParams;
  const cursor = search.get('cursor');
  if (cursor !== null && !CURSOR_RE.test(cursor)) {
    throw new ValidationError('Invalid cursor', { field: 'cursor' });
  }
  const limitRaw = search.get('limit');
  const limit = limitRaw === null ? undefined : Number(limitRaw);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > RANKING_PAGE_MAX)) {
    throw new ValidationError(`limit must be 1–${RANKING_PAGE_MAX}`, { field: 'limit' });
  }
  const page = await nationalRanking(sport, ctx.userId, { cursor, limit });
  return ok(toNationalRankingDto(page, ctx.userId));
}

export const GET = defineV1Route(handler);
