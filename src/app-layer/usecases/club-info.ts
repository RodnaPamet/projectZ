import { type PrismaClient, SportType } from '@prisma/client';

import { appendAuditEntry, AUDIT_ACTIONS } from '@/lib/audit';
import { normalizePhone } from '@/lib/booking/phone';
import { sanitizePlainText } from '@/lib/security/sanitize';
import {
  amenitiesFromColumn,
  openingDays,
  readAmenities,
  readOpeningHours,
  type OpeningDay,
  type VenueAmenity,
} from '@/lib/venues/facilities';

/**
 * What a club says about itself and its venues on their public pages (#530).
 *
 * Until now only the operator could: the name, address, phone and a venue's
 * description were typed once at onboarding (scripts/onboard-club.ts), and a
 * club had no description at all. A club's OWNER and MANAGER now write:
 *
 *   the club       its description, shown on `/clubs/{slug}`
 *   each venue     its description and its phone, shown on
 *                  `/venues/{publicSlug}`; its opening hours and its
 *                  amenities (#667), shown there and on the v1 venue cards
 *
 *   its sports     what it offers (#724, owner 2026-12-22): its admin names
 *                  its places by them while it has no court yet
 *                  (`clubPlaceNouns`). Onboarding sets them first.
 *
 * The name and the address stay with the operator: they feed the public slug,
 * the map position and the search, and a typo there moves a pin.
 *
 * Plain text, sanitised BEFORE it is measured, so markup cannot smuggle a
 * longer text past the limit. Every change writes an audit row with the
 * before and the after.
 *
 * Called under the club's own binding (`runInTenantContext`): a venue id from
 * another club is not found, and the club's own row is the only `venue_org`
 * row there is.
 */

export const DESCRIPTION_MAX = 1000;

export type ClubInfoErrorCode =
  | 'TOO_LONG'
  | 'PHONE_INVALID'
  | 'VENUE_NOT_FOUND'
  | 'HOURS_INVALID'
  | 'AMENITY_UNKNOWN'
  | 'NO_SPORT';

export class ClubInfoError extends Error {
  constructor(readonly reason: ClubInfoErrorCode) {
    super(reason);
    this.name = 'ClubInfoError';
  }
}

interface Actor {
  tenantId: string;
  actorUserId: string;
}

export interface ClubInfo {
  description: string | null;
  /** In `SportType` order; empty when nothing is stored. */
  sports: SportType[];
  venues: Array<{
    id: string;
    name: string;
    description: string | null;
    phone: string | null;
    /** The days it opens (#667); empty when not given. */
    hours: OpeningDay[];
    /** What it has besides its courts (#667). */
    amenities: VenueAmenity[];
  }>;
}

/** Trimmed plain text, or null when nothing is left. Paragraph breaks are kept. */
function description(raw: unknown): string | null {
  const text = sanitizePlainText(typeof raw === 'string' ? raw : '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > DESCRIPTION_MAX) throw new ClubInfoError('TOO_LONG');
  return text === '' ? null : text;
}

/**
 * A phone as people write it ("02 123 4567"), kept as typed so the page shows
 * it the way the club does, or null for none. It must still be a number: what
 * `normalizePhone` cannot read is refused.
 */
function phone(raw: unknown): string | null {
  const typed = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (typed === '') return null;
  if (typed.length > 40 || normalizePhone(typed) === null) throw new ClubInfoError('PHONE_INVALID');
  return typed;
}

/**
 * Sports as a form posts them (one entry per sport), each once, in `SportType`
 * order: the order onboarding and the P103 backfill write, so the same set is
 * the same list. A value that is not a sport is dropped, as a stale form's
 * would be; none left is refused, since a club offers something.
 */
export function clubSportsFrom(raw: readonly unknown[]): SportType[] {
  const chosen = new Set(raw);
  const sports = Object.values(SportType).filter((s) => chosen.has(s));
  if (sports.length === 0) throw new ClubInfoError('NO_SPORT');
  return sports;
}

/** The screen's read: the club's description and sports, and its venues', oldest venue first. */
export async function loadClubInfo(db: PrismaClient, tenantId: string): Promise<ClubInfo> {
  const [club, venues] = await Promise.all([
    db.venueOrg.findUnique({
      where: { id: tenantId },
      select: { description: true, sports: true },
    }),
    db.venue.findMany({
      where: { tenantId },
      select: {
        id: true,
        name: true,
        description: true,
        phone: true,
        amenityIds: true,
        hours: {
          select: { dayOfWeek: true, openMinute: true, closeMinute: true },
          orderBy: { dayOfWeek: 'asc' },
          take: 7,
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
    }),
  ]);
  return {
    description: club?.description ?? null,
    sports: club?.sports ?? [],
    venues: venues.map(({ amenityIds, hours, ...v }) => ({
      ...v,
      hours: openingDays(hours),
      amenities: amenitiesFromColumn(amenityIds),
    })),
  };
}

export async function updateClubDescription(
  db: PrismaClient,
  actor: Actor,
  raw: unknown,
): Promise<void> {
  const next = description(raw);
  const before = await db.venueOrg.findUniqueOrThrow({
    where: { id: actor.tenantId },
    select: { description: true },
  });
  if (before.description === next) return;

  await db.venueOrg.update({ where: { id: actor.tenantId }, data: { description: next } });
  await appendAuditEntry(db, {
    tenantId: actor.tenantId,
    actorUserId: actor.actorUserId,
    entity: 'VenueOrg',
    entityId: actor.tenantId,
    action: AUDIT_ACTIONS.CLUB_DESCRIPTION_CHANGED,
    details: 'The club description changed',
    detailsJson: {
      category: 'config',
      summary: 'Club description changed',
      before: { description: before.description },
      after: { description: next },
    },
  });
}

/** The club's sports (#724): a set, so the same sports in another order change nothing. */
export async function updateClubSports(
  db: PrismaClient,
  actor: Actor,
  raw: readonly unknown[],
): Promise<void> {
  const next = clubSportsFrom(raw);
  const before = await db.venueOrg.findUniqueOrThrow({
    where: { id: actor.tenantId },
    select: { sports: true },
  });
  if (before.sports.length === next.length && next.every((s) => before.sports.includes(s))) return;

  await db.venueOrg.update({ where: { id: actor.tenantId }, data: { sports: next } });
  await appendAuditEntry(db, {
    tenantId: actor.tenantId,
    actorUserId: actor.actorUserId,
    entity: 'VenueOrg',
    entityId: actor.tenantId,
    action: AUDIT_ACTIONS.CLUB_SPORTS_CHANGED,
    details: `The club's sports changed to ${next.join(', ')}`,
    detailsJson: {
      category: 'config',
      summary: 'Club sports changed',
      before: { sports: before.sports },
      after: { sports: next },
    },
  });
}

export async function updateVenueInfo(
  db: PrismaClient,
  actor: Actor,
  venueId: string,
  input: { description: unknown; phone: unknown },
): Promise<void> {
  const next = { description: description(input.description), phone: phone(input.phone) };
  const before = await db.venue.findFirst({
    where: { id: venueId, tenantId: actor.tenantId },
    select: { id: true, name: true, description: true, phone: true },
  });
  if (!before) throw new ClubInfoError('VENUE_NOT_FOUND');
  if (before.description === next.description && before.phone === next.phone) return;

  await db.venue.update({ where: { id: before.id }, data: next });
  await appendAuditEntry(db, {
    tenantId: actor.tenantId,
    actorUserId: actor.actorUserId,
    entity: 'Venue',
    entityId: before.id,
    action: AUDIT_ACTIONS.VENUE_INFO_CHANGED,
    details: `Description or phone changed at "${before.name}"`,
    detailsJson: {
      category: 'config',
      summary: 'Venue description or phone changed',
      before: { description: before.description, phone: before.phone },
      after: next,
    },
  });
}

/**
 * A venue's opening hours and amenities (#667, owner 2026-12-22), as the club
 * gives them in «Информация».
 *
 * `hours` is the days the venue opens, each `{ dayOfWeek, open, close }` in
 * `HH:MM` on the quarter hour (`close` up to `24:00`); a day left out is
 * closed, and an empty week takes the hours off the pages. `amenities` is
 * codes of VENUE_AMENITIES. Both are checked whole before anything is
 * written: a wrong day refuses the save (HOURS_INVALID) rather than store
 * the other six, and so does a code that is not on the list (AMENITY_UNKNOWN).
 *
 * The week is replaced, not merged: the form always sends all of it. One
 * audit row with the before and the after, only when something changed.
 *
 * DISPLAY ONLY: booking keeps following each court's own hours.
 */
export async function updateVenueFacilities(
  db: PrismaClient,
  actor: Actor,
  venueId: string,
  input: { hours: unknown; amenities: unknown },
): Promise<void> {
  const hours = readOpeningHours(input.hours);
  if (!hours) throw new ClubInfoError('HOURS_INVALID');
  const amenities = readAmenities(input.amenities);
  if (!amenities) throw new ClubInfoError('AMENITY_UNKNOWN');

  const before = await db.venue.findFirst({
    where: { id: venueId, tenantId: actor.tenantId },
    select: {
      id: true,
      name: true,
      amenityIds: true,
      hours: {
        select: { dayOfWeek: true, openMinute: true, closeMinute: true },
        orderBy: { dayOfWeek: 'asc' },
        take: 7,
      },
    },
  });
  if (!before) throw new ClubInfoError('VENUE_NOT_FOUND');

  const was = {
    hours: openingDays(before.hours),
    amenities: amenitiesFromColumn(before.amenityIds),
  };
  const next = { hours: openingDays(hours), amenities };
  if (JSON.stringify(was) === JSON.stringify(next)) return;

  await db.venueHours.deleteMany({ where: { tenantId: actor.tenantId, venueId: before.id } });
  if (hours.length > 0) {
    await db.venueHours.createMany({
      data: hours.map((h) => ({ tenantId: actor.tenantId, venueId: before.id, ...h })),
    });
  }
  await db.venue.update({ where: { id: before.id }, data: { amenityIds: amenities } });

  await appendAuditEntry(db, {
    tenantId: actor.tenantId,
    actorUserId: actor.actorUserId,
    entity: 'Venue',
    entityId: before.id,
    action: AUDIT_ACTIONS.VENUE_FACILITIES_CHANGED,
    details: `Opening hours or amenities changed at "${before.name}"`,
    detailsJson: {
      category: 'config',
      summary: 'Venue opening hours or amenities changed',
      before: was,
      after: next,
    },
  });
}
