import type { PrismaClient, SportType } from '@prisma/client';

import { listVenues, type VenueFilter } from '@/app-layer/repositories/venue';
import { loadNextFreeStarts, type FreeStartVenue } from '@/app-layer/usecases/next-free-starts';
import type { V1Page } from '@/lib/data/keys';

import { rfc3339, toVenueSummary, type VenueSummary } from './dto';

/**
 * One page of public venue cards: what `GET /api/v1/venues` answers and what
 * /venues seeds its list with (#332). One function, so the seed is exactly
 * what the endpoint returns for the same key. A difference would make the
 * first revalidation swap one list for another under the person's thumb.
 *
 * Each card carries its club's slug, looked up once over the page's distinct
 * clubs (`id` and `slug` only; the slug is in every public club URL). A venue
 * whose club row is gone is left out: `venue.tenantId` is not a foreign key,
 * so a venue can outlive its club, and a card linking to a club that isn't
 * there is a dead end, and an empty slug would send a client to
 * `/t//bookings`. Dropping one can make a page shorter than `limit`;
 * `nextCursor` is still the last venue READ, so paging neither repeats nor
 * skips.
 *
 * Call it on a BYPASSRLS binding: a public search has no tenant to bind, and
 * what keeps it safe is `publicVenueFilter` inside `listVenues` and the
 * hand-written DTO, not the tenant policy.
 *
 * `freeStarts` adds each card's free-time chips (#667) for the filter's sport:
 * the list and the /venues page ask for them, the clubs map (every venue,
 * page after page) does not.
 */
export async function listVenueSummaries(
  db: PrismaClient,
  filter: VenueFilter,
  opts: { cursor?: string; limit?: number; freeStarts?: boolean } = {},
): Promise<V1Page<VenueSummary>> {
  const result = await listVenues(db, filter, { cursor: opts.cursor, limit: opts.limit });
  const cards = await toSummaries(db, result.items);
  return {
    items: opts.freeStarts
      ? await withFreeStarts(db, cards, result.items, { sport: filter.sport })
      : cards,
    nextCursor: result.nextCursor,
  };
}

/**
 * The cards with their free-time chips (`nextFreeStarts`, #667), worked out
 * for all of them at once: see `loadNextFreeStarts`. `venues` are the rows the
 * cards were made from (for each venue's zone); pass the cards AFTER any cut,
 * so a card that is not shown costs nothing. When the chips cannot be worked
 * out for the page, the cards go without the field rather than with a wrong
 * one.
 */
export async function withFreeStarts<T extends VenueSummary>(
  db: PrismaClient,
  cards: T[],
  venues: ReadonlyArray<FreeStartVenue>,
  opts: { sport?: SportType; now?: Date } = {},
): Promise<T[]> {
  const shown = new Set(cards.map((c) => c.id));
  const starts = await loadNextFreeStarts(
    db,
    venues.filter((v) => shown.has(v.id)),
    opts,
  );
  if (!starts) return cards;
  return cards.map((c) => ({
    ...c,
    nextFreeStarts: (starts.get(c.id) ?? []).map(rfc3339),
  }));
}

/**
 * Cards for venues already read, in their order: each with its club's slug
 * and logo, looked up once over the distinct clubs. A venue whose club row is
 * gone is left out (see above). Shared with the near-me cards (#667).
 */
export async function toSummaries(
  db: PrismaClient,
  venues: Array<Parameters<typeof toVenueSummary>[0] & { tenantId: string }>,
): Promise<VenueSummary[]> {
  const tenantIds = [...new Set(venues.map((v) => v.tenantId))];
  const clubs = tenantIds.length
    ? await db.venueOrg.findMany({
        where: { id: { in: tenantIds } },
        select: { id: true, slug: true, logoUrl: true },
        take: tenantIds.length,
      })
    : [];
  const byId = new Map(clubs.map((c) => [c.id, c]));

  return venues.flatMap((v) => {
    const club = byId.get(v.tenantId);
    return club ? [toVenueSummary(v, club.slug, club.logoUrl)] : [];
  });
}
