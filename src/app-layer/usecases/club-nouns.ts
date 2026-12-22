import type { SportType } from '@prisma/client';
import { cache } from 'react';

import { coachCards } from '@/app-layer/usecases/coach-directory';
import { runInTenantContext } from '@/lib/db/rls-middleware';
import { SPORTS } from '@/lib/sports/registry';
import { RESOURCE_TYPES, resourceNouns, type ResourceNouns } from '@/lib/sports/resource-kinds';
import { sportNouns } from '@/lib/sports/resources';

/**
 * WHAT A CLUB'S PLAYING PLACES ARE CALLED, AS A LIST (P51, #362).
 *
 * A karting club has tracks, not courts, and its admin says so: the nav item
 * and the bottom tab for the courts screen, and that screen's tab title, read
 * "Писти" when every resource the club has is a track, "Игрища" when every one
 * is a field, "Кортове и игрища" when it has courts and pitches (its nouns in
 * the order Кортове, игрища, писти), and "Кортове" otherwise (`resourceNouns`,
 * the one noun table, #454). The screen's own heading has followed
 * the same rule since P51, over the same rows: every resource the club has,
 * archived ones included, so the nav item never names a screen differently
 * from the heading it opens.
 *
 * ═══ A CLUB WITH NO RESOURCE YET (#724) ═══
 *
 * Its empty states («Още няма …», «Първо добавете …») still name what it
 * offers (owner, 2026-12-22): a karting club with no track yet is told to add
 * a track, not a court and not a «място за игра». Nothing stores a club's
 * sports of their own: the onboarding spec puts them on its courts. So they
 * are read where else the club has said them, each one's noun as a new
 * resource of it would read (`sportNouns`):
 *
 *   - its tournaments, but a cancelled one (a tournament has a sport and may
 *     be drafted before the venue it is played at exists);
 *   - the coaches it took on (an ACTIVE link), by the sports the platform
 *     approved on their card (`coachCards`, the only read of a coach's
 *     profile for somebody else): a club that takes on a padel coach offers
 *     padel.
 *
 * Only when none of those says anything is the list unknown (`clubPlaceNouns`
 * answers null), and the copy is neutral. The resources, when there are any,
 * always decide alone: what the club plays on is what its places are called.
 *
 * One small read: the distinct resource types, at most one row per type; and
 * for a club with none, the distinct tournament sports and the active coach
 * links. Bound here, in the club's own context (`runInTenantContext`), with
 * the tenant id in the filter as well (`tenant-isolation-structural`), because
 * its callers are a layout and a component, which have no binding of their own
 * to hand it. Request-cached: the admin layout and the courts screen's title
 * ask in the same render.
 */
export const clubPlaceNouns = cache(async (tenantId: string): Promise<ResourceNouns | null> => {
  const types = await runInTenantContext(tenantId, (db) =>
    db.resource.findMany({
      where: { tenantId },
      select: { resourceType: true },
      distinct: ['resourceType'],
      orderBy: { resourceType: 'asc' },
      take: RESOURCE_TYPES.length,
    }),
  );
  if (types.length > 0) return resourceNouns(types.map((r) => r.resourceType));
  return sportNouns(await clubKnownSports(tenantId));
});

/**
 * The sports a club is known to offer where it has said them other than on a
 * resource (#724): its tournaments, but a cancelled one, then the sports on
 * the cards of the coaches it took on (see `clubPlaceNouns`). Each sport once,
 * in that order; empty when nothing says.
 *
 * `clubPlaceNouns` names a club with no resource by them; the courts screen
 * also opens its "add" form on the first one the form offers, so a karting
 * club told «Първо добавете писта» gets a form for a karting track, not a
 * padel court (`CourtForm`'s `clubSports`). Request-cached as that is.
 */
export const clubKnownSports = cache(async (tenantId: string): Promise<SportType[]> => {
  // Two reads one after the other, never one inside the other: the club's
  // own rows, bound to it; then the coaches' cards, which are a person's.
  const { tournaments, coaches } = await runInTenantContext(tenantId, async (db) => ({
    tournaments: await db.tournament.findMany({
      where: { tenantId, status: { not: 'CANCELLED' } },
      select: { sport: true },
      distinct: ['sport'],
      orderBy: { sport: 'asc' },
      take: Object.keys(SPORTS).length,
    }),
    coaches: await db.coach.findMany({
      where: { tenantId, status: 'ACTIVE' },
      select: { userId: true },
      distinct: ['userId'],
      orderBy: { userId: 'asc' },
      take: 50,
    }),
  }));
  // No link, no read: `coachCards` answers an empty list without one.
  const cards = await coachCards(coaches.map((c) => c.userId));
  return [
    ...new Set([
      ...tournaments.map((t) => t.sport),
      ...[...cards.values()].flatMap((c) => c.sports.map((s) => s.sport)),
    ]),
  ];
});

/**
 * `clubPlaceNouns`, read as courts when nothing is known: for the nav item,
 * the courts screen's title and the admin home, which name a screen and have
 * no neutral wording.
 */
export const clubResourceNouns = cache(
  async (tenantId: string): Promise<ResourceNouns> => (await clubPlaceNouns(tenantId)) ?? 'court',
);
