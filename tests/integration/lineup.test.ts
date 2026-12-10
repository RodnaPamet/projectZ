import { NextRequest } from 'next/server';

import { deleteMyAccount } from '@/app-layer/usecases/account-deletion';
import { leaveBooking } from '@/app-layer/usecases/booking-players';
import { getConversation } from '@/app-layer/usecases/messaging';
import { addTeamPlayer, createTeam, updateTeamPlayer } from '@/app-layer/usecases/teams';
import { answerRequest, askToJoin, getBookingGame, openGame } from '@/app-layer/usecases/open-play';
import { GET as gameLineupRoute } from '@/app/api/v1/games/[id]/lineup/route';
import { POST as fromTeamRoute } from '@/app/api/v1/me/bookings/[id]/lineup/from-team/route';
import { GET as lineupRoute, PUT as saveRoute } from '@/app/api/v1/me/bookings/[id]/lineup/route';
import { POST as shareRoute } from '@/app/api/v1/me/bookings/[id]/lineup/share/route';
import { PATCH as slotRoute } from '@/app/api/v1/me/bookings/[id]/lineup/slots/[slotId]/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import { prismaTestClient, seedTenant, seedVenue, type SeededTenant } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * The football lineup (#750, owner 2026-12-10): a size the court holds, both
 * halves, the people on the booking in their places, «?» where a player is
 * still wanted, and a player who asks for a «?» standing there once accepted.
 */
const db = prismaTestClient();
const HOUR = 3_600_000;

interface ApiError {
  error: { code: string };
}
interface Marker {
  slotId: string;
  side: 'A' | 'B';
  index: number;
  code: string;
  kind: 'PLAYER' | 'INVITED' | 'OPEN';
  number: number | null;
  captain: boolean;
  person: { userId: string; name: string | null; isBooker: boolean } | null;
  requests: number | null;
  askedByYou: boolean;
}
interface Lineup {
  format: number;
  formats: number[];
  markers: Marker[];
  open: number;
  canEdit: boolean;
}

async function call<T>(
  route: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>,
  who: TestIdentity | null,
  path: string,
  init: { method?: string; body?: unknown; params?: Record<string, string> } = {},
) {
  const res = await route(
    new NextRequest(`http://localhost:3000/api/v1${path}`, {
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
type AnyRoute = Parameters<typeof call>[0];
const r = (fn: unknown) => fn as AnyRoute;

describe('the football lineup (#750)', () => {
  let club: SeededTenant;
  let court: { resourceId: string };
  let host: TestIdentity;
  let mate: TestIdentity;
  let asker: TestIdentity;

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
  const setCourt = (sport: 'FOOTBALL' | 'FOOTBALL5' | 'TENNIS', capacity: number) =>
    asAppSuperuser(db, (tx) =>
      tx.resource.update({ where: { id: court.resourceId }, data: { sport, capacity } }),
    );
  const book = async () => {
    const start = new Date(Date.now() + 48 * HOUR);
    return asAppSuperuser(db, (tx) =>
      tx.booking.create({
        data: {
          tenantId: club.tenantId,
          resourceId: court.resourceId,
          startTs: start,
          endTs: new Date(start.getTime() + HOUR),
          bookedByUserId: host.userId,
          totalCents: 2400,
          status: 'CONFIRMED',
          idempotencyKey: `k-${Math.random()}`,
        },
        select: { id: true },
      }),
    ).then((b) => b.id);
  };
  const addMate = (bookingId: string, who: TestIdentity, position: number) =>
    asAppSuperuser(db, (tx) =>
      tx.bookingParticipant.create({
        data: { tenantId: club.tenantId, bookingId, userId: who.userId, position },
      }),
    );
  const state = (who: TestIdentity, id: string) =>
    call<{ football: boolean; formats: number[]; lineup: Lineup | null }>(
      r(lineupRoute),
      who,
      `/me/bookings/${id}/lineup`,
      { params: { id } },
    );
  const save = (who: TestIdentity, id: string, body: unknown) =>
    call<Lineup>(r(saveRoute), who, `/me/bookings/${id}/lineup`, {
      method: 'PUT',
      body,
      params: { id },
    });
  const slot = (id: string, slotId: string, body: unknown) =>
    call<Lineup>(r(slotRoute), host, `/me/bookings/${id}/lineup/slots/${slotId}`, {
      method: 'PATCH',
      body,
      params: { id, slotId },
    });

  beforeEach(async () => {
    club = await seedTenant({});
    court = await seedVenue(club.tenantId, { name: 'Стадион' });
    host = await person('host', 'Георги Иванов');
    mate = await person('mate', 'Петър Колев');
    asker = await person('asker', 'Ива Петрова');
  });

  it('only football has a lineup, and only a size the court holds', async () => {
    await setCourt('TENNIS', 4);
    const tennis = await book();
    expect((await state(host, tennis)).body.data).toEqual({
      football: false,
      formats: [],
      lineup: null,
    });
    expect((await save(host, tennis, { format: 5 })).body.error.code).toBe('LINEUP_NOT_FOOTBALL');

    await setCourt('FOOTBALL5', 10);
    const small = await book2();
    expect((await state(host, small)).body.data).toMatchObject({
      football: true,
      formats: [5],
      lineup: null,
    });
    expect((await save(host, small, { format: 8 })).body.error.code).toBe(
      'LINEUP_FORMAT_TOO_LARGE',
    );
    // Somebody else's booking: nothing to see.
    expect((await state(asker, small)).res.status).toBe(404);
  });

  // A second booking on the same court, an hour later.
  let shift = 0;
  async function book2() {
    shift += 2;
    const start = new Date(Date.now() + (48 + shift) * HOUR);
    return asAppSuperuser(db, (tx) =>
      tx.booking.create({
        data: {
          tenantId: club.tenantId,
          resourceId: court.resourceId,
          startTs: start,
          endTs: new Date(start.getTime() + HOUR),
          bookedByUserId: host.userId,
          totalCents: 2400,
          status: 'CONFIRMED',
          idempotencyKey: `k-${Math.random()}`,
        },
        select: { id: true },
      }),
    ).then((b) => b.id);
  }

  it('draws both halves, places the people on the booking, and the host arranges them', async () => {
    await setCourt('FOOTBALL', 22);
    const id = await book();
    await addMate(id, mate, 2);

    const saved = await save(host, id, { format: 11, formationA: '4-3-3', kitA: '#ff0000' });
    expect(saved.res.status).toBe(200);
    const l = saved.body.data;
    expect(l.markers).toHaveLength(22);
    expect(l.markers.filter((m) => m.side === 'A')).toHaveLength(11);
    expect(l.formats).toEqual([5, 8, 11]);
    // The booker and the mate fill the first places; twenty are «?».
    expect(l.markers[0]).toMatchObject({ code: 'GK', kind: 'PLAYER', person: { isBooker: true } });
    expect(l.open).toBe(20);
    expect(l.canEdit).toBe(true);

    // Move the mate to the striker's place, give a number, make them captain.
    const st = l.markers.find((m) => m.side === 'A' && m.code === 'ST')!;
    await slot(id, st.slotId, { userId: mate.userId, number: 9, captain: true });
    const after = (await state(host, id)).body.data.lineup!;
    const there = after.markers.find((m) => m.slotId === st.slotId)!;
    expect(there).toMatchObject({ kind: 'PLAYER', number: 9, captain: true });
    expect(there.person!.userId).toBe(mate.userId);
    // One captain a side: the mark moves.
    const gk = after.markers[0]!;
    const moved = (await slot(id, gk.slotId, { captain: true })).body.data;
    expect(moved.markers.filter((m) => m.side === 'A' && m.captain)).toHaveLength(1);

    // A smaller game keeps the mate as a forward.
    const five = (await save(host, id, { format: 5 })).body.data;
    expect(five.markers).toHaveLength(10);
    const mateNow = five.markers.find((m) => m.person?.userId === mate.userId)!;
    expect(mateNow).toMatchObject({ side: 'A', number: 9, captain: false });
    // The captain's mark went to the goalkeeper above, and stayed with them.
    expect(five.markers.find((m) => m.side === 'A' && m.captain)!.code).toBe('GK');

    // Freeing a place and taking a number off, as a generated client sends them.
    const cleared = (await slot(id, mateNow.slotId, { free: true, number: 0 })).body.data;
    const was = cleared.markers.find((m) => m.slotId === mateNow.slotId)!;
    expect(was.number).toBeNull();
    // Freed, the mate is placed again in the first free position.
    expect(cleared.markers.some((m) => m.person?.userId === mate.userId)).toBe(true);

    // Only somebody on the booking can stand on it.
    const free = five.markers.find((m) => m.kind === 'OPEN')!;
    expect((await slot(id, free.slotId, { userId: asker.userId })).body.error.code).toBe(
      'PLAYER_NOT_FOUND',
    );
  });

  it('in Игри a player asks for a «?» and stands there once accepted; who plays stays private', async () => {
    await setCourt('FOOTBALL', 22);
    const id = await book();
    const l = (await save(host, id, { format: 5 })).body.data;
    const game = await openGame({ userId: host.userId, bookingId: id, spots: 3 });
    const gameId = game.game!.id;

    // Outsiders see which places are taken and free, never who stands there.
    const seen = (
      await call<Lineup>(r(gameLineupRoute), null, `/games/${gameId}/lineup`, {
        params: { id: gameId },
      })
    ).body.data;
    expect(seen.markers.every((m) => m.person === null)).toBe(true);
    expect(seen.markers[0]!.kind).toBe('PLAYER');
    expect(seen.canEdit).toBe(false);

    const wanted = l.markers.find((m) => m.side === 'A' && m.code === 'FWD')!;
    await askToJoin({ userId: asker.userId, gameId, slotId: wanted.slotId });
    const mine = (
      await call<Lineup>(r(gameLineupRoute), asker, `/games/${gameId}/lineup`, {
        params: { id: gameId },
      })
    ).body.data;
    expect(mine.markers.find((m) => m.slotId === wanted.slotId)!.askedByYou).toBe(true);
    const hostSees = (await state(host, id)).body.data.lineup!;
    expect(hostSees.markers.find((m) => m.slotId === wanted.slotId)!.requests).toBe(1);

    // A taken place cannot be asked for.
    await expect(
      askToJoin({ userId: mate.userId, gameId, slotId: l.markers[0]!.slotId }),
    ).rejects.toMatchObject({
      name: 'LineupSlotNotFoundError',
    });

    const req = (await getBookingGame({ userId: host.userId, bookingId: id }))!.requests[0]!;
    await answerRequest({
      userId: host.userId,
      bookingId: id,
      requestId: req.id,
      decision: 'accept',
    });
    const placed = (await state(host, id)).body.data.lineup!.markers.find(
      (m) => m.slotId === wanted.slotId,
    )!;
    expect(placed.kind).toBe('PLAYER');
    expect(placed.person!.userId).toBe(asker.userId);

    // Leaving frees the place; so does deleting the account.
    await leaveBooking({ userId: asker.userId, bookingId: id });
    expect(
      (await state(host, id)).body.data.lineup!.markers.find((m) => m.slotId === wanted.slotId)!
        .kind,
    ).toBe('OPEN');
  });

  it('the host posts the lineup into the game chat, and every member reads it live', async () => {
    await setCourt('FOOTBALL', 22);
    const id = await book();
    const share = () =>
      call<{ conversationId: string; messageId: string }>(
        r(shareRoute),
        host,
        `/me/bookings/${id}/lineup/share`,
        { method: 'POST', params: { id } },
      );
    expect((await share()).body.error.code).toBe('LINEUP_NOT_SET');
    const l = (await save(host, id, { format: 5 })).body.data;
    const game = await openGame({ userId: host.userId, bookingId: id, spots: 3 });
    // No chat until somebody is accepted.
    expect((await share()).body.error.code).toBe('LINEUP_NO_CHAT');

    const wanted = l.markers.find((m) => m.side === 'B' && m.code === 'GK')!;
    await askToJoin({ userId: asker.userId, gameId: game.game!.id, slotId: wanted.slotId });
    const req = (await getBookingGame({ userId: host.userId, bookingId: id }))!.requests[0]!;
    await answerRequest({
      userId: host.userId,
      bookingId: id,
      requestId: req.id,
      decision: 'accept',
    });

    const posted = await share();
    expect(posted.res.status).toBe(201);
    const thread = await getConversation(
      { kind: 'player', userId: asker.userId },
      posted.body.data.conversationId,
    );
    const last = thread.messages.at(-1)!;
    expect(last).toMatchObject({
      id: posted.body.data.messageId,
      mine: false,
      body: 'Съставът за играта, 5×5',
      lineup: { bookingId: id, gameId: game.game!.id },
    });
    // Any other message carries none.
    expect(thread.messages.filter((m) => m.lineup === null)).toHaveLength(
      thread.messages.length - 1,
    );
    // The member reads the lineup it points at: they are on the booking.
    expect(
      (await state(asker, id)).body.data.lineup!.markers.find((m) => m.slotId === wanted.slotId)!
        .person!.userId,
    ).toBe(asker.userId);
  });

  it('starts side A from a saved team: its people on the booking on their places', async () => {
    await setCourt('FOOTBALL', 22);
    const id = await book();
    await addMate(id, mate, 2);
    for (const other of [mate, asker]) {
      await asAppSuperuser(db, (tx) =>
        tx.circleLink.create({
          data: {
            requesterId: host.userId,
            addresseeId: other.userId,
            status: 'ACCEPTED',
            acceptedAt: new Date(),
          },
        }),
      );
    }
    let team = await createTeam({
      userId: host.userId,
      name: 'Червените',
      format: 5,
      formation: '1-2-1',
      kit: '#C8102E',
    });
    team = await addTeamPlayer({
      userId: host.userId,
      teamId: team.id,
      playerUserId: mate.userId,
      index: 4,
    });
    team = await addTeamPlayer({
      userId: host.userId,
      teamId: team.id,
      playerUserId: asker.userId,
      index: 2,
    });
    const mateRow = team.players.find((p) => p.userId === mate.userId)!;
    await updateTeamPlayer({
      userId: host.userId,
      teamId: team.id,
      memberId: mateRow.memberId,
      number: 9,
      captain: true,
    });
    // Somebody not in the team already stands on side A's second midfield
    // place (as an accepted ask would put them): they keep it.
    const other = await person('other', 'Стоян Петков');
    await addMate(id, other, 3);
    const before = (await save(host, id, { format: 5, formationA: '1-2-1' })).body.data;
    const mid2 = before.markers.find((m) => m.side === 'A' && m.index === 3)!;
    await slot(id, mid2.slotId, { userId: other.userId });

    const res = await call<{ lineup: Lineup; notOnBooking: Array<{ userId: string }> }>(
      r(fromTeamRoute),
      host,
      `/me/bookings/${id}/lineup/from-team`,
      { method: 'POST', body: { teamId: team.id }, params: { id } },
    );
    expect(res.res.status).toBe(200);
    const { lineup, notOnBooking } = res.body.data;
    expect(lineup.format).toBe(5);
    const a = lineup.markers.filter((m) => m.side === 'A');
    expect(a.map((m) => m.code)).toEqual(['GK', 'DEF', 'MID', 'MID', 'FWD']);
    expect(a[0]!.person!.userId).toBe(host.userId);
    expect(a[4]).toMatchObject({ kind: 'PLAYER', number: 9, captain: true });
    expect(a[3]!.person!.userId).toBe(other.userId);
    expect(a[4]!.person!.userId).toBe(mate.userId);
    // Not on the booking: their place reads «?», and they are named to invite.
    expect(a[2]!.kind).toBe('OPEN');
    expect(notOnBooking.map((p) => p.userId)).toEqual([asker.userId]);
    // Somebody else's team is not the caller's to use.
    const stranger = await createTeam({ userId: asker.userId, name: 'Чужди', format: 5 });
    expect(
      (
        await call(r(fromTeamRoute), host, `/me/bookings/${id}/lineup/from-team`, {
          method: 'POST',
          body: { teamId: stranger.id },
          params: { id },
        })
      ).body.error.code,
    ).toBe('TEAM_NOT_FOUND');
  });

  it('deleting an account takes the person off every lineup', async () => {
    await setCourt('FOOTBALL', 22);
    const id = await book();
    await addMate(id, mate, 2);
    const l = (await save(host, id, { format: 5 })).body.data;
    const st = l.markers.find((m) => m.code === 'FWD' && m.side === 'A')!;
    await slot(id, st.slotId, { userId: mate.userId });
    // An account with an upcoming booking is not deleted: the mate leaves
    // first, and their assignment is what is left behind.
    await leaveBooking({ userId: mate.userId, bookingId: id });
    const summary = await deleteMyAccount(mate.userId);
    expect(summary.LineupSlot).toBe(1);
    const row = await asAppSuperuser(db, (tx) =>
      tx.lineupSlot.findUniqueOrThrow({ where: { id: st.slotId } }),
    );
    expect(row.userId).toBeNull();
  });
});
