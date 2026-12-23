import { readFileSync } from 'node:fs';

import {
  fillSides,
  gameSize,
  halfLimit,
  playsInSides,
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
      hasBooker: true,
      bookerSide: null,
      participants: [
        { id: 'late', side: null, joinedAt: at(12), position: 2 },
        { id: 'early', side: null, joinedAt: at(10), position: 3 },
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
        hasBooker: true,
        bookerSide: null,
        participants: [],
      }),
    ).toBeNull();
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
