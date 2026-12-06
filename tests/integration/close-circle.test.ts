import { NextRequest } from 'next/server';

import { deleteMyAccount } from '@/app-layer/usecases/account-deletion';
import { exportMyData } from '@/app-layer/usecases/data-export';

import { POST as addRoute } from '@/app/api/v1/me/bookings/[id]/participants/route';
import { DELETE as removeMemberRoute } from '@/app/api/v1/me/circle/members/[userId]/route';
import { POST as acceptRoute } from '@/app/api/v1/me/circle/requests/[id]/accept/route';
import { DELETE as endRoute } from '@/app/api/v1/me/circle/requests/[id]/route';
import { POST as requestRoute } from '@/app/api/v1/me/circle/requests/route';
import { GET as circleRoute } from '@/app/api/v1/me/circle/route';
import { GET as cardRoute } from '@/app/api/v1/players/[id]/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import {
  prismaTestClient,
  seedAccount,
  seedTenant,
  seedVenue,
  type SeededTenant,
} from '../helpers/db';
import { asAppSuperuser, asAppUserAs } from '../helpers/rls';

/**
 * «Близък кръг» (P96, owner 2026-12-06): a request the other accepts, one row
 * per pair, nobody who cannot be asked, and a member goes on a booking at
 * once. A real database, because the rules are RLS and unique indexes.
 */
const db = prismaTestClient();
const HOUR = 3_600_000;

interface ApiError {
  error: { code: string };
}
interface State {
  state: 'NONE' | 'MEMBER' | 'REQUESTED' | 'INCOMING';
  requestId?: string;
}
interface Person {
  userId: string;
  name: string | null;
}
interface Circle {
  members: Array<Person & { since: string }>;
  incoming: Array<Person & { requestId: string }>;
  outgoing: Array<Person & { requestId: string }>;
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

describe('close circle (P96)', () => {
  let club: SeededTenant;
  let ana: TestIdentity;
  let boris: TestIdentity;
  let cveta: TestIdentity;

  const person = async (
    label: string,
    name: string,
    accountKind: 'PLAYER' | 'COACH' = 'PLAYER',
  ) => {
    const id = await seedPlayer(db, club.tenantId, label);
    await asAppSuperuser(db, (tx) =>
      tx.user.update({ where: { id }, data: { name, accountKind } }),
    );
    return signInAs(db, {
      userId: id,
      memberships: [{ tenantId: club.tenantId, tenantSlug: club.tenantSlug, role: 'PLAYER' }],
    });
  };

  const ask = (who: TestIdentity, other: { userId: string }) =>
    call<State>(r(requestRoute), who, '/me/circle/requests', {
      method: 'POST',
      body: { userId: other.userId },
    });
  const accept = (who: TestIdentity, id: string) =>
    call<State>(r(acceptRoute), who, `/me/circle/requests/${id}/accept`, {
      method: 'POST',
      params: { id },
    });
  const end = (who: TestIdentity, id: string) =>
    call<{ ended: boolean }>(r(endRoute), who, `/me/circle/requests/${id}`, {
      method: 'DELETE',
      params: { id },
    });
  const circle = async (who: TestIdentity) =>
    (await call<Circle>(r(circleRoute), who, '/me/circle')).body.data;
  const card = async (who: TestIdentity, other: TestIdentity) =>
    (
      await call<{ circle: State }>(r(cardRoute), who, `/players/${other.userId}`, {
        params: { id: other.userId },
      })
    ).body.data.circle;
  const bell = (userId: string) =>
    asAppSuperuser(db, (tx) =>
      tx.notification.findMany({
        where: { userId },
        select: { kind: true, title: true, refType: true, refId: true },
      }),
    );

  beforeEach(async () => {
    club = await seedTenant({});
    ana = await person('ana', 'Ана Петрова');
    boris = await person('boris', 'Борис Иванов');
    cveta = await person('cveta', 'Цвета Георгиева');
  });

  it('a request waits for the other, who accepts it: both are told', async () => {
    const asked = await ask(ana, boris);
    expect(asked.res.status).toBe(200);
    expect(asked.body.data.state).toBe('REQUESTED');
    const requestId = asked.body.data.requestId!;

    expect((await circle(ana)).outgoing).toEqual([
      expect.objectContaining({ requestId, userId: boris.userId, name: 'Борис Иванов' }),
    ]);
    expect((await circle(boris)).incoming).toEqual([
      expect.objectContaining({ requestId, userId: ana.userId, name: 'Ана Петрова' }),
    ]);
    expect(await card(boris, ana)).toEqual({ state: 'INCOMING', requestId });
    expect(await bell(boris.userId)).toEqual([
      {
        kind: 'CIRCLE_REQUESTED',
        title: 'Ана Петрова ви кани в близкия си кръг',
        refType: 'circle',
        refId: requestId,
      },
    ]);

    // Asking again changes nothing and tells nobody twice.
    expect((await ask(ana, boris)).body.data).toEqual({ state: 'REQUESTED', requestId });
    expect(await bell(boris.userId)).toHaveLength(1);

    const accepted = await accept(boris, requestId);
    expect(accepted.body.data).toEqual({ state: 'MEMBER' });
    expect((await circle(ana)).members.map((m) => m.userId)).toEqual([boris.userId]);
    expect((await circle(boris)).members.map((m) => m.userId)).toEqual([ana.userId]);
    expect(await card(ana, boris)).toEqual({ state: 'MEMBER' });
    expect((await bell(ana.userId)).map((n) => n.kind)).toEqual(['CIRCLE_ACCEPTED']);

    // Accepting again is harmless, and says nothing new.
    expect((await accept(boris, requestId)).body.data).toEqual({ state: 'MEMBER' });
    expect(await bell(ana.userId)).toHaveLength(1);
  });

  it('asking somebody whose request waits accepts theirs: one row per pair', async () => {
    const asked = await ask(ana, boris);
    expect((await ask(boris, ana)).body.data).toEqual({ state: 'MEMBER' });
    const rows = await asAppSuperuser(db, (tx) => tx.circleLink.findMany());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: asked.body.data.requestId, status: 'ACCEPTED' });
  });

  it('only the person asked accepts, and nobody else sees the request', async () => {
    const { requestId } = (await ask(ana, boris)).body.data;
    for (const who of [ana, cveta]) {
      const refused = await accept(who, requestId!);
      expect(refused.res.status).toBe(404);
      expect(refused.body.error.code).toBe('CIRCLE_REQUEST_NOT_FOUND');
    }
    expect(await circle(cveta)).toEqual({ members: [], incoming: [], outgoing: [] });
    // Under RLS, a third person reads no row and ends none.
    await end(cveta, requestId!);
    expect(await asAppUserAs(db, club.tenantId, cveta.userId, (tx) => tx.circleLink.count())).toBe(
      0,
    );
    expect(await asAppSuperuser(db, (tx) => tx.circleLink.count())).toBe(1);
  });

  it('declining and cancelling end a request, and it may be sent again', async () => {
    const first = (await ask(ana, boris)).body.data.requestId!;
    await end(boris, first);
    expect((await circle(ana)).outgoing).toEqual([]);
    expect(await card(ana, boris)).toEqual({ state: 'NONE' });

    const second = (await ask(ana, boris)).body.data.requestId!;
    expect(second).not.toBe(first);
    await end(ana, second);
    expect((await circle(boris)).incoming).toEqual([]);
  });

  it('either may remove a member, both ways', async () => {
    const { requestId } = (await ask(ana, boris)).body.data;
    await accept(boris, requestId!);
    const removed = await call<{ removed: boolean }>(
      r(removeMemberRoute),
      ana,
      `/me/circle/members/${boris.userId}`,
      { method: 'DELETE', params: { userId: boris.userId } },
    );
    expect(removed.body.data).toEqual({ removed: true });
    expect((await circle(ana)).members).toEqual([]);
    expect((await circle(boris)).members).toEqual([]);
  });

  it('nobody who cannot be asked: the same 404 as an unknown id', async () => {
    const desk = { userId: await seedAccount('CLUB', db) };
    const gone = await person('gone', 'Изтрит');
    await asAppSuperuser(db, (tx) =>
      tx.user.update({
        where: { id: gone.userId },
        // A deleted account is scrubbed (P52's CHECK).
        data: {
          deletedAt: new Date(),
          email: `deleted-${gone.userId}@deleted.playerz.invalid`,
          name: null,
        },
      }),
    );
    await asAppSuperuser(db, (tx) =>
      tx.userBlock.create({ data: { blockerId: cveta.userId, blockedId: ana.userId } }),
    );
    for (const other of [ana, desk, gone, cveta, { userId: 'nobody' }]) {
      const refused = await ask(ana, other);
      expect(refused.res.status).toBe(404);
      expect(refused.body.error.code).toBe('PLAYER_NOT_FOUND');
    }
    expect(await asAppSuperuser(db, (tx) => tx.circleLink.count())).toBe(0);
    // A coach plays too.
    const coach = await person('coach', 'Треньор', 'COACH');
    expect((await ask(ana, coach)).body.data.state).toBe('REQUESTED');
  });

  it('the database refuses a second row for a pair, and a row to oneself', async () => {
    await asAppSuperuser(db, (tx) =>
      tx.circleLink.create({ data: { requesterId: ana.userId, addresseeId: boris.userId } }),
    );
    await expect(
      asAppSuperuser(db, (tx) =>
        tx.circleLink.create({ data: { requesterId: boris.userId, addresseeId: ana.userId } }),
      ),
    ).rejects.toThrow();
    await expect(
      asAppSuperuser(db, (tx) =>
        tx.circleLink.create({ data: { requesterId: ana.userId, addresseeId: ana.userId } }),
      ),
    ).rejects.toThrow();
    // A request may not be written already accepted, nor accepted by the asker.
    await expect(
      asAppUserAs(db, club.tenantId, cveta.userId, (tx) =>
        tx.circleLink.create({
          data: {
            requesterId: cveta.userId,
            addresseeId: ana.userId,
            status: 'ACCEPTED',
            acceptedAt: new Date(),
          },
        }),
      ),
    ).rejects.toThrow();
    const updated = await asAppUserAs(db, club.tenantId, ana.userId, (tx) =>
      tx.circleLink.updateMany({ data: { status: 'ACCEPTED', acceptedAt: new Date() } }),
    );
    expect(updated.count).toBe(0);
  });

  it('the export lists the circle both ways; deleting an account ends its links', async () => {
    const toBoris = (await ask(ana, boris)).body.data.requestId!;
    await accept(boris, toBoris);
    await ask(cveta, ana);
    await ask(ana, await person('dimo', 'Димо Колев'));

    const mine = (await exportMyData(ana.userId))!.closeCircle;
    expect(mine.members).toEqual([{ name: 'Борис Иванов', since: expect.any(String) }]);
    expect(mine.requestsReceived).toEqual([{ from: 'Цвета Георгиева', at: expect.any(String) }]);
    expect(mine.requestsSent).toEqual([{ to: 'Димо Колев', at: expect.any(String) }]);

    const summary = await deleteMyAccount(ana.userId);
    expect(summary.CircleLink).toBe(3);
    expect(await asAppSuperuser(db, (tx) => tx.circleLink.count())).toBe(0);
    expect((await circle(boris)).members).toEqual([]);
  });

  it('a member goes on a booking at once; a stranger does not', async () => {
    const court = await seedVenue(club.tenantId, { name: 'Алфа Кортове' });
    const start = new Date(Date.now() + 48 * HOUR);
    const bookingId = await asAppSuperuser(db, (tx) =>
      tx.booking.create({
        data: {
          tenantId: club.tenantId,
          resourceId: court.resourceId,
          startTs: start,
          endTs: new Date(start.getTime() + HOUR),
          bookedByUserId: ana.userId,
          totalCents: 2400,
          status: 'CONFIRMED',
          idempotencyKey: `k-${Math.random()}`,
        },
        select: { id: true },
      }),
    ).then((b) => b.id);
    const add = (other: TestIdentity) =>
      call<unknown>(r(addRoute), ana, `/me/bookings/${bookingId}/participants`, {
        method: 'POST',
        body: { userId: other.userId },
        params: { id: bookingId },
      });

    const before = await add(boris);
    expect(before.res.status).toBe(404);
    expect(before.body.error.code).toBe('PLAYER_NOT_FOUND');

    const { requestId } = (await ask(ana, boris)).body.data;
    // A request still waiting is not enough.
    expect((await add(boris)).res.status).toBe(404);
    await accept(boris, requestId!);
    expect((await add(boris)).res.status).toBe(201);
    expect((await add(cveta)).res.status).toBe(404);
  });
});
