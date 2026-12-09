import { NextRequest } from 'next/server';

import { deleteMyAccount } from '@/app-layer/usecases/account-deletion';
import { lapseGameInvitations } from '@/app-layer/usecases/game-invitations';
import {
  GET as participantsRoute,
  POST as addRoute,
} from '@/app/api/v1/me/bookings/[id]/participants/route';
import { DELETE as cancelRoute } from '@/app/api/v1/me/bookings/[id]/invitations/[invitationId]/route';
import { POST as inviteRoute } from '@/app/api/v1/me/bookings/[id]/invitations/route';
import { POST as acceptRoute } from '@/app/api/v1/me/invitations/[id]/accept/route';
import { POST as declineRoute } from '@/app/api/v1/me/invitations/[id]/decline/route';
import { GET as myInvitationsRoute } from '@/app/api/v1/me/invitations/route';
import { POST as circleAcceptRoute } from '@/app/api/v1/me/circle/requests/[id]/accept/route';
import { POST as circleRequestRoute } from '@/app/api/v1/me/circle/requests/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import {
  prismaTestClient,
  seedAccount,
  seedTenant,
  seedVenue,
  type SeededTenant,
} from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * Invitations by name (#742, «Близък кръг» part B, owner 2026-12-06): the
 * place is held until the player answers, accepting puts them in it, a
 * decline frees it and may be followed by another invitation, and nothing
 * waits past the club's cutoff. A real database: the hold is the booking's
 * lock and a partial unique index.
 */
const db = prismaTestClient();
const HOUR = 3_600_000;

interface ApiError {
  error: { code: string };
}
interface Sent {
  invitationId: string;
  state: string;
  position: number | null;
}
interface Participants {
  spotsLeft: number;
  players: Array<{ name: string | null }>;
  invited: Array<{ invitationId: string; name: string | null; position: number }> | null;
}

async function call<T>(
  route: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>,
  who: TestIdentity,
  path: string,
  init: { method?: string; body?: unknown; params?: Record<string, string> } = {},
) {
  const res = await route(
    new NextRequest(`http://localhost:3000/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${who.bearer}`,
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

describe('invitations to a game (#742)', () => {
  let club: SeededTenant;
  let court: { resourceId: string };
  let host: TestIdentity;
  let ana: TestIdentity;
  let boris: TestIdentity;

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

  const book = (startsInHours: number) => {
    const start = new Date(Date.now() + startsInHours * HOUR);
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
  const setCapacity = (capacity: number) =>
    asAppSuperuser(db, (tx) =>
      tx.resource.update({ where: { id: court.resourceId }, data: { capacity } }),
    );

  const invite = (bookingId: string, who: { userId: string }, as: TestIdentity = host) =>
    call<Sent>(r(inviteRoute), as, `/me/bookings/${bookingId}/invitations`, {
      method: 'POST',
      body: { userId: who.userId },
      params: { id: bookingId },
    });
  const answer = (who: TestIdentity, id: string, accept: boolean) =>
    call<{ status: string; bookingId: string }>(
      r(accept ? acceptRoute : declineRoute),
      who,
      `/me/invitations/${id}/${accept ? 'accept' : 'decline'}`,
      { method: 'POST', params: { id } },
    );
  const players = async (bookingId: string) =>
    (
      await call<Participants>(
        r(participantsRoute),
        host,
        `/me/bookings/${bookingId}/participants`,
        {
          params: { id: bookingId },
        },
      )
    ).body.data;
  const mine = async (who: TestIdentity) =>
    (
      await call<Array<{ invitationId: string; venueName: string }>>(
        r(myInvitationsRoute),
        who,
        '/me/invitations',
      )
    ).body.data;
  const bell = (userId: string) =>
    asAppSuperuser(db, (tx) =>
      tx.notification.findMany({
        where: { userId },
        select: { kind: true, title: true, href: true, refType: true, refId: true },
        orderBy: { createdAt: 'asc' },
      }),
    );

  beforeEach(async () => {
    club = await seedTenant({});
    court = await seedVenue(club.tenantId, { name: 'Алфа Кортове' });
    host = await person('host', 'Георги Иванов');
    ana = await person('ana', 'Ана Петрова');
    boris = await person('boris', 'Борис Колев');
  });

  it('holds a place, tells the player, and accepting puts them in it', async () => {
    const bookingId = await book(48);
    const sent = await invite(bookingId, ana);
    expect(sent.res.status).toBe(200);
    expect(sent.body.data).toMatchObject({ state: 'PENDING', position: 2 });
    const id = sent.body.data.invitationId;

    const before = await players(bookingId);
    expect(before.invited).toEqual([
      expect.objectContaining({ invitationId: id, name: 'Ана Петрова', position: 2 }),
    ]);
    expect(before.spotsLeft).toBe(2); // capacity 4: booker, one held, two free

    expect(await bell(ana.userId)).toEqual([
      {
        kind: 'GAME_INVITED',
        title: 'Георги Иванов ви кани да играете',
        href: null,
        refType: 'game_invitation',
        refId: id,
      },
    ]);
    expect((await mine(ana)).map((i) => [i.invitationId, i.venueName])).toEqual([
      [id, 'Алфа Кортове'],
    ]);

    // Inviting again while it waits changes nothing and rings nothing.
    expect((await invite(bookingId, ana)).body.data.invitationId).toBe(id);
    expect(await bell(ana.userId)).toHaveLength(1);

    const yes = await answer(ana, id, true);
    expect(yes.body.data).toEqual({ bookingId, status: 'ACCEPTED' });
    const after = await players(bookingId);
    expect(after.invited).toEqual([]);
    expect(after.players.map((p) => p.name)).toEqual(['Георги Иванов', 'Ана Петрова']);
    const row = await asAppSuperuser(db, (tx) =>
      tx.bookingParticipant.findFirstOrThrow({ where: { bookingId, userId: ana.userId } }),
    );
    expect(row.position).toBe(2);
    expect((await bell(host.userId)).map((n) => n.kind)).toEqual(['BOOKING_PLAYER_JOINED']);
    expect(await mine(ana)).toEqual([]);
    // The same answer again is harmless; the other one is not.
    expect((await answer(ana, id, true)).body.data.status).toBe('ACCEPTED');
    expect((await answer(ana, id, false)).body.error.code).toBe('INVITATION_CLOSED');
  });

  it('nobody else can take a held place', async () => {
    await setCapacity(2);
    const bookingId = await book(48);
    await invite(bookingId, ana);
    // Boris joins the host's circle, so the host may add him at once: no room.
    const asked = await call<{ requestId: string }>(
      r(circleRequestRoute),
      host,
      '/me/circle/requests',
      {
        method: 'POST',
        body: { userId: boris.userId },
      },
    );
    await call(
      r(circleAcceptRoute),
      boris,
      `/me/circle/requests/${asked.body.data.requestId}/accept`,
      {
        method: 'POST',
        params: { id: asked.body.data.requestId },
      },
    );
    const full = await call(r(addRoute), host, `/me/bookings/${bookingId}/participants`, {
      method: 'POST',
      body: { userId: boris.userId },
      params: { id: bookingId },
    });
    expect(full.res.status).toBe(409);
    expect(full.body.error.code).toBe('BOOKING_FULL');
    expect((await invite(bookingId, boris)).body.error.code).toBe('BOOKING_FULL');
    expect((await players(bookingId)).spotsLeft).toBe(0);
  });

  it('a decline frees the place, and the host may invite again', async () => {
    const bookingId = await book(48);
    const id = (await invite(bookingId, ana)).body.data.invitationId;
    expect((await answer(ana, id, false)).body.data.status).toBe('DECLINED');
    expect((await players(bookingId)).invited).toEqual([]);
    expect((await players(bookingId)).spotsLeft).toBe(3);

    const again = await invite(bookingId, ana);
    expect(again.body.data).toMatchObject({ invitationId: id, state: 'PENDING' });
    expect((await bell(ana.userId)).map((n) => n.kind)).toEqual(['GAME_INVITED', 'GAME_INVITED']);
  });

  it('the host takes it back: the place is free and the player cannot accept', async () => {
    const bookingId = await book(48);
    const id = (await invite(bookingId, ana)).body.data.invitationId;
    const back = await call(r(cancelRoute), host, `/me/bookings/${bookingId}/invitations/${id}`, {
      method: 'DELETE',
      params: { id: bookingId, invitationId: id },
    });
    expect(back.res.status).toBe(200);
    expect((await players(bookingId)).invited).toEqual([]);
    const late = await answer(ana, id, true);
    expect(late.res.status).toBe(409);
    expect(late.body.error.code).toBe('INVITATION_CLOSED');
    expect(await mine(ana)).toEqual([]);
  });

  it('nothing waits into the last hour: no new invitation, and an old one lets go', async () => {
    // Inside the club's 24-hour cutoff but hours away: inviting is open (owner 2026-12-09).
    const today = await book(5);
    expect((await invite(today, ana)).body.data.state).toBe('PENDING');
    await asAppSuperuser(db, (tx) => tx.booking.delete({ where: { id: today } }));
    const soon = await book(0.5); // within the last hour
    expect((await invite(soon, ana)).body.error.code).toBe('INVITATION_TOO_LATE');
    await asAppSuperuser(db, (tx) => tx.booking.delete({ where: { id: soon } }));

    const bookingId = await book(48);
    const id = (await invite(bookingId, ana)).body.data.invitationId;
    // The game moves into its last hour: the place is free at once.
    await asAppSuperuser(db, (tx) =>
      tx.booking.update({
        where: { id: bookingId },
        data: {
          startTs: new Date(Date.now() + 0.5 * HOUR),
          endTs: new Date(Date.now() + 1.5 * HOUR),
        },
      }),
    );
    expect((await players(bookingId)).invited).toEqual([]);
    expect(await mine(ana)).toEqual([]);
    expect((await answer(ana, id, true)).body.error.code).toBe('INVITATION_CLOSED');
    expect(await lapseGameInvitations()).toEqual({ lapsed: 1 });
    const row = await asAppSuperuser(db, (tx) =>
      tx.gameInvitation.findUniqueOrThrow({ where: { id } }),
    );
    expect(row).toMatchObject({ status: 'LAPSED', position: null });
  });

  it('who cannot be invited, and who cannot invite', async () => {
    const bookingId = await book(48);
    const desk = { userId: await seedAccount('CLUB', db) };
    await asAppSuperuser(db, (tx) =>
      tx.userBlock.create({ data: { blockerId: boris.userId, blockedId: host.userId } }),
    );
    for (const who of [desk, boris, host, { userId: 'nobody' }]) {
      const refused = await invite(bookingId, who);
      expect(refused.res.status).toBe(404);
      expect(refused.body.error.code).toBe('PLAYER_NOT_FOUND');
    }
    // Only the booker invites.
    expect((await invite(bookingId, boris, ana)).res.status).toBe(404);
    // Somebody else's invitation is not found.
    const id = (await invite(bookingId, ana)).body.data.invitationId;
    expect((await answer(boris, id, true)).body.error.code).toBe('INVITATION_NOT_FOUND');
  });

  it('the database keeps one held place per invitation', async () => {
    const bookingId = await book(48);
    await invite(bookingId, ana);
    await expect(
      asAppSuperuser(db, (tx) =>
        tx.gameInvitation.create({
          data: {
            tenantId: club.tenantId,
            bookingId,
            inviterId: host.userId,
            inviteeId: boris.userId,
            position: 2,
          },
        }),
      ),
    ).rejects.toThrow();
    // A waiting invitation holds a place; an answered one holds none.
    await expect(
      asAppSuperuser(db, (tx) =>
        tx.gameInvitation.create({
          data: {
            tenantId: club.tenantId,
            bookingId,
            inviterId: host.userId,
            inviteeId: boris.userId,
            status: 'DECLINED',
            position: 3,
          },
        }),
      ),
    ).rejects.toThrow();
  });

  it('deleting the invited account deletes the invitation and frees the place', async () => {
    const bookingId = await book(48);
    await invite(bookingId, ana);
    const summary = await deleteMyAccount(ana.userId);
    expect(summary.GameInvitation).toBe(1);
    expect((await players(bookingId)).spotsLeft).toBe(3);
  });
});
