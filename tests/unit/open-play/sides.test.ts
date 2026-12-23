import { readFileSync } from 'node:fs';

import {
  fillSides,
  gameSize,
  halfLimit,
  heldInvitations,
  playsInSides,
  resolveGame,
  resolveSides,
  sideForJoiner,
} from '@/lib/open-play/sides';
import { allSports, supportsCapability } from '@/lib/sports/registry';

/**
 * The rules of an open game's halves (#796): which games have them, how many
 * a half holds, and where a player nobody placed stands.
 */
describe('the halves of an open game (#796)', () => {
  it('a team or pairs sport, for four or more; never a one-against-one sport', () => {
    expect(playsInSides('PADEL', 4)).toBe(true);
    expect(playsInSides('FOOTBALL', 10)).toBe(true);
    // A tennis booker looking for one more wants a singles.
    expect(playsInSides('TENNIS', 2)).toBe(false);
    expect(playsInSides('TENNIS', 3)).toBe(false);
    expect(playsInSides('TENNIS', 4)).toBe(true);
    expect(playsInSides('SQUASH', 4)).toBe(false);
    expect(playsInSides('KARTING', 10)).toBe(false);
  });

  it('a half holds half the game, rounded up', () => {
    expect(halfLimit(4)).toBe(2);
    expect(halfLimit(10)).toBe(5);
    expect(halfLimit(5)).toBe(3);
    expect(gameSize({ players: 2, held: 1, spotsLeft: 1 })).toBe(4);
  });

  it('a missing side goes to the half with more room, in order, A on a tie', () => {
    expect(fillSides([null, null, null, null])).toEqual(['A', 'B', 'A', 'B']);
    expect(fillSides(['B', null, 'B', null])).toEqual(['B', 'A', 'B', 'A']);
    // A stored side is kept even past a half's size.
    expect(fillSides(['A', 'A', 'A', null])).toEqual(['A', 'A', 'A', 'B']);
  });

  it('a joiner gets the half they asked for while it has room', () => {
    expect(sideForJoiner(['A'], 2, 'A')).toBe('A');
    expect(sideForJoiner(['A', 'A'], 2, 'A')).toBe('B');
    expect(sideForJoiner(['A'], 2, null)).toBe('B');
    expect(sideForJoiner(['A', 'B'], 2, null)).toBe('A');
  });

  it('resolves the booker first, then by when people joined', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 23, h));
    const sides = resolveSides({
      sport: 'PADEL',
      size: 4,
      bookerId: 'booker',
      bookerSide: null,
      participants: [
        { id: 'late', userId: 'u_late', side: null, joinedAt: at(12), position: 2 },
        { id: 'early', userId: 'u_early', side: null, joinedAt: at(10), position: 3 },
      ],
    })!;
    expect(sides.booker).toBe('A');
    expect(sides.players.map((p) => [p.seat.id, p.side])).toEqual([
      ['early', 'B'],
      ['late', 'A'],
    ]);
    expect(sides.count).toEqual({ A: 2, B: 1 });
    expect(
      resolveSides({
        sport: 'TENNIS',
        size: 2,
        bookerId: 'booker',
        bookerSide: null,
        participants: [],
      }),
    ).toBeNull();
  });

  it('a lineup: a position the host gave is that half; the rest fill their own half first', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 23, h));
    const slot = (side: 'A' | 'B', index: number, userId: string | null = null) => ({
      id: `${side}${index}`,
      side,
      index,
      userId,
    });
    // Football 2 a side, a game of 4: the booker, and three who joined.
    const people = [
      { id: 'p1', userId: 'u1', side: 'B' as const, joinedAt: at(10), position: 1 },
      { id: 'p2', userId: 'u2', side: null, joinedAt: at(11), position: 2 },
      { id: 'p3', userId: 'u3', side: 'A' as const, joinedAt: at(12), position: 3 },
    ];
    const { sides, drawn } = resolveGame({
      sport: 'FOOTBALL',
      size: 4,
      bookerId: 'bk',
      bookerSide: null,
      participants: people,
      // The host put u3 on B, whatever was stored.
      lineup: {
        slots: [slot('A', 0), slot('A', 1), slot('B', 0, 'u3'), slot('B', 1)],
        invited: [],
      },
    });
    // u3 is on B (the host's word, over the A stored); u1 stays on B, where
    // they stored; the booker and u2 fill A.
    expect(sides!.booker).toBe('A');
    expect(sides!.players.map((p) => [p.seat.id, p.side])).toEqual([
      ['p1', 'B'],
      ['p2', 'A'],
      ['p3', 'B'],
    ]);
    // The pitch shows the same halves.
    const on = (id: string) => drawn!.get(id)?.userId;
    expect([on('A0'), on('A1')].sort()).toEqual(['bk', 'u2']);
    expect([on('B0'), on('B1')].sort()).toEqual(['u1', 'u3']);
  });

  it('a lineup whose half is full draws the player on the other, and that is their half', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 23, h));
    const { sides, drawn } = resolveGame({
      sport: 'FOOTBALL',
      size: 4,
      bookerId: 'bk',
      bookerSide: 'A',
      participants: [{ id: 'p1', userId: 'u1', side: 'A' as const, joinedAt: at(10), position: 1 }],
      // One position a side, the booker's on A.
      lineup: {
        slots: [
          { id: 'A0', side: 'A', index: 0, userId: 'bk' },
          { id: 'B0', side: 'B', index: 0, userId: null },
        ],
        invited: [],
      },
    });
    expect(drawn!.get('B0')?.userId).toBe('u1');
    expect(sides!.players[0]!.side).toBe('B');
  });

  it('held places count only with a position, and only until an hour before', () => {
    const start = new Date(Date.UTC(2026, 11, 24, 18));
    const pending = [{ position: 2 }, { position: null }];
    expect(heldInvitations(pending, start, new Date(start.getTime() - 2 * 3_600_000))).toEqual([
      { position: 2 },
    ]);
    expect(heldInvitations(pending, start, new Date(start.getTime() - 30 * 60_000))).toEqual([]);
  });

  it('P104 backfills the sports the registry plays in teams, no more and no fewer', () => {
    const sql = readFileSync(
      'prisma/migrations/20261223120000_p104_open_game_sides/migration.sql',
      'utf8',
    );
    const list = /r\.sport IN \(([^)]*)\)/.exec(sql)?.[1] ?? '';
    const named = [...list.matchAll(/'([A-Z_0-9]+)'/g)].map((m) => m[1]).sort();
    const teams = allSports()
      .filter((s) => supportsCapability(s.key, 'teams'))
      .map((s) => s.key)
      .sort();
    expect(named).toEqual(teams);
  });
});
