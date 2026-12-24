import type { AccountKind, PrismaClient, SportType } from '@prisma/client';
import { NextRequest } from 'next/server';

import { nationalStandings } from '@/app-layer/usecases/national-ranking';
import { recordMatch } from '@/app-layer/usecases/ratings';
import { GET as statsRoute } from '@/app/api/v1/me/stats/route';
import { GET as rankingRoute } from '@/app/api/v1/rankings/[sport]/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import { prismaTestClient, seedTenant, type SeededTenant } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * THE NATIONAL RANKING PER SPORT (#795).
 *
 * Every rated player in the sport with a public rating and 5 or more counted
 * results, ordered as a club's leaderboard (#578) orders: the mean, then more
 * matches, then the id. Everyone else has a reason. The caller's place rides
 * on `GET /me/stats`; the list is `GET /rankings/{sport}`, signed in only.
 *
 * Most rows here are written straight into `skill_rating_history`, so a tie
 * and the threshold are exact; one test goes through `recordMatch`, the way
 * a confirmed result writes them.
 */
describe('the national ranking', () => {
  const db: PrismaClient = prismaTestClient();
  let club: SeededTenant;
  let viewer: TestIdentity;
  let n = 0;

  beforeEach(async () => {
    club = await seedTenant({}, db);
    const viewerId = await seedPlayer(db, club.tenantId, 'viewer');
    viewer = await signInAs(db, {
      userId: viewerId,
      memberships: [{ tenantId: club.tenantId, tenantSlug: club.tenantSlug, role: 'PLAYER' }],
    });
  });

  /** A player with `name`, of `kind`, without a club (a CLUB account may not play at one). */
  async function person(name: string, kind: AccountKind | null = 'PLAYER'): Promise<string> {
    return asAppSuperuser(db, async (tx) => {
      const u = await tx.user.create({
        data: { email: `nr-${n++}-${Math.random().toString(36).slice(2)}@playerz.test`, name },
        select: { id: true },
      });
      // Undecided (NULL) and the kinds other than the default are set after,
      // as the p37 migration and the club's creation set them.
      if (kind !== 'PLAYER')
        await tx.user.update({ where: { id: u.id }, data: { accountKind: kind } });
      return u.id;
    });
  }

  /** `userId`'s rating in `sport` after `matches` counted results, at `mu`. */
  async function rated(
    userId: string,
    mu: number,
    matches: number,
    sport: SportType = 'TENNIS',
    at: Date = new Date(),
  ): Promise<void> {
    await asAppSuperuser(db, (tx) =>
      tx.skillRatingHistory.create({
        data: {
          userId,
          sport,
          engine: 'OPENSKILL',
          mu,
          sigma: 3,
          displayRating: mu - 9,
          matchesPlayed: matches,
          computedAt: at,
        },
      }),
    );
  }

  const get = async (path: string, who: TestIdentity | null = viewer) => {
    const url = new URL(`http://t/api/v1${path}`);
    const route = url.pathname.startsWith('/api/v1/rankings/')
      ? (req: NextRequest) =>
          rankingRoute(req, {
            params: Promise.resolve({ sport: url.pathname.split('/').at(-1)! }),
          })
      : (req: NextRequest) => (statsRoute as (r: NextRequest) => Promise<Response>)(req);
    const res = await route(
      new NextRequest(url, { headers: who ? { authorization: `Bearer ${who.bearer}` } : {} }),
    );
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };

  it('orders by the mean; a tie goes to more matches, then the id', async () => {
    const top = await person('Ана Петрова');
    const tiedMore = await person('Борис Иванов');
    const [tiedA, tiedB] = (await Promise.all([person('Цвета'), person('Димо')])).sort();
    await rated(top, 33, 9);
    await rated(tiedMore, 29, 12);
    await rated(tiedA!, 29, 6);
    await rated(tiedB!, 29, 6);

    const res = await get('/rankings/TENNIS');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(4);
    expect(res.body.data.sport).toBe('TENNIS');
    const items = res.body.data.items as Array<Record<string, any>>;
    expect(items.map((r) => [r.position, r.userId])).toEqual([
      [1, top],
      [2, tiedMore],
      [3, tiedA],
      [4, tiedB],
    ]);
    // The leaderboard's level, one decimal; the first name only.
    expect(items[0]).toMatchObject({ firstName: 'Ана', level: 6, matchesPlayed: 9, isYou: false });
    expect(items[1]!.level).toBe(5);
    expect(res.body.data.nextCursor).toBeNull();
  });

  it('only the newest rating counts, and only in its own sport', async () => {
    const ana = await person('Ана');
    const boris = await person('Борис');
    await rated(ana, 40, 5, 'TENNIS', new Date(Date.now() - 86_400_000));
    await rated(ana, 20, 6, 'TENNIS');
    await rated(boris, 25, 5, 'TENNIS');
    await rated(boris, 45, 9, 'PADEL');

    const tennis = (await get('/rankings/TENNIS')).body.data;
    expect(tennis.items.map((r: { userId: string }) => r.userId)).toEqual([boris, ana]);
    const padel = (await get('/rankings/PADEL')).body.data;
    expect(padel.items.map((r: { userId: string }) => r.userId)).toEqual([boris]);
    expect(padel.total).toBe(1);
  });

  it('ranks from 5 counted results; under that, N of 5', async () => {
    const five = await person('Пет');
    const four = await person('Четири');
    await rated(five, 25, 5);
    await rated(four, 30, 4);

    const res = await get('/rankings/TENNIS');
    expect(res.body.data.items.map((r: { userId: string }) => r.userId)).toEqual([five]);

    const [mine] = await nationalStandings(four, ['TENNIS']);
    expect(mine).toEqual({
      sport: 'TENNIS',
      position: null,
      total: 1,
      level: 5.3,
      matchesPlayed: 4,
      absent: 'FEW_RESULTS',
    });
    const [never] = await nationalStandings(four, ['PADEL']);
    expect(never).toEqual({
      sport: 'PADEL',
      position: null,
      total: 0,
      level: null,
      matchesPlayed: 0,
      absent: 'FEW_RESULTS',
    });
  });

  it('leaves out a private rating, and says so', async () => {
    const shown = await person('Видим');
    const hidden = await person('Скрит');
    await rated(shown, 25, 8);
    await rated(hidden, 35, 8);
    await asAppSuperuser(db, (tx) =>
      tx.user.update({ where: { id: hidden }, data: { ratingPublic: false } }),
    );

    const res = await get('/rankings/TENNIS');
    expect(res.body.data.items.map((r: { userId: string }) => r.userId)).toEqual([shown]);
    expect(res.body.data.total).toBe(1);
    const [mine] = await nationalStandings(hidden, ['TENNIS']);
    expect(mine).toMatchObject({ position: null, absent: 'HIDDEN', matchesPlayed: 8 });
  });

  it('ranks the accounts that play: a coach does, a club, an undecided or a deleted one does not', async () => {
    const player = await person('Играч');
    const coach = await person('Треньор', 'COACH');
    const clubAccount = await person('Клуб', 'CLUB');
    const undecided = await person('Неясен', null);
    const gone = await person('Изтрит');
    for (const id of [player, coach, clubAccount, undecided, gone]) await rated(id, 25 + n++, 6);
    await asAppSuperuser(db, (tx) =>
      tx.user.update({
        where: { id: gone },
        data: {
          deletedAt: new Date(),
          email: `deleted-${gone}@deleted.playerz.invalid`,
          name: null,
          passwordHash: null,
        },
      }),
    );

    const res = await get('/rankings/TENNIS');
    expect(new Set(res.body.data.items.map((r: { userId: string }) => r.userId))).toEqual(
      new Set([player, coach]),
    );
    expect(res.body.data.total).toBe(2);
    const [club] = await nationalStandings(clubAccount, ['TENNIS']);
    expect(club).toMatchObject({ position: null, total: 2, absent: 'NOT_PLAYING' });
    const [none] = await nationalStandings(undecided, ['TENNIS']);
    expect(none!.absent).toBe('NOT_PLAYING');
  });

  it('pages by place; a block hides a row without moving anyone up', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await person(`Играч${i}`);
      await rated(id, 40 - i, 5);
      ids.push(id);
    }
    // The third blocked the viewer.
    await asAppSuperuser(db, (tx) =>
      tx.userBlock.create({ data: { blockerId: ids[2]!, blockedId: viewer.userId } }),
    );

    const one = (await get('/rankings/TENNIS?limit=2')).body.data;
    expect(one.items.map((r: { position: number }) => r.position)).toEqual([1, 2]);
    expect(one.total).toBe(5);
    expect(one.nextCursor).toBe('2');
    const two = (await get(`/rankings/TENNIS?limit=2&cursor=${one.nextCursor}`)).body.data;
    expect(two.items.map((r: { position: number }) => r.position)).toEqual([4, 5]);
    expect(two.items.map((r: { userId: string }) => r.userId)).toEqual([ids[3], ids[4]]);
    expect(two.nextCursor).toBeNull();
    const past = (await get('/rankings/TENNIS?cursor=5')).body.data;
    expect(past).toMatchObject({ items: [], nextCursor: null, total: 5 });
  });

  it('signed in only; an unknown sport is a 404; a bad cursor or limit, a 400', async () => {
    expect((await get('/rankings/TENNIS', null)).status).toBe(401);
    expect((await get('/rankings/CURLINGX')).status).toBe(404);
    expect((await get('/rankings/tennis')).status).toBe(404);
    const bad = await get('/rankings/TENNIS?cursor=abc');
    expect(bad.status).toBe(400);
    // The code the spec names: `ValidationError` answers BAD_REQUEST.
    expect(bad.body.error.code).toBe('BAD_REQUEST');
    expect((await get('/rankings/TENNIS?cursor=0')).status).toBe(400);
    expect((await get('/rankings/TENNIS?limit=51')).status).toBe(400);
  });

  it('GET /me/stats carries the caller’s place from real results', async () => {
    const ana = viewer.userId;
    const boris = await seedPlayer(db, club.tenantId, 'boris');
    const cveta = await seedPlayer(db, club.tenantId, 'cveta');
    const match = (winner: string, loser: string) =>
      recordMatch(db, {
        tenantId: club.tenantId,
        sport: 'PADEL',
        teams: [[winner], [loser]],
        dedupeKey: `nr:${n++}`,
      });
    // Four results: not ranked yet.
    for (let i = 0; i < 4; i++) await match(boris, ana);
    let stats = (await get('/me/stats?sport=PADEL')).body.data;
    expect(stats.national).toMatchObject({
      sport: 'PADEL',
      position: null,
      matchesPlayed: 4,
      absent: 'FEW_RESULTS',
      total: 0,
    });

    // The fifth: Boris (6) and Ana (5) ranked, Boris above; Cveta (1) not.
    await match(boris, ana);
    await match(cveta, boris);
    stats = (await get('/me/stats?sport=PADEL')).body.data;
    expect(stats.national).toMatchObject({
      sport: 'PADEL',
      position: 2,
      total: 2,
      matchesPlayed: 5,
      absent: null,
    });
    expect(stats.national.level).toBe(stats.rating.level);
    const list = (await get('/rankings/PADEL')).body.data;
    expect(list.items.map((r: { userId: string; isYou: boolean }) => [r.userId, r.isYou])).toEqual([
      [boris, false],
      [ana, true],
    ]);
  });

  it('GET /me/stats without a sport has no place to give', async () => {
    const stats = (await get('/me/stats')).body.data;
    expect(stats.national).toBeNull();
  });
});
