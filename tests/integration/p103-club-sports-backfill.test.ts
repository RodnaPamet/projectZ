import { execFileSync } from 'node:child_process';

import { SportType } from '@prisma/client';

import { prismaTestClient, resetDatabase, seedTenant, seedVenue } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * P103's BACKFILL (#724): every club that has courts gets their sports.
 *
 * The REAL migration file is run, through `prisma db execute` (the engine path
 * `migrate deploy` uses), TWICE: a deploy that dies half-way is retried by
 * running it again, and a second run must change nothing. A list a club has
 * set itself is never overwritten, and a club with no court keeps none.
 */

const MIGRATION = 'prisma/migrations/20261222180000_p103_club_sports/migration.sql';

function runMigration(): void {
  execFileSync('npx', ['prisma', 'db', 'execute', '--file', MIGRATION], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('P103 fills a club’s sports from its courts', () => {
  const db = prismaTestClient();

  beforeEach(async () => {
    await resetDatabase(db);
  });

  const sportsOf = async (tenantId: string) =>
    (
      await asAppSuperuser(db, (tx) =>
        tx.venueOrg.findUniqueOrThrow({ where: { id: tenantId }, select: { sports: true } }),
      )
    ).sports;

  async function court(tenantId: string, venueId: string, sport: SportType, name: string) {
    await asAppSuperuser(db, (tx) =>
      tx.resource.create({
        data: {
          tenantId,
          venueId,
          name,
          sport,
          resourceType: sport === 'KARTING' ? 'TRACK' : 'COURT',
          surface: 'HARD',
          basePriceCents: 2400,
          status: name.endsWith('archived') ? 'CLOSED' : 'ACTIVE',
        },
      }),
    );
  }

  it('each sport once, in SportType order, archived courts included; idempotent', async () => {
    const club = await seedTenant({}, db);
    // A PADEL court, then karting and tennis, one of them archived.
    const { venueId } = await seedVenue(club.tenantId, {}, db);
    await court(club.tenantId, venueId, 'KARTING', 'Track 1 archived');
    await court(club.tenantId, venueId, 'TENNIS', 'Court 2');
    await court(club.tenantId, venueId, 'PADEL', 'Court 3');

    const set = await seedTenant({}, db);
    await seedVenue(set.tenantId, {}, db);
    await asAppSuperuser(db, (tx) =>
      tx.venueOrg.update({ where: { id: set.tenantId }, data: { sports: ['SQUASH'] } }),
    );

    const bare = await seedTenant({}, db);

    runMigration();
    expect(await sportsOf(club.tenantId)).toEqual(['TENNIS', 'PADEL', 'KARTING']);
    // Set by the club: left as it is, though its court is padel.
    expect(await sportsOf(set.tenantId)).toEqual(['SQUASH']);
    expect(await sportsOf(bare.tenantId)).toEqual([]);

    runMigration();
    expect(await sportsOf(club.tenantId)).toEqual(['TENNIS', 'PADEL', 'KARTING']);
    expect(await sportsOf(set.tenantId)).toEqual(['SQUASH']);
    expect(await sportsOf(bare.tenantId)).toEqual([]);
  });

  it('in the order the app writes, not the order Postgres added the enum’s values', async () => {
    // Postgres sorts FOOTBALL5 (p04) before TABLE_TENNIS (added later); the
    // schema, and so the app, puts TABLE_TENNIS first.
    const club = await seedTenant({}, db);
    // A PADEL court, then a football pitch and a table.
    const { venueId } = await seedVenue(club.tenantId, {}, db);
    await court(club.tenantId, venueId, 'FOOTBALL5', 'Pitch 1');
    await court(club.tenantId, venueId, 'TABLE_TENNIS', 'Table 1');

    // Every sport, newest first: the migration's list is the whole enum.
    const all = await seedTenant({}, db);
    const { venueId: allVenue } = await seedVenue(all.tenantId, {}, db);
    const sports = Object.values(SportType);
    for (const sport of [...sports].reverse()) await court(all.tenantId, allVenue, sport, sport);

    runMigration();
    expect(await sportsOf(club.tenantId)).toEqual(['PADEL', 'TABLE_TENNIS', 'FOOTBALL5']);
    expect(await sportsOf(all.tenantId)).toEqual(sports);
  });
});
