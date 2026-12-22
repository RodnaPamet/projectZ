import type { SportType, TournamentStatus } from '@prisma/client';

import {
  clubKnownSports,
  clubPlaceNouns,
  clubResourceNouns,
} from '@/app-layer/usecases/club-nouns';

import { prismaTestClient, resetDatabase, seedAccount, seedTenant, seedVenue } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * WHAT A CLUB WITH NO RESOURCE YET OFFERS (#724), from a real database.
 *
 * Its own sports first (`VenueOrg.sports`, P103); with none stored, where
 * else it has said them: its tournaments and the coaches it took on. Each is
 * read in the club's own context (and a coach's card the one way somebody
 * else reads it), and its resources, once it has any, decide alone. With
 * nothing anywhere the answer is null: the neutral wording.
 */
describe('clubPlaceNouns', () => {
  const db = prismaTestClient();

  beforeEach(async () => {
    await resetDatabase(db);
  });

  async function tournament(
    tenantId: string,
    sport: SportType,
    status: TournamentStatus = 'DRAFT',
  ) {
    await asAppSuperuser(db, (tx) =>
      tx.tournament.create({
        data: {
          tenantId,
          name: `Купа ${sport}`,
          sport,
          format: 'SINGLE_ELIMINATION',
          status,
          startsAt: new Date('2027-03-01T08:00:00Z'),
          maxPlayers: 8,
        },
      }),
    );
  }

  /** An approved coach teaching `sports`, taken on (ACTIVE) at `venueId`. */
  async function coach(
    at: { tenantId: string; venueId: string },
    sports: SportType[],
    status: 'ACTIVE' | 'REQUESTED' = 'ACTIVE',
  ) {
    const admin = await seedAccount('PLAYER', db);
    const userId = await seedAccount('COACH', db);
    await asAppSuperuser(db, async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.platform_admin_id', $1, true)`, admin);
      await tx.coachProfile.create({
        data: {
          userId,
          slug: `coach-${userId.slice(-8)}`,
          status: 'APPROVED',
          decidedAt: new Date(),
          decidedByUserId: admin,
          sports: { create: sports.map((sport) => ({ sport, levelMin: 1, levelMax: 7 })) },
        },
      });
      await tx.coach.create({
        data: {
          tenantId: at.tenantId,
          venueId: at.venueId,
          userId,
          status,
          startedBy: 'COACH',
          lessonMinutes: [60],
        },
      });
    });
  }

  /** A venue with no resource on it: `seedVenue` and then its court removed. */
  async function bareVenue(tenantId: string) {
    const v = await seedVenue(tenantId, {}, db);
    await asAppSuperuser(db, (tx) => tx.resource.delete({ where: { id: v.resourceId } }));
    return { tenantId, venueId: v.venueId };
  }

  it('nothing known: null, and the nav reads courts', async () => {
    const club = await seedTenant({}, db);
    expect(await clubPlaceNouns(club.tenantId)).toBeNull();
    expect(await clubResourceNouns(club.tenantId)).toBe('court');
    expect(await clubKnownSports(club.tenantId)).toEqual([]);
  });

  /** The club's own sports, as onboarding or its admin store them. */
  async function stored(tenantId: string, sports: SportType[]) {
    await asAppSuperuser(db, (tx) =>
      tx.venueOrg.update({ where: { id: tenantId }, data: { sports } }),
    );
  }

  it('its stored sports name a club with no resource, before its tournaments and coaches', async () => {
    const club = await seedTenant({}, db);
    const venue = await bareVenue(club.tenantId);
    await stored(club.tenantId, ['KARTING']);
    await tournament(club.tenantId, 'FOOTBALL');
    await coach(venue, ['PADEL']);
    expect(await clubPlaceNouns(club.tenantId)).toBe('track');
    expect(await clubResourceNouns(club.tenantId)).toBe('track');
    // Only the stored ones: the courts screen's form opens on karting.
    expect(await clubKnownSports(club.tenantId)).toEqual(['KARTING']);
  });

  it('several stored sports: the list; football is a pitch', async () => {
    const club = await seedTenant({}, db);
    await stored(club.tenantId, ['PADEL', 'FOOTBALL']);
    expect(await clubPlaceNouns(club.tenantId)).toBe('courtPitch');
  });

  it('stored sports never outvote the resources', async () => {
    const club = await seedTenant({}, db);
    // seedVenue puts a PADEL court on the club.
    await seedVenue(club.tenantId, {}, db);
    await stored(club.tenantId, ['KARTING']);
    expect(await clubPlaceNouns(club.tenantId)).toBe('court');
  });

  it('a karting tournament makes a club with no track a karting club', async () => {
    const club = await seedTenant({}, db);
    await tournament(club.tenantId, 'KARTING');
    expect(await clubPlaceNouns(club.tenantId)).toBe('track');
    expect(await clubResourceNouns(club.tenantId)).toBe('track');
  });

  it('a cancelled tournament says nothing', async () => {
    const club = await seedTenant({}, db);
    await tournament(club.tenantId, 'FOOTBALL', 'CANCELLED');
    expect(await clubPlaceNouns(club.tenantId)).toBeNull();
  });

  it('a coach it took on: their sports; a request it has not answered: nothing', async () => {
    const club = await seedTenant({}, db);
    const venue = await bareVenue(club.tenantId);
    await coach(venue, ['TABLE_TENNIS'], 'REQUESTED');
    expect(await clubPlaceNouns(club.tenantId)).toBeNull();

    await coach(venue, ['TABLE_TENNIS']);
    expect(await clubPlaceNouns(club.tenantId)).toBe('table');
  });

  it('several sports: the list, in the owner order', async () => {
    const club = await seedTenant({}, db);
    const venue = await bareVenue(club.tenantId);
    await tournament(club.tenantId, 'KARTING');
    await coach(venue, ['FOOTBALL', 'PADEL']);
    expect(await clubPlaceNouns(club.tenantId)).toBe('courtPitchTrack');
    // The sports themselves, each once, tournaments first (a coach's in the
    // order their card lists them): the courts screen's "add" form opens on
    // the first it offers, karting.
    const sports = await clubKnownSports(club.tenantId);
    expect(sports[0]).toBe('KARTING');
    expect([...sports].sort()).toEqual(['FOOTBALL', 'KARTING', 'PADEL']);
  });

  it("the resources decide alone once there are any, and another club's are not read", async () => {
    const club = await seedTenant({}, db);
    const other = await seedTenant({}, db);
    // seedVenue puts a PADEL court on the club.
    await seedVenue(club.tenantId, {}, db);
    await tournament(club.tenantId, 'KARTING');
    await tournament(other.tenantId, 'FOOTBALL');
    expect(await clubPlaceNouns(club.tenantId)).toBe('court');
    expect(await clubPlaceNouns(other.tenantId)).toBe('pitch');
  });
});
