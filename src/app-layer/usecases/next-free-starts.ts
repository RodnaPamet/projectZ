import type { PrismaClient, SportType } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';

import { getFreeStartInputs, type FreeStartInputs } from '@/app-layer/repositories/availability';
import { bookingDays } from '@/lib/booking/days';

import { computeSlots, type AvailabilityWindow, type BookedRange } from './availability';
import { windowsOf } from './venue-availability';

/**
 * The free-time chips on a venue card (#667, owner 2026-12-22): the next
 * three times from now that a court of the chosen sport, any court, is free
 * to start, rolling into tomorrow when today runs out.
 *
 * ═══ THE SLOT PICKER'S OWN ARITHMETIC ═══
 *
 * The starts come from `computeSlots`, the function the venue page's slot
 * picker and `GET /venues/{id}/availability` use, over the same availability
 * rows (`windowsOf`), checked against the same holding bookings with the same
 * half-open overlap (one grid for courts that share their hours: see
 * `freeStarts`). A chip is a
 * start whose slot (the court's minimum length) is free and has not begun —
 * the start the picker offers first, and one `POST …/bookings` accepts. The
 * club's opening hours (`venue_hours`) play no part: they are display only,
 * and what can be booked is each court's own hours.
 *
 * ═══ A PAGE AT A TIME ═══
 *
 * A list is 20 cards. Every card's chips come from two queries for the whole
 * page (`getFreeStartInputs`), never one per venue, and the slots are computed
 * in memory. The look-ahead is capped at today and tomorrow at each venue:
 * tomorrow's slots are computed only for a venue that has fewer than three
 * free starts left today, so a busy evening costs a second day and a quiet
 * morning does not.
 *
 * ═══ NO SPORT CHOSEN ═══
 *
 * Every court of the venue. A sport the venue has no court of gives no chips:
 * an empty list, which is "nothing free today or tomorrow", the same as a
 * venue booked solid.
 */

/** How many chips a card shows. */
export const FREE_STARTS_SHOWN = 3;

export interface FreeStartVenue {
  id: string;
  /** IANA zone: "today" and "tomorrow" are the venue's own days. */
  timezone: string;
}

/**
 * Venue id → its next free starts (at most FREE_STARTS_SHOWN, ascending), for
 * every venue asked about; a venue with none has an empty list. Null when the
 * page's bookings ran past the read's ceiling: then no card says anything,
 * rather than a free time that is taken.
 */
export async function loadNextFreeStarts(
  db: PrismaClient,
  venues: readonly FreeStartVenue[],
  opts: { sport?: SportType; now?: Date } = {},
): Promise<Map<string, Date[]> | null> {
  const now = opts.now ?? new Date();
  const out = new Map<string, Date[]>();
  if (venues.length === 0) return out;

  const days = new Map(venues.map((v) => [v.id, localDays(now, v.timezone)]));
  const to = new Date(Math.max(...[...days.values()].map((d) => d.dayAfter.getTime())));

  const inputs = await getFreeStartInputs(db, {
    venueIds: venues.map((v) => v.id),
    sport: opts.sport,
    from: now,
    to,
  });
  if (!inputs) return null;

  const byVenue = new Map<string, FreeStartInputs['resources']>();
  for (const r of inputs.resources) {
    byVenue.set(r.venueId, [...(byVenue.get(r.venueId) ?? []), r]);
  }
  const booked = new Map<string, BookedRange[]>();
  for (const b of inputs.bookings) {
    booked.set(b.resourceId, [...(booked.get(b.resourceId) ?? []), b]);
  }

  for (const v of venues) {
    out.set(
      v.id,
      freeStarts(byVenue.get(v.id) ?? [], booked, {
        timezone: v.timezone,
        now,
        ...days.get(v.id)!,
      }),
    );
  }
  return out;
}

/** The venue's next two local midnights: tomorrow's, and the one after. */
function localDays(now: Date, timezone: string): { tomorrow: Date; dayAfter: Date } {
  const [, tomorrow, dayAfter] = bookingDays(now, timezone);
  // `fromZonedTime` resolves each midnight against that date's own offset, so
  // a changeover night is still one local day.
  return {
    tomorrow: fromZonedTime(`${tomorrow}T00:00:00`, timezone),
    dayAfter: fromZonedTime(`${dayAfter}T00:00:00`, timezone),
  };
}

/**
 * One venue's chips: today's free starts, then tomorrow's while fewer than three.
 *
 * Courts with the same hours, step and length share one grid: a venue's
 * courts usually do, and the time-zone work of `computeSlots` was most of the
 * cost (#701). The grid is computed once with no bookings, and a start is free
 * when ANY court of the group has no holding booking over it — the same
 * half-open overlap `computeSlots` applies per court, so the answer is the one
 * each court's own slots would give.
 */
function freeStarts(
  resources: FreeStartInputs['resources'],
  booked: ReadonlyMap<string, BookedRange[]>,
  at: { timezone: string; now: Date; tomorrow: Date; dayAfter: Date },
): Date[] {
  const groups = new Map<
    string,
    { step: number; length: number; windows: AvailabilityWindow[]; courts: string[] }
  >();
  for (const r of resources) {
    const windows = windowsOf(r.availability);
    const key = JSON.stringify([r.slotStepMinutes, r.minBookingMinutes, windows]);
    const group = groups.get(key);
    if (group) group.courts.push(r.id);
    else {
      groups.set(key, {
        step: r.slotStepMinutes,
        length: r.minBookingMinutes,
        windows,
        courts: [r.id],
      });
    }
  }

  const starts = new Set<number>();
  const collect = (from: Date, to: Date) => {
    for (const g of groups.values()) {
      const grid = computeSlots({
        from,
        to,
        timezone: at.timezone,
        slotStepMinutes: g.step,
        minBookingMinutes: g.length,
        // A chip is a time, not a price: no pricing rules are read.
        basePriceCents: 0,
        windows: g.windows,
        booked: [],
      });
      for (const s of grid) {
        // Not yet begun: a slot under way is not offered (`offersFor`), and
        // `createBooking` refuses an online start at or before now.
        if (s.startTs <= at.now || starts.has(s.startTs.getTime())) continue;
        const free = g.courts.some(
          (id) => !(booked.get(id) ?? []).some((b) => s.startTs < b.endTs && b.startTs < s.endTs),
        );
        if (free) starts.add(s.startTs.getTime());
      }
    }
  };

  collect(at.now, at.tomorrow);
  if (starts.size < FREE_STARTS_SHOWN) collect(at.tomorrow, at.dayAfter);

  return [...starts]
    .sort((a, b) => a - b)
    .slice(0, FREE_STARTS_SHOWN)
    .map((ms) => new Date(ms));
}
