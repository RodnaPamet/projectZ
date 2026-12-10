import { NextRequest } from 'next/server';

import { deleteMyAccount } from '@/app-layer/usecases/account-deletion';
import { listConversations } from '@/app-layer/usecases/messaging';
import { POST as leaveRoute } from '@/app/api/v1/me/teams/[id]/leave/route';
import {
  DELETE as removeRoute,
  PATCH as playerRoute,
} from '@/app/api/v1/me/teams/[id]/players/[memberId]/route';
import { POST as addRoute } from '@/app/api/v1/me/teams/[id]/players/route';
import { GET as teamRoute, PATCH as updateRoute } from '@/app/api/v1/me/teams/[id]/route';
import { GET as listRoute, POST as createRoute } from '@/app/api/v1/me/teams/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import { prismaTestClient, seedTenant, type SeededTenant } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * Saved teams (#751, owner 2026-12-10): the lineup builder in Профил, with
 * players from the owner's close circle or typed names, and a team chat kept
 * equal to the team's people on playerz.
 */
const db = prismaTestClient();

interface ApiError {
  error: { code: string };
}
interface Player {
  memberId: string;
  userId: string | null;
  name: string | null;
  typed: boolean;
  index: number | null;
  code: string | null;
  number: number | null;
  captain: boolean;
  isYou: boolean;
}
interface Team {
  id: string;
  name: string;
  format: number;
  formation: string;
  kit: string;
  positions: Array<{ index: number; code: string; memberId: string | null }>;
  players: Player[];
  canEdit: boolean;
  chatId: string | null;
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

describe('saved teams (#751)', () => {
  let club: SeededTenant;
  let owner: TestIdentity;
  let friend: TestIdentity;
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
  const create = (who: TestIdentity, body: unknown) =>
    call<Team>(r(createRoute), who, '/me/teams', { method: 'POST', body });
  const add = (who: TestIdentity, id: string, body: unknown) =>
    call<Team>(r(addRoute), who, `/me/teams/${id}/players`, {
      method: 'POST',
      body,
      params: { id },
    });
  const change = (who: TestIdentity, id: string, memberId: string, body: unknown) =>
    call<Team>(r(playerRoute), who, `/me/teams/${id}/players/${memberId}`, {
      method: 'PATCH',
      body,
      params: { id, memberId },
    });
  const read = (who: TestIdentity, id: string) =>
    call<Team>(r(teamRoute), who, `/me/teams/${id}`, { params: { id } });
  const chatMembers = (conversationId: string) =>
    asAppSuperuser(db, (tx) =>
      tx.conversationParticipant.findMany({
        where: { conversationId, leftAt: null },
        select: { userId: true },
      }),
    ).then((rows) => rows.map((p) => p.userId).sort());

  beforeEach(async () => {
    club = await seedTenant({});
    owner = await person('owner', 'Георги Иванов');
    friend = await person('friend', 'Петър Колев');
    stranger = await person('stranger', 'Ива Петрова');
    await asAppSuperuser(db, (tx) =>
      tx.circleLink.create({
        data: {
          requesterId: owner.userId,
          addresseeId: friend.userId,
          status: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      }),
    );
  });

  it('makes a team with its owner in goal, and a chat once a friend joins', async () => {
    const made = await create(owner, { name: '  Лъвовете ', format: 8, kit: '#12ab34' });
    expect(made.res.status).toBe(201);
    const team = made.body.data;
    expect(team).toMatchObject({
      name: 'Лъвовете',
      format: 8,
      formation: '3-3-1',
      kit: '#12AB34',
      canEdit: true,
      chatId: null,
    });
    expect(team.players).toEqual([
      expect.objectContaining({ userId: owner.userId, index: 0, code: 'GK', isYou: true }),
    ]);
    expect(team.positions).toHaveLength(8);

    // Only the close circle: a stranger is refused, a friend is placed.
    expect((await add(owner, team.id, { userId: stranger.userId, index: 1 })).body.error.code).toBe(
      'TEAM_PLAYER_NOT_IN_CIRCLE',
    );
    const withFriend = (await add(owner, team.id, { userId: friend.userId, index: 1 })).body.data;
    expect(withFriend.players.find((p) => p.userId === friend.userId)).toMatchObject({
      index: 1,
      code: 'LB',
      name: 'Петър Колев',
    });
    // A typed name for somebody not on playerz sits on the bench.
    const typed = (await add(owner, team.id, { name: 'Чичо Митко' })).body.data;
    expect(typed.players.find((p) => p.typed)).toMatchObject({ name: 'Чичо Митко', index: null });

    // The chat: the owner and the friend, titled with the team's name.
    expect(typed.chatId).not.toBeNull();
    expect(await chatMembers(typed.chatId!)).toEqual([owner.userId, friend.userId].sort());
    const inbox = await listConversations({ kind: 'player', userId: friend.userId });
    expect(inbox.items[0]).toMatchObject({
      kind: 'team',
      counterpart: { kind: 'team', teamId: team.id, name: 'Лъвовете', kit: '#12AB34', members: 2 },
    });

    // A rename follows into the chat's list entry.
    await call<Team>(r(updateRoute), owner, `/me/teams/${team.id}`, {
      method: 'PATCH',
      body: { name: 'Лъвовете 2' },
      params: { id: team.id },
    });
    const again = await listConversations({ kind: 'player', userId: friend.userId });
    expect(again.items[0]!.counterpart).toMatchObject({ kind: 'team', name: 'Лъвовете 2' });
  });

  it('lets players read it, and only the owner change it', async () => {
    const team = (await create(owner, { name: 'Сини', format: 5 })).body.data;
    await add(owner, team.id, { userId: friend.userId, index: 2 });

    const seen = await read(friend, team.id);
    expect(seen.body.data).toMatchObject({ canEdit: false, name: 'Сини' });
    expect((await read(stranger, team.id)).res.status).toBe(404);

    const memberId = seen.body.data.players.find((p) => p.userId === friend.userId)!.memberId;
    expect((await change(friend, team.id, memberId, { captain: true })).res.status).toBe(404);

    const lists = await call<{ items: Array<{ id: string; mine: boolean }> }>(
      r(listRoute),
      friend,
      '/me/teams',
    );
    expect(lists.body.data.items).toEqual([expect.objectContaining({ id: team.id, mine: false })]);
  });

  it('swaps places, keeps one captain, and benches whoever no longer fits', async () => {
    const team = (await create(owner, { name: 'Червени', format: 11 })).body.data;
    let t = (await add(owner, team.id, { userId: friend.userId, index: 9 })).body.data;
    const mine = t.players.find((p) => p.isYou)!.memberId;
    const his = t.players.find((p) => p.userId === friend.userId)!.memberId;

    // The owner moves to the friend's place: they swap.
    t = (await change(owner, team.id, mine, { index: 9 })).body.data;
    expect(t.players.find((p) => p.memberId === mine)!.index).toBe(9);
    expect(t.players.find((p) => p.memberId === his)!.index).toBe(0);

    await change(owner, team.id, mine, { captain: true, number: 10 });
    t = (await change(owner, team.id, his, { captain: true })).body.data;
    expect(t.players.filter((p) => p.captain).map((p) => p.memberId)).toEqual([his]);
    t = (await change(owner, team.id, mine, { number: 0 })).body.data;
    expect(t.players.find((p) => p.memberId === mine)!.number).toBeNull();

    // 11 → 5 a side: index 9 is gone, so the owner goes to the bench.
    t = (
      await call<Team>(r(updateRoute), owner, `/me/teams/${team.id}`, {
        method: 'PATCH',
        body: { format: 5 },
        params: { id: team.id },
      })
    ).body.data;
    expect(t).toMatchObject({ format: 5, formation: '2-2' });
    expect(t.players.find((p) => p.memberId === mine)!.index).toBeNull();
    expect(t.players.find((p) => p.memberId === his)!.index).toBe(0);
  });

  it('takes people out of the chat when they leave or are taken off', async () => {
    const team = (await create(owner, { name: 'Зелени', format: 5 })).body.data;
    const t = (await add(owner, team.id, { userId: friend.userId })).body.data;
    const his = t.players.find((p) => p.userId === friend.userId)!.memberId;
    expect(await chatMembers(t.chatId!)).toHaveLength(2);

    await call<Team>(r(removeRoute), owner, `/me/teams/${team.id}/players/${his}`, {
      method: 'DELETE',
      params: { id: team.id, memberId: his },
    });
    expect(await chatMembers(t.chatId!)).toEqual([owner.userId]);

    await add(owner, team.id, { userId: friend.userId });
    expect(await chatMembers(t.chatId!)).toHaveLength(2);
    const left = await call(r(leaveRoute), friend, `/me/teams/${team.id}/leave`, {
      method: 'POST',
      params: { id: team.id },
    });
    expect(left.res.status).toBe(204);
    expect(await chatMembers(t.chatId!)).toEqual([owner.userId]);
    expect((await read(friend, team.id)).res.status).toBe(404);
  });

  it('a deleted account takes its teams and its places with it', async () => {
    const mineTeam = (await create(owner, { name: 'Мой', format: 5 })).body.data;
    await add(owner, mineTeam.id, { userId: friend.userId });
    await create(friend, { name: 'Негов', format: 5 });

    await deleteMyAccount(owner.userId);
    const left = await asAppSuperuser(db, (tx) =>
      tx.team.findMany({ select: { name: true, _count: { select: { members: true } } } }),
    );
    expect(left).toEqual([{ name: 'Негов', _count: { members: 1 } }]);
  });
});
