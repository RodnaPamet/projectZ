/**
 * A venue's opening hours and amenities (#667, owner 2026-12-22): what a club
 * fills in for each venue in «Информация», and what the venue page and the v1
 * venue cards show. Plain functions, no directive: the admin form, the use
 * case and the DTO mapper read the same rules from the same list.
 *
 * DISPLAY ONLY. What can be booked is each court's own availability
 * (`ResourceAvailability`); nothing here feeds booking.
 */

// ─── Amenities ──────────────────────────────────────────────────────────────

/**
 * Every amenity a club can tick, in the order the pages show them. The labels
 * are `amenities.<CODE>` in both catalogues; the codes are what the venue row
 * (`amenityIds`), the v1 API (`VenueAmenity`) and the iOS client carry.
 *
 * Adding one: a code here, its two labels, and the spec's `VenueAmenity`
 * enum (tests/unit/venues/facilities.test.ts holds the spec to this list).
 * Removing one needs nothing else: a code the list no longer has is dropped
 * when a venue is read, and the next save leaves it out.
 */
export const VENUE_AMENITIES = [
  'PARKING',
  'CHANGING_ROOMS',
  'SHOWERS',
  'LOCKERS',
  'FLOODLIGHTS',
  'EQUIPMENT_RENTAL',
  'CAFE',
  'ACCESSIBLE',
] as const;

export type VenueAmenity = (typeof VENUE_AMENITIES)[number];

export function isVenueAmenity(raw: unknown): raw is VenueAmenity {
  return typeof raw === 'string' && (VENUE_AMENITIES as readonly string[]).includes(raw);
}

/** The stored codes as the pages show them: known ones only, once each, in the list's order. */
export function amenitiesFromColumn(codes: readonly string[] | null | undefined): VenueAmenity[] {
  const have = new Set(codes ?? []);
  return VENUE_AMENITIES.filter((a) => have.has(a));
}

/**
 * The amenities a club sent, or null when one of them is not on the list. A
 * code the form never offers is a stale form or a hand-made request, and
 * saving the rest without it would lose something the club believes it ticked.
 */
export function readAmenities(raw: unknown): VenueAmenity[] | null {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.every(isVenueAmenity)) return null;
  return amenitiesFromColumn(list);
}

// ─── Opening hours ──────────────────────────────────────────────────────────

/** The week as the pages list it: Monday first. 0 = Sunday, as `getDay()`. */
export const WEEK_MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

/** Opening and closing are on the quarter hour; the database CHECKs it too (P101). */
export const HOURS_STEP_MINUTES = 15;

/** Midnight at the END of a day: "open until 24:00". */
export const END_OF_DAY = 24 * 60;

/** One day a venue opens, as stored (`venue_hours`). */
export interface VenueHoursRow {
  dayOfWeek: number;
  openMinute: number;
  closeMinute: number;
}

/**
 * One day a venue opens, as the API and the pages carry it: `HH:MM` in the
 * venue's own time. `close` may be `24:00`, open until midnight.
 */
// A type, not an interface: an audit row stores it as JSON, and only a type
// alias satisfies Prisma's JSON index signature.
export type OpeningDay = {
  /** 0 = Sunday … 6 = Saturday. */
  dayOfWeek: number;
  open: string;
  close: string;
};

/**
 * `09:30` → 570, and `24:00` → 1440 where `endOfDay` allows it (a closing
 * time). Null for anything else, or a time off the quarter hour.
 *
 * Not `parseClock` from the coach hours: that one is a time of day kept in a
 * `time` column, where 24:00 cannot exist. A venue that is open until
 * midnight says so, and "23:45" would be a lie on its page.
 */
export function clockToMinutes(raw: unknown, endOfDay = false): number | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  if (Number(m[2]) > 59) return null;
  if (minutes > END_OF_DAY || (minutes === END_OF_DAY && !endOfDay)) return null;
  if (minutes % HOURS_STEP_MINUTES !== 0) return null;
  return minutes;
}

/** 570 → `09:30`; 1440 → `24:00`. */
export function minutesToClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return `${String(h).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * A week of opening hours as a club sent it, or null when any day is wrong:
 * a day outside 0–6 or given twice, a time that is not a quarter-hour `HH:MM`,
 * or a day that closes before (or when) it opens. A close of `00:00` or
 * `24:00` is midnight at the end of the day. Days the venue is closed are
 * simply absent. Sorted by day. An empty week is valid: the club gives no
 * hours, and the pages say nothing.
 *
 * One window a day. A venue that closes for lunch gives its whole day; the
 * courts' own hours are what booking follows.
 */
export function readOpeningHours(raw: unknown): VenueHoursRow[] | null {
  const list = Array.isArray(raw) ? raw : [];
  const out: VenueHoursRow[] = [];
  for (const item of list) {
    const d = (item ?? {}) as { dayOfWeek?: unknown; open?: unknown; close?: unknown };
    const day = d.dayOfWeek;
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return null;
    if (out.some((r) => r.dayOfWeek === day)) return null;
    const open = clockToMinutes(d.open);
    // Closing at 00:00 is closing at midnight, the END of the day: a browser's
    // time field cannot show 24:00, so that is what the admin form sends.
    const closeAt = clockToMinutes(d.close, true);
    const close = closeAt === 0 ? END_OF_DAY : closeAt;
    if (open === null || close === null || close <= open) return null;
    out.push({ dayOfWeek: day, openMinute: open, closeMinute: close });
  }
  return out.sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

/** The stored rows as the API carries them, Sunday (0) first as the numbers go. */
export function openingDays(rows: readonly VenueHoursRow[] | null | undefined): OpeningDay[] {
  return [...(rows ?? [])]
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    .map((r) => ({
      dayOfWeek: r.dayOfWeek,
      open: minutesToClock(r.openMinute),
      close: minutesToClock(r.closeMinute),
    }));
}
