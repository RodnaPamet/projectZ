import { execFileSync } from 'node:child_process';

import { prismaTestClient, resetDatabase, seedAccount } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * deploy/rollback/p96-park.sql leaves no bell row or queued email the pre-P96
 * image cannot read, and p96-unpark.sql gives every one back. P96 («Близък
 * кръг») added CIRCLE_REQUESTED, CIRCLE_ACCEPTED and GAME_INVITED.
 */

const db = prismaTestClient();

function run(file: string): void {
  execFileSync('npx', ['prisma', 'db', 'execute', '--file', file], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

beforeEach(async () => {
  await resetDatabase(db);
});

const bell = () =>
  db.$queryRawUnsafe<Array<{ k: string; d: string }>>(
    `SELECT "kind"::text AS k, "dedupeKey" AS d FROM "notification" ORDER BY "dedupeKey"`,
  );
const outbox = () =>
  db.$queryRawUnsafe<Array<{ k: string; d: string }>>(
    `SELECT "kind"::text AS k, "dedupeKey" AS d FROM "email_outbox" ORDER BY "dedupeKey"`,
  );

describe('rolling back past P96', () => {
  it('the three values are in NotificationKind', async () => {
    const rows = await db.$queryRawUnsafe<Array<{ v: string }>>(
      `SELECT e.enumlabel AS v FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'NotificationKind'
          AND e.enumlabel IN ('CIRCLE_REQUESTED', 'CIRCLE_ACCEPTED', 'GAME_INVITED')
        ORDER BY e.enumlabel`,
    );
    expect(rows.map((r) => r.v)).toEqual(['CIRCLE_ACCEPTED', 'CIRCLE_REQUESTED', 'GAME_INVITED']);
  });

  it('parks every notice and its email, and gives each back as it was', async () => {
    const userId = await seedAccount('PLAYER', db);
    await asAppSuperuser(db, async (tx) => {
      await tx.notification.createMany({
        data: [
          {
            userId,
            kind: 'CIRCLE_REQUESTED',
            title: 'Покана за близък кръг',
            body: 'b',
            dedupeKey: 'circle:r1',
            readAt: new Date(),
          },
          // A kind the previous image knows stays where it is.
          { userId, kind: 'BOOKING_CONFIRMED', title: 'a', body: 'b', dedupeKey: 'x1' },
        ],
      });
      await tx.emailOutbox.createMany({
        data: [
          {
            userId,
            kind: 'GAME_INVITED',
            category: 'account',
            dedupeKey: 'game-invited:g1',
            locale: 'bg',
            subject: 's',
            text: 't',
          },
          {
            userId,
            kind: 'BOOKING_CONFIRMED',
            category: 'confirmation',
            dedupeKey: 'x1',
            locale: 'bg',
            subject: 's',
            text: 't',
          },
        ],
      });
    });

    // Twice: a park that is run again must not lose or double anything.
    run('deploy/rollback/p96-park.sql');
    run('deploy/rollback/p96-park.sql');
    expect(await bell()).toEqual([{ k: 'BOOKING_CONFIRMED', d: 'x1' }]);
    expect(await outbox()).toEqual([{ k: 'BOOKING_CONFIRMED', d: 'x1' }]);

    run('deploy/rollback/p96-unpark.sql');
    expect(await bell()).toEqual([
      { k: 'CIRCLE_REQUESTED', d: 'circle:r1' },
      { k: 'BOOKING_CONFIRMED', d: 'x1' },
    ]);
    expect(await outbox()).toEqual([
      { k: 'GAME_INVITED', d: 'game-invited:g1' },
      { k: 'BOOKING_CONFIRMED', d: 'x1' },
    ]);
    const read = await asAppSuperuser(db, (tx) =>
      tx.notification.findFirstOrThrow({ where: { userId, dedupeKey: 'circle:r1' } }),
    );
    expect(read.readAt).not.toBeNull();
    const left = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) AS n FROM information_schema.tables WHERE table_name LIKE 'p96\\_parked\\_%'`,
    );
    expect(Number(left[0]!.n)).toBe(0);
  });

  it('unparking with nothing parked is harmless', async () => {
    run('deploy/rollback/p96-unpark.sql');
    expect(await asAppSuperuser(db, (tx) => tx.notification.count())).toBe(0);
  });
});
