import { NextRequest } from 'next/server';

import { GET } from '@/app/api/v1/config/route';

import { seedPlayer, signInAs, type TestIdentity } from '../helpers/auth';
import { prismaTestClient, seedTenant, type SeededTenant } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * The `assistant` flag in GET /api/v1/config (#708), against a real database:
 * the phone shows the «Асистент» launcher on it instead of probing GET
 * /me/assistant-memory, so it must say exactly what POST /assistant/stream
 * would — the feature on AND a playing account — and never leak one caller's
 * answer to another through a cache.
 */
const db = prismaTestClient();

const get = async (who: TestIdentity | null) => {
  const res = await GET(
    new NextRequest('http://localhost:3000/api/v1/config', {
      headers: who ? { authorization: `Bearer ${who.bearer}` } : {},
    }),
    { params: Promise.resolve({}) },
  );
  return {
    res,
    body: (await res.json()) as { data: { assistant: boolean; modules: Record<string, boolean> } },
  };
};

describe('GET /api/v1/config: the assistant flag (#708)', () => {
  const env = { ...process.env };
  let club: SeededTenant;
  let player: TestIdentity;

  beforeEach(async () => {
    process.env.ASSISTANT_ENABLED = '1';
    club = await seedTenant({});
    const id = await seedPlayer(db, club.tenantId, 'cfg');
    player = await signInAs(db, {
      userId: id,
      memberships: [{ tenantId: club.tenantId, tenantSlug: club.tenantSlug, role: 'PLAYER' }],
    });
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it('signed out: false even with the assistant on, beside the module switches', async () => {
    const { res, body } = await get(null);
    expect(res.status).toBe(200);
    expect(body.data.assistant).toBe(false);
    expect(Object.keys(body.data.modules).sort()).toEqual([
      'coaches',
      'messaging',
      'openPlay',
      'ranking',
    ]);
  });

  it('a player, with the assistant on: true, and the answer is never cached', async () => {
    const { res, body } = await get(player);
    expect(res.status).toBe(200);
    expect(body.data.assistant).toBe(true);
    // Per caller: no shared cache may keep it, and no private one either, so
    // a switch shows on the next call.
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('a player, with the assistant off: false', async () => {
    process.env.ASSISTANT_ENABLED = '0';
    expect((await get(player)).body.data.assistant).toBe(false);
  });

  it('a club account, with the assistant on: false, as the stream answers ASSISTANT_PLAYERS_ONLY', async () => {
    const clubUser = await asAppSuperuser(db, (tx) =>
      tx.user.create({
        data: {
          email: `cfg-club-${Math.random().toString(36).slice(2, 10)}@playerz.test`,
          name: 'Клуб',
          passwordHash: null,
          accountKind: 'CLUB',
        },
        select: { id: true },
      }),
    );
    const owner = await signInAs(db, { userId: clubUser.id, memberships: [] });
    expect((await get(owner)).body.data.assistant).toBe(false);
    // The player beside it is unaffected: the flag is the caller's own.
    expect((await get(player)).body.data.assistant).toBe(true);
  });

  it('a coach account, with the assistant on: true, as a coach plays too', async () => {
    const coachUser = await asAppSuperuser(db, (tx) =>
      tx.user.create({
        data: {
          email: `cfg-coach-${Math.random().toString(36).slice(2, 10)}@playerz.test`,
          name: 'Треньор',
          passwordHash: null,
          accountKind: 'COACH',
        },
        select: { id: true },
      }),
    );
    const coach = await signInAs(db, { userId: coachUser.id, memberships: [] });
    expect((await get(coach)).body.data.assistant).toBe(true);
  });

  it('a revoked bearer: signed out, so 200 and false, never a 401', async () => {
    expect((await get(player)).body.data.assistant).toBe(true);
    // The token still decrypts; `checkSession` is what says no, as after
    // "sign out everywhere".
    await asAppSuperuser(db, (tx) =>
      tx.user.update({ where: { id: player.userId }, data: { sessionVersion: { increment: 1 } } }),
    );
    const { res, body } = await get(player);
    expect(res.status).toBe(200);
    expect(body.data.assistant).toBe(false);
  });
});
