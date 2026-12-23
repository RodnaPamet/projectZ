import type { PrismaClient, SportType } from '@prisma/client';

import { InternalError } from '@/lib/errors/types';

import { publicVenueFilter } from './public-venue';

/**
 * Everything needed to materialise slots, in a fixed number of queries.
 *
 * `computeSlots` is a pure function and has been since P?? — with unit tests
 * and, until now, no production caller. This is the layer that feeds it real
 * rows, which is where the interesting mistakes live: the ones that only show
 * up against a real database, in a real timezone, at a real DST boundary.
 */

/**
 * The statuses that occupy a slot.
 *
 * ═══ THIS LIST IS NOT A JUDGEMENT CALL ═══
 *
 * It mirrors `booking_no_overlap`'s WHERE clause, verbatim:
 *
 *     EXCLUDE USING gist ("resourceId" WITH =,
 *                         tstzrange("startTs","endTs",'[)') WITH &&)
 *     WHERE (status IN ('CONFIRMED', 'PENDING'))
 *
 * If this list is narrower than the constraint, availability offers a slot
 * whose INSERT the database then rejects. The player sees a green slot, taps
 * it, and gets an error — and it presents as an intermittent race, because the
 * slot really is free by the API's reckoning. If it is wider, slots vanish for
 * no reason anybody can explain.
 *
 * So: a CANCELLED booking frees its slot, and a PENDING one holds it.
 */
export const SLOT_HOLDING_STATUSES = ['PENDING', 'CONFIRMED'] as const;

/**
 * The most bookings this will materialise for one window before giving up.
 *
 * Not a page size — availability is not paginated, and a partial list is
 * actively dangerous (see the check at the end of getAvailabilityInputs).
 * It is a tripwire, set well above the reachable maximum.
 */
export const MAX_BOOKINGS_IN_WINDOW = 50_000;

/**
 * A `time` column arrives as a Date pinned to 1970-01-01 **UTC**.
 *
 * Measured, not assumed — `SELECT '09:30:00'::time` comes back as
 * `1970-01-01T09:30:00.000Z`. So the wall-clock the club typed is in the UTC
 * accessors, and ONLY in the UTC accessors:
 *
 *     getUTCHours()*60 + getUTCMinutes()  → 570  (09:30) ✓
 *     getHours()*60    + getMinutes()     → 630  (10:30) ✗ on a UTC+1 host
 *
 * The local-accessor version is not subtly wrong, it is wrong by the server's
 * offset — every slot at a club shifted by an hour. And it is RIGHT on a UTC
 * box, which is what CI usually is, so the test suite agrees with it right up
 * until it runs somewhere else.
 *
 * This is a different bug from the one `computeSlots` documents. That one is
 * about interpreting a wall-clock IN THE VENUE'S ZONE. This one is about
 * reading the wall-clock off the column at all, and it happens first.
 */
export function minutesFromTimeColumn(t: Date): number {
  return t.getUTCHours() * 60 + t.getUTCMinutes();
}

export interface PublicVenue {
  id: string;
  name: string;
  timezone: string;
}

/**
 * The venue, on its own, before anything else.
 *
 * Loaded first because the request's date range cannot be resolved without the
 * timezone: `?date=2026-09-24` means that calendar date AT THE CLUB, and until
 * this row is read there is no way to know which instants that is. Splitting it
 * out is what keeps `getAvailabilityInputs` from having to parse query strings.
 */
export async function getPublicVenue(
  db: PrismaClient,
  venueId: string,
): Promise<PublicVenue | null> {
  const publicVenue = await publicVenueFilter(db);
  // guardrail-allow: cross-tenant — public availability, reached from the
  // public venue detail. The same predicate as getVenueById: a suspended
  // club's venue has no public slots (#298).
  return db.venue.findFirst({
    where: { AND: [{ id: venueId }, publicVenue.where] },
    select: { id: true, name: true, timezone: true },
  });
}

export interface AvailabilityInputs {
  resources: Array<{
    id: string;
    name: string;
    sport: string;
    /** COURT, TRACK…: what the copy calls it (P51). Booking ignores it. */
    resourceType: string;
    basePriceCents: number;
    currency: string;
    minBookingMinutes: number;
    maxBookingMinutes: number;
    slotStepMinutes: number;
    availability: Array<{
      dayOfWeek: number;
      openTime: Date;
      closeTime: Date;
      effectiveFrom: Date | null;
      effectiveTo: Date | null;
      exceptionDate: Date | null;
    }>;
    pricingRules: Array<{
      id: string;
      name: string;
      priority: number;
      conditionsJson: unknown;
      multiplier: unknown;
      fixedPriceCents: number | null;
    }>;
  }>;
  bookings: Array<{ resourceId: string; startTs: Date; endTs: Date }>;
}

/**
 * Two queries, never N+1.
 *
 * Bookings are fetched for every resource at once rather than per resource:
 * a venue with twelve courts would otherwise issue twelve round trips to
 * render one screen, and that screen is the first thing the app opens.
 */
export async function getAvailabilityInputs(
  db: PrismaClient,
  opts: { venue: PublicVenue; resourceId?: string | null; from: Date; to: Date },
): Promise<AvailabilityInputs> {
  // guardrail-allow: cross-tenant — public availability. The venue was already
  // resolved by getPublicVenue, and venueId is unique across tenants, so
  // scoping to it IS the tenant scope.
  const resources = await db.resource.findMany({
    where: {
      venueId: opts.venue.id,
      status: 'ACTIVE',
      ...(opts.resourceId ? { id: opts.resourceId } : {}),
    },
    orderBy: { name: 'asc' },
    // Same ceiling as getVenueById's resource include. A public read takes a
    // bound from the repository, because defineV1Route cannot rate-limit a GET
    // — resolveRateLimitScope returns null for non-mutating methods before it
    // ever reads the options.
    take: 50,
    select: {
      id: true,
      name: true,
      sport: true,
      resourceType: true,
      basePriceCents: true,
      currency: true,
      minBookingMinutes: true,
      maxBookingMinutes: true,
      slotStepMinutes: true,
      availability: {
        select: {
          dayOfWeek: true,
          openTime: true,
          closeTime: true,
          effectiveFrom: true,
          effectiveTo: true,
          exceptionDate: true,
        },
      },
      pricingRules: {
        orderBy: { priority: 'desc' },
        select: {
          id: true,
          name: true,
          priority: true,
          conditionsJson: true,
          multiplier: true,
          fixedPriceCents: true,
        },
      },
    },
  });

  if (resources.length === 0) {
    return { resources: [], bookings: [] };
  }

  // guardrail-allow: cross-tenant — public availability, restricted to the
  // resource ids of the one venue resolved above. Three columns are selected
  // and none of them identifies the booker.
  const longestMinutes = Math.max(0, ...resources.map((r) => r.maxBookingMinutes));

  const bookings = await db.booking.findMany({
    take: MAX_BOOKINGS_IN_WINDOW + 1,
    where: {
      resourceId: { in: resources.map((r) => r.id) },
      status: { in: [...SLOT_HOLDING_STATUSES] },
      // Half-open overlap with the requested window, matching the '[)' range
      // in the exclusion constraint: a booking ending exactly at `from` does
      // not overlap it, and neither does one starting exactly at `to`.
      // Past `to` by the longest booking any court here allows: a slot near the
      // end of the window offers durations (`slotDurations`) that run beyond it,
      // and a booking there must still be seen to block them.
      startTs: { lt: new Date(opts.to.getTime() + longestMinutes * 60_000) },
      endTs: { gt: opts.from },
    },
    select: { resourceId: true, startTs: true, endTs: true },
  });

  // ═══ TRUNCATION HERE WOULD SELL A COURT TWICE ═══
  //
  // A `take` that silently cuts the list off does not lose a booking — it
  // makes an occupied slot look FREE, because a slot is available exactly
  // when no fetched booking overlaps it. The player books, and the exclusion
  // constraint rejects the INSERT at the last step of checkout.
  //
  // So the query asks for one more than the ceiling and refuses to answer at
  // all if it comes back. The ceiling is far above anything reachable — 50
  // resources over 14 days, booked solid every half hour, is under 34,000 —
  // so hitting it means something is wrong that guessing cannot fix.
  //
  // That arithmetic depends on 14 days being a real bound on the window, which
  // it briefly was not: `MAX_RANGE_DAYS` was enforced inside `computeSlots`,
  // and the route called THIS first. `?from=2016-01-01&to=2036-01-01` reached
  // here having been checked for nothing but `to > from`, and a venue past
  // 50,000 lifetime bookings answered 500 INTERNAL — "something is wrong" —
  // for a request that had simply asked for too much.
  //
  // `resolveAvailabilityRange` now applies the ceiling before the query. Keep
  // it that way: this tripwire is a corruption detector, not a range check,
  // and it has no useful thing to say about a range nobody bounded.
  if (bookings.length > MAX_BOOKINGS_IN_WINDOW) {
    throw new InternalError(
      `Availability window for venue ${opts.venue.id} contains more than ` +
        `${MAX_BOOKINGS_IN_WINDOW} bookings; refusing to report availability ` +
        `from a truncated list.`,
    );
  }

  return { resources, bookings };
}

/**
 * The most courts one page of venue cards reads for its free-time chips
 * (#667): a page is at most 50 venues (MAX_PAGE_SIZE), and no club has more
 * than 50 courts at one venue (the detail's own ceiling).
 */
export const MAX_FREE_START_RESOURCES = 50 * 50;

/**
 * The most bookings a page of cards reads for its chips. Far above anything
 * real — a page of 20 venues, six courts each, booked solid every half hour
 * for the two days the chips look at, is under 12,000 — and, unlike the
 * venue's own availability, going past it is not an error worth a 500 on the
 * index: `getFreeStartInputs` answers null and the cards go without chips.
 */
export const MAX_FREE_START_BOOKINGS = 20_000;

export interface FreeStartInputs {
  resources: Array<{
    id: string;
    venueId: string;
    minBookingMinutes: number;
    slotStepMinutes: number;
    availability: AvailabilityInputs['resources'][number]['availability'];
  }>;
  bookings: Array<{ resourceId: string; startTs: Date; endTs: Date }>;
}

/**
 * What the free-time chips of a page of venue cards need (#667), for EVERY
 * card at once: two queries, never one per venue.
 *
 * The courts of all the page's venues (of one sport, when the list is
 * filtered by one) with their opening windows, then the bookings that hold
 * any of them between `from` and `to`. No pricing rules: a chip is a time,
 * not a price.
 *
 * The venue ids come from a public read that already went through
 * `publicVenueFilter` (the list, or the near-me search), so scoping to them is
 * the public scope, as `getAvailabilityInputs` scopes to its one venue.
 *
 * Null when the bookings run past MAX_FREE_START_BOOKINGS: a cut list would
 * make a taken time look free (see getAvailabilityInputs), and no chip is
 * better than a wrong one.
 */
export async function getFreeStartInputs(
  db: PrismaClient,
  opts: { venueIds: string[]; sport?: SportType; from: Date; to: Date },
): Promise<FreeStartInputs | null> {
  if (opts.venueIds.length === 0) return { resources: [], bookings: [] };

  // guardrail-allow: cross-tenant — the public cards' chips. The venue ids
  // were resolved through publicVenueFilter by the read that listed them, and
  // venueId is unique across tenants, so scoping to them IS the tenant scope.
  const resources = await db.resource.findMany({
    where: {
      venueId: { in: opts.venueIds },
      status: 'ACTIVE',
      ...(opts.sport ? { sport: opts.sport } : {}),
    },
    orderBy: [{ venueId: 'asc' }, { name: 'asc' }],
    take: MAX_FREE_START_RESOURCES,
    select: {
      id: true,
      venueId: true,
      minBookingMinutes: true,
      slotStepMinutes: true,
      availability: {
        select: {
          dayOfWeek: true,
          openTime: true,
          closeTime: true,
          effectiveFrom: true,
          effectiveTo: true,
          exceptionDate: true,
        },
      },
    },
  });
  if (resources.length === 0) return { resources: [], bookings: [] };

  // guardrail-allow: cross-tenant — restricted to the resource ids read above.
  // Three columns, none of which identifies the booker.
  const longestSlot = Math.max(0, ...resources.map((r) => r.minBookingMinutes));
  const bookings = await db.booking.findMany({
    take: MAX_FREE_START_BOOKINGS + 1,
    where: {
      resourceId: { in: resources.map((r) => r.id) },
      status: { in: [...SLOT_HOLDING_STATUSES] },
      // Half-open overlap, as the exclusion constraint. A chip is a slot of
      // the court's minimum length, and `computeSlots` offers one that STARTS
      // before `to`, so a booking up to one such length past it still counts.
      startTs: { lt: new Date(opts.to.getTime() + longestSlot * 60_000) },
      endTs: { gt: opts.from },
    },
    select: { resourceId: true, startTs: true, endTs: true },
  });
  if (bookings.length > MAX_FREE_START_BOOKINGS) return null;

  return { resources, bookings };
}
