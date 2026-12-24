import { execFileSync } from 'node:child_process';

import { NextRequest } from 'next/server';

import { POST as askRoute } from '@/app/api/v1/games/[id]/requests/route';
import { GET as gameRoute } from '@/app/api/v1/games/[id]/route';
import { PUT as sideRoute } from '@/app/api/v1/games/[id]/side/route';
import { POST as acceptRoute } from '@/app/api/v1/me/bookings/[id]/game/requests/[requestId]/accept/route';
import {
  GET as bookingGameRoute,
  PUT as openRoute,
} from '@/app/api/v1/me/bookings/[id]/game/route';
import {
  acceptBookingInvite,
  createBookingInviteLink,
  leaveBooking,
} from '@/app-layer/usecases/booking-players';
import { readBookingLineup, saveBookingLineup, setLineupSlot } from '@/app-layer/usecases/lineup';
import { readBookingResult, readClubBookingResult } from '@/app-layer/usecases/match-results';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import { prismaTestClient, seedTenant, seedVenue, type SeededTenant } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * Sides in an open game (#796, owner 2026-12-23), end to end through the v1
 * routes on a real database: a padel game for four has two halves of two, a
 * player picks one when they ask, an ask without one (an old phone build)
 * goes where there is more room, a player switches while the other half has
 * room, the booker moves anybody, and a singles has no sides at all. Then
 * the result form starts from the halves, and P104's backfill gives the games
 * that were already open balanced halves.
 */
const db = prismaTestClient();
const HOUR = 3_600_000;
const BASE = 'http://localhost:3000/api/v1';

interface Player {
  firstName: string | null;
  isBooker: boolean;
  isYou: boolean;
  side: 'A' | 'B' | null;
  participantId: string | null;
}
interface Game {
  id: string;
  players: Player[] | null;
  spotsLeft: number;
  sides: {
    A: { taken: number; free: number; open: number };
    B: { taken: number; free: number; open: number };
  } | null;
}
interface BookingGame {
  game: { id: string; hasSides: boolean } | null;
  requests: Array<{ id: string; status: string; player: { userId: string } }>;
}
interface ApiError {
  error: { code: string };
}

type AnyRoute = (
  req: NextRequest,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response>;
const r = (fn: unknown) => fn as AnyRoute;

async function call<T>(
  route: AnyRoute,
  who: TestIdentity | null,
  path: string,
  init: { method?: string; body?: unknown; params?: Record<string, string> } = {},
) {
  const res = await route(
    new NextRequest(`${BASE}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(who ? { authorization: `Bearer ${who.bearer}` } : {}),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    }),
    { params: Promise.resolve(init.params ?? {}) },
  );
  const text = await res.text();
  return { res, body: (text ? JSON.parse(text) : {}) as { data: T } & ApiError };
}

describe('sides in an open game (#796)', () => {
  let club: SeededTenant;
  let court: { venueId: string; venueSlug: string; resourceId: string };
  let booker: TestIdentity;
  let maria: TestIdentity;
  let petar: TestIdentity;
  let elena: TestIdentity;
  let stranger: TestIdentity;

  const person = async (label: string, name: string) => {
    const id = await seedPlayer(db, club.tenantId, label);
    await asAppSuperuser(db, (tx) =>
      tx.user.update({ where: { id }, data: { name, accountKind: 'PLAYER' } }),
    );
    return signInAs(db, {
      userId: id,
      memberships: [{ tenantId: club.tenantId, tenantSlug: club.tenantSlug, role: 'PLAYER' }],
    });
  };

  const book = (who: TestIdentity) => {
    const start = new Date(Date.now() + 72 * HOUR);
    return asAppSuperuser(db, (tx) =>
      tx.booking.create({
        data: {
          tenantId: club.tenantId,
          resourceId: court.resourceId,
          startTs: start,
          endTs: new Date(start.getTime() + HOUR),
          bookedByUserId: who.userId,
          totalCents: 2400,
          status: 'CONFIRMED',
          idempotencyKey: `k-${Math.random()}`,
        },
        select: { id: true },
      }),
    ).then((b) => b.id);
  };

  const open = (id: string, spots: number) =>
    call<BookingGame>(r(openRoute), booker, `/me/bookings/${id}/game`, {
      method: 'PUT',
      params: { id },
      body: { spots },
    });
  const bookingGame = (id: string) =>
    call<BookingGame>(r(bookingGameRoute), booker, `/me/bookings/${id}/game`, { params: { id } });
  const game = (who: TestIdentity, gameId: string) =>
    call<Game>(r(gameRoute), who, `/games/${gameId}`, { params: { id: gameId } });
  const ask = (who: TestIdentity, gameId: string, side?: 'A' | 'B', slotId?: string) =>
    call<Game>(r(askRoute), who, `/games/${gameId}/requests`, {
      method: 'POST',
      params: { id: gameId },
      body: { ...(side ? { side } : {}), ...(slotId ? { slotId } : {}) },
    });
  const move = (
    who: TestIdentity,
    gameId: string,
    side: 'A' | 'B',
    participantId?: string,
    swapWith?: string | null,
  ) =>
    call<Game>(r(sideRoute), who, `/games/${gameId}/side`, {
      method: 'PUT',
      params: { id: gameId },
      body: {
        side,
        ...(participantId ? { participantId } : {}),
        ...(swapWith !== undefined ? { swapWith } : {}),
      },
    });

  /** `who` asks (with `side`, or none) and the booker accepts. */
  async function join(
    id: string,
    gameId: string,
    who: TestIdentity,
    side?: 'A' | 'B',
    slotId?: string,
  ) {
    const asked = await ask(who, gameId, side, slotId);
    expect(asked.res.status).toBe(201);
    const pending = (await bookingGame(id)).body.data.requests.find(
      (q) => q.status === 'PENDING' && q.player.userId === who.userId,
    )!;
    const accepted = await call<BookingGame>(
      r(acceptRoute),
      booker,
      `/me/bookings/${id}/game/requests/${pending.id}/accept`,
      { method: 'POST', params: { id, requestId: pending.id } },
    );
    expect(accepted.res.status).toBe(200);
  }

  /** Who is on which half, by first name, as the booker sees it. */
  async function halves(gameId: string) {
    const players = (await game(booker, gameId)).body.data.players!;
    const on = (side: 'A' | 'B') => players.filter((p) => p.side === side).map((p) => p.firstName);
    return { A: on('A'), B: on('B') };
  }

  /** A padel booking opened for three more: a game of four, two a side. */
  async function padelForFour() {
    const id = await book(booker);
    const opened = await open(id, 3);
    expect(opened.res.status).toBe(200);
    return { id, gameId: opened.body.data.game!.id };
  }

  const participantOf = async (gameId: string, name: string) =>
    (await game(booker, gameId)).body.data.players!.find((p) => p.firstName === name)!
      .participantId!;

  beforeEach(async () => {
    club = await seedTenant({});
    court = await seedVenue(club.tenantId, { name: 'Алфа Кортове' });
    booker = await person('booker', 'Иван Петров');
    maria = await person('maria', 'Мария Георгиева');
    petar = await person('petar', 'Петър Иванов');
    elena = await person('elena', 'Елена Димитрова');
    stranger = await person('stranger', 'Стоян Стоянов');
  });

  it('a padel game for four has two halves of two, the booker on A; anybody sees the counts', async () => {
    const { id, gameId } = await padelForFour();
    expect((await bookingGame(id)).body.data.game!.hasSides).toBe(true);

    // A stranger browsing sees the halves' room, never who is on them.
    const seen = (await game(stranger, gameId)).body.data;
    expect(seen.players).toBeNull();
    expect(seen.sides).toEqual({
      A: { taken: 1, free: 1, open: 1 },
      B: { taken: 0, free: 2, open: 2 },
    });

    const mine = (await game(booker, gameId)).body.data.players!;
    expect(mine).toEqual([
      expect.objectContaining({ isBooker: true, side: 'A', participantId: null }),
    ]);
  });

  it('joining with a side puts the player there; without one, on the half with more room', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'A');
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Мария'], B: [] });

    // An old phone build sends no side: the half with more room.
    await join(id, gameId, petar);
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Мария'], B: ['Петър'] });

    // Stored, not only shown.
    const rows = await asAppSuperuser(db, (tx) =>
      tx.bookingParticipant.findMany({
        where: { bookingId: id },
        select: { userId: true, side: true },
      }),
    );
    expect(Object.fromEntries(rows.map((p) => [p.userId, p.side]))).toEqual({
      [maria.userId]: 'A',
      [petar.userId]: 'B',
    });
    const g = await asAppSuperuser(db, (tx) =>
      tx.openGame.findUniqueOrThrow({ where: { id: gameId }, select: { bookerSide: true } }),
    );
    expect(g.bookerSide).toBe('A');
  });

  it('a full half refuses the ask; the other one takes it', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'A');

    const full = await ask(elena, gameId, 'A');
    expect(full.res.status).toBe(409);
    expect(full.body.error.code).toBe('SIDE_FULL');

    const other = await ask(elena, gameId, 'B');
    expect(other.res.status).toBe(201);
    expect(other.body.data.sides).toEqual({
      A: { taken: 2, free: 0, open: 0 },
      B: { taken: 0, free: 2, open: 2 },
    });
  });

  it('asking again with the other half changes the half asked for', async () => {
    const { id, gameId } = await padelForFour();
    expect((await ask(maria, gameId, 'A')).res.status).toBe(201);
    const again = await ask(maria, gameId, 'B');
    expect(again.res.status).toBe(200);
    const row = await asAppSuperuser(db, (tx) =>
      tx.openGameRequest.findFirstOrThrow({
        where: { gameId, userId: maria.userId },
        select: { side: true },
      }),
    );
    expect(row.side).toBe('B');
    // Without a side, it stays as it was.
    expect((await ask(maria, gameId)).res.status).toBe(200);
    await join(id, gameId, petar, 'B');
    await join(id, gameId, elena, 'B');
    // B is full for a new half asked for, even on a waiting request.
    expect((await ask(maria, gameId, 'A')).res.status).toBe(200);
    expect((await ask(maria, gameId, 'B')).body.error.code).toBe('SIDE_FULL');
  });

  it('an odd game: the last place goes to either half, and the halves say so', async () => {
    await asAppSuperuser(db, (tx) =>
      tx.resource.update({ where: { id: court.resourceId }, data: { capacity: 6 } }),
    );
    const id = await book(booker);
    const gameId = (await open(id, 4)).body.data.game!.id;
    await join(id, gameId, maria, 'A');
    await join(id, gameId, petar, 'B');
    await join(id, gameId, elena, 'B');
    const g = (await game(stranger, gameId)).body.data;
    // A game of 5: halves of up to 3, one place left in all.
    expect(g.spotsLeft).toBe(1);
    expect(g.sides).toEqual({
      A: { taken: 2, free: 1, open: 1 },
      B: { taken: 2, free: 1, open: 1 },
    });
  });

  it('a half asked for that filled before the answer: accepted onto the other one', async () => {
    const { id, gameId } = await padelForFour();
    // Both ask for A while it has room for one more.
    expect((await ask(maria, gameId, 'A')).res.status).toBe(201);
    expect((await ask(petar, gameId, 'A')).res.status).toBe(201);
    const requests = (await bookingGame(id)).body.data.requests;
    for (const q of requests) {
      await call(r(acceptRoute), booker, `/me/bookings/${id}/game/requests/${q.id}/accept`, {
        method: 'POST',
        params: { id, requestId: q.id },
      });
    }
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Мария'], B: ['Петър'] });
  });

  it('a player switches while the other half has room, and not once it is full', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'B');

    const switched = await move(maria, gameId, 'A');
    expect(switched.res.status).toBe(200);
    expect(switched.body.data.players!.find((p) => p.isYou)!.side).toBe('A');
    // Moving to the half one is on already changes nothing.
    expect((await move(maria, gameId, 'A')).res.status).toBe(200);

    await join(id, gameId, petar, 'B');
    // A holds Иван and Мария: Петър cannot come over.
    const refused = await move(petar, gameId, 'A');
    expect(refused.res.status).toBe(409);
    expect(refused.body.error.code).toBe('SIDE_FULL');
  });

  it('the booker moves anybody, themselves too; nobody else moves another player', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'A');
    await join(id, gameId, petar, 'B');
    const mariaSeat = await participantOf(gameId, 'Мария');

    const moved = await move(booker, gameId, 'B', mariaSeat);
    expect(moved.res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Иван'], B: ['Мария', 'Петър'] });

    // The booker's own half, without a participant id.
    expect((await move(booker, gameId, 'B')).body.error.code).toBe('SIDE_FULL');
    await move(booker, gameId, 'A', mariaSeat);
    expect((await move(booker, gameId, 'B')).res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Мария'], B: ['Иван', 'Петър'] });

    // A player cannot move another; their own place by id is fine.
    const petarSeat = await participantOf(gameId, 'Петър');
    const notBooker = await move(maria, gameId, 'B', petarSeat);
    expect(notBooker.res.status).toBe(403);
    expect(notBooker.body.error.code).toBe('NOT_BOOKER');
    expect((await move(petar, gameId, 'A', petarSeat)).res.status).toBe(200);

    // Somebody not on the game, and a place that is not on it.
    expect((await move(stranger, gameId, 'A')).body.error.code).toBe('GAME_NOT_FOUND');
    expect((await move(booker, gameId, 'A', 'nope')).body.error.code).toBe('PLAYER_NOT_FOUND');

    const audit = await asAppSuperuser(db, (tx) =>
      tx.auditEntry.count({ where: { tenantId: club.tenantId, action: 'OPEN_GAME_SIDE_CHANGED' } }),
    );
    expect(audit).toBe(4);
  });

  it('a full 2 against 2: the booker swaps two players, themselves too', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'A');
    await join(id, gameId, petar, 'B');
    await join(id, gameId, elena, 'B');
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Мария'], B: ['Петър', 'Елена'] });
    const mariaSeat = await participantOf(gameId, 'Мария');
    const petarSeat = await participantOf(gameId, 'Петър');
    const elenaSeat = await participantOf(gameId, 'Елена');

    // Both halves full: a move cannot, a swap can.
    expect((await move(booker, gameId, 'B', mariaSeat)).body.error.code).toBe('SIDE_FULL');
    const swapped = await move(booker, gameId, 'B', mariaSeat, petarSeat);
    expect(swapped.res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Петър'], B: ['Мария', 'Елена'] });

    // The booker's own seat: they go to B, Елена comes to A.
    expect((await move(booker, gameId, 'B', undefined, elenaSeat)).res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Петър', 'Елена'], B: ['Иван', 'Мария'] });
    // And back, naming the booker's seat with null.
    expect((await move(booker, gameId, 'B', elenaSeat, null)).res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Петър'], B: ['Мария', 'Елена'] });

    // The one named must be on that half; only the booker swaps.
    expect((await move(booker, gameId, 'B', mariaSeat, petarSeat)).res.status).toBe(200);
    expect((await move(booker, gameId, 'A', elenaSeat, mariaSeat)).body.error.code).toBe(
      'NOT_ON_SIDE',
    );
    const mine = await participantOf(gameId, 'Мария');
    expect((await move(maria, gameId, 'B', mine, petarSeat)).body.error.code).toBe('NOT_BOOKER');
  });

  it('a player who came by a link is on the half with more room, and stays there when others move', async () => {
    const { id, gameId } = await padelForFour();
    const link = await createBookingInviteLink({ userId: booker.userId, bookingId: id });
    await acceptBookingInvite({ userId: elena.userId, token: link.token });
    // Put on the half with more room as she came on, and written down then.
    expect(await halves(gameId)).toEqual({ A: ['Иван'], B: ['Елена'] });
    const elenaRow = await asAppSuperuser(db, (tx) =>
      tx.bookingParticipant.findFirstOrThrow({
        where: { bookingId: id, userId: elena.userId },
        select: { side: true },
      }),
    );
    expect(elenaRow.side).toBe('B');

    await join(id, gameId, maria, 'B');
    expect(await halves(gameId)).toEqual({ A: ['Иван'], B: ['Елена', 'Мария'] });
  });

  it('somebody leaving moves nobody else: a link joiner keeps their half', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'B');
    const link = await createBookingInviteLink({ userId: booker.userId, bookingId: id });
    await acceptBookingInvite({ userId: elena.userId, token: link.token });
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Елена'], B: ['Мария'] });

    // Worked out again without Мария, Елена would be on B: she stays on A.
    await leaveBooking({ userId: maria.userId, bookingId: id });
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Елена'], B: [] });
  });

  it('a football lineup and the halves are one: an ask by position, a switch, the host placing', async () => {
    await asAppSuperuser(db, (tx) =>
      tx.resource.update({
        where: { id: court.resourceId },
        data: { sport: 'FOOTBALL', capacity: 10 },
      }),
    );
    const id = await book(booker);
    const gameId = (await open(id, 9)).body.data.game!.id;
    await saveBookingLineup({ userId: booker.userId, bookingId: id, format: 5 });
    const lineup = async () => (await readBookingLineup({ userId: booker.userId, bookingId: id }))!;
    const sideOnPitch = async (userId: string) =>
      (await lineup()).markers.find((m) => m.person?.userId === userId)?.side ?? null;
    const freeOn = async (side: 'A' | 'B') =>
      (await lineup()).markers.find((m) => m.side === side && m.kind === 'OPEN')!.slotId;

    // A position and the other half cannot both be asked for.
    const slotB = await freeOn('B');
    expect((await ask(petar, gameId, 'A', slotB)).body.error.code).toBe('SLOT_OTHER_SIDE');

    // Asked by position: on its half, in the game and on the pitch.
    await join(id, gameId, maria, undefined, slotB);
    expect(await halves(gameId)).toEqual({ A: ['Иван'], B: ['Мария'] });
    expect(await sideOnPitch(maria.userId)).toBe('B');
    const lineupSlot = (await lineup()).markers.find((m) => m.person?.userId === maria.userId)!;
    expect(lineupSlot.slotId).toBe(slotB);

    // She switches: the pitch follows.
    expect((await move(maria, gameId, 'A')).res.status).toBe(200);
    expect(await halves(gameId)).toEqual({ A: ['Иван', 'Мария'], B: [] });
    expect(await sideOnPitch(maria.userId)).toBe('A');

    // The host puts her on a B position: the game follows, and stores it.
    await setLineupSlot({
      userId: booker.userId,
      bookingId: id,
      slotId: await freeOn('B'),
      playerUserId: maria.userId,
    });
    expect(await halves(gameId)).toEqual({ A: ['Иван'], B: ['Мария'] });
    const row = await asAppSuperuser(db, (tx) =>
      tx.bookingParticipant.findFirstOrThrow({
        where: { bookingId: id, userId: maria.userId },
        select: { side: true },
      }),
    );
    expect(row.side).toBe('B');
  });

  it('a singles has no sides: nothing to pick, nothing to move', async () => {
    await asAppSuperuser(db, (tx) =>
      tx.resource.update({ where: { id: court.resourceId }, data: { sport: 'TENNIS' } }),
    );
    const id = await book(booker);
    const opened = await open(id, 1);
    const gameId = opened.body.data.game!.id;
    expect(opened.body.data.game!.hasSides).toBe(false);

    const seen = (await game(booker, gameId)).body.data;
    expect(seen.sides).toBeNull();
    expect(seen.players![0]!.side).toBeNull();

    const picked = await ask(maria, gameId, 'A');
    expect(picked.res.status).toBe(409);
    expect(picked.body.error.code).toBe('NO_SIDES');
    await join(id, gameId, maria);
    expect((await game(maria, gameId)).body.data.players!.map((p) => p.side)).toEqual([null, null]);
    expect((await move(maria, gameId, 'A')).body.error.code).toBe('NO_SIDES');
  });

  it('the result form starts its teams from the halves', async () => {
    const { id, gameId } = await padelForFour();
    await join(id, gameId, maria, 'B');
    await join(id, gameId, petar, 'A');
    await join(id, gameId, elena, 'B');
    // Played.
    await asAppSuperuser(db, (tx) =>
      tx.booking.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          startTs: new Date(Date.now() - 3 * HOUR),
          endTs: new Date(Date.now() - 2 * HOUR),
        },
      }),
    );

    const state = await readBookingResult(maria.userId, id);
    expect(state!.canReport).toBe(true);
    expect(state!.startSides!.map((s) => s.map((p) => p.name))).toEqual([
      ['Иван Петров', 'Петър Иванов'],
      ['Мария Георгиева', 'Елена Димитрова'],
    ]);
    // The club's form starts from them too.
    const desk = await readClubBookingResult(club.tenantId, id);
    expect(desk!.canEnter).toBe(true);
    expect(desk!.startSides!.map((s) => s.map((p) => p.name))).toEqual([
      ['Иван Петров', 'Петър Иванов'],
      ['Мария Георгиева', 'Елена Димитрова'],
    ]);
  });

  describe('P104 backfill', () => {
    const MIGRATION = 'prisma/migrations/20261223120000_p104_open_game_sides/migration.sql';
    const runMigration = () =>
      execFileSync('npx', ['prisma', 'db', 'execute', '--file', MIGRATION], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });

    it('gives the games already open balanced halves by join order; singles untouched; idempotent', async () => {
      // A padel game for four, three already on it, nobody with a side (as
      // before P104): joined Мария, then Петър, then Елена.
      const { id, gameId } = await padelForFour();
      const t0 = Date.now() - 10 * HOUR;
      await asAppSuperuser(db, async (tx) => {
        for (const [i, who] of [maria, petar, elena].entries()) {
          await tx.bookingParticipant.create({
            data: {
              tenantId: club.tenantId,
              bookingId: id,
              userId: who.userId,
              position: 2 + i,
              joinedAt: new Date(t0 + i * HOUR),
            },
          });
        }
      });

      // A tennis singles beside it.
      const tennis = await seedVenue(club.tenantId, { name: 'Бета' });
      await asAppSuperuser(db, (tx) =>
        tx.resource.update({ where: { id: tennis.resourceId }, data: { sport: 'TENNIS' } }),
      );
      const singlesId = await asAppSuperuser(db, async (tx) => {
        const start = new Date(Date.now() + 48 * HOUR);
        const b = await tx.booking.create({
          data: {
            tenantId: club.tenantId,
            resourceId: tennis.resourceId,
            startTs: start,
            endTs: new Date(start.getTime() + HOUR),
            bookedByUserId: booker.userId,
            totalCents: 2400,
            status: 'CONFIRMED',
            idempotencyKey: `k-${Math.random()}`,
          },
        });
        await tx.openGame.create({
          data: { tenantId: club.tenantId, bookingId: b.id, spotsWanted: 1 },
        });
        await tx.bookingParticipant.create({
          data: { tenantId: club.tenantId, bookingId: b.id, userId: stranger.userId, position: 2 },
        });
        return b.id;
      });

      const stored = () =>
        asAppSuperuser(db, async (tx) => ({
          booker: (await tx.openGame.findUniqueOrThrow({ where: { id: gameId } })).bookerSide,
          players: Object.fromEntries(
            (
              await tx.bookingParticipant.findMany({
                where: { bookingId: id },
                select: { userId: true, side: true },
              })
            ).map((p) => [p.userId, p.side]),
          ),
          singles: (
            await tx.bookingParticipant.findMany({
              where: { bookingId: singlesId },
              select: { side: true },
            })
          ).map((p) => p.side),
          singlesBooker: (await tx.openGame.findUniqueOrThrow({ where: { bookingId: singlesId } }))
            .bookerSide,
        }));
      const expected = {
        booker: 'A',
        players: { [maria.userId]: 'B', [petar.userId]: 'A', [elena.userId]: 'B' },
        singles: [null],
        singlesBooker: null,
      };

      runMigration();
      expect(await stored()).toEqual(expected);
      runMigration();
      expect(await stored()).toEqual(expected);
    });
  });
});
