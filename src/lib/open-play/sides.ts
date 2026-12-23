import type { SportType } from '@prisma/client';

import { supportsCapability } from '@/lib/sports/registry';

/**
 * THE TWO HALVES OF AN OPEN GAME (#796, owner 2026-12-23).
 *
 * In a game of a sport played in teams or pairs, each player is on one half:
 * they pick it when they ask to join, switch while the other half has room,
 * and the booker moves anybody to balance the teams. The halves are the
 * lineup's (#750): `A` and `B`, «Отбор А» and «Отбор Б».
 *
 * ═══ WHICH GAMES HAVE SIDES ═══
 *
 * The registry says which sports are played in teams: `perSide` above one
 * (`supportsCapability(sport, 'teams')`): padel, tennis, badminton, football,
 * volleyball, and so on. Squash and chess are one against one, karting and
 * running have no sides at all. No sport is named here.
 *
 * A sport that CAN be played in pairs is not always played in pairs: a tennis
 * booker looking for one more player wants a singles. So the GAME decides,
 * by its size: the players it takes when full (the booker, everybody on it,
 * the places invitations hold, and the spots still wanted). Four or more is
 * two a side at least, and has sides; two or three is a singles (or a game of
 * three, which has no fixed halves), and has none. A size that changes (the
 * booker asks for fewer) can take the sides away; the halves stored stay, and
 * come back if the game grows again.
 *
 * ═══ HOW MANY A HALF HOLDS ═══
 *
 * Half the game, rounded UP: a game of 10 is 5 and 5, a game of 5 is 3 and 2,
 * either way round. Rounding up on both halves lets an odd game go either way
 * (nobody has to be told which half is the short one) while the size itself
 * still caps the total, so a half never takes the place of somebody the other
 * half is waiting for.
 *
 * ═══ A SIDE NOBODY PICKED ═══
 *
 * Players come on by every path a booking has (a link, an invitation, the
 * booker adding a friend, open play), and an old phone build asks without a
 * side. A player with no side stored is on the half with more room when they
 * are read, in the order people joined, the booker first, and on a tie side
 * A. That is deterministic: the next read fills them the same way, and the
 * next write of anybody's side writes them all down
 * (`src/app-layer/usecases/open-play-sides.ts`).
 */

export type GameSide = 'A' | 'B';
export const GAME_SIDES: readonly GameSide[] = ['A', 'B'];

/** Two a side at least: a smaller game is a singles, with nothing to choose. */
export const SIDED_GAME_MIN_PLAYERS = 4;

export function isGameSide(value: unknown): value is GameSide {
  return value === 'A' || value === 'B';
}

export function otherSide(side: GameSide): GameSide {
  return side === 'A' ? 'B' : 'A';
}

/** The players a game takes when full, the booker included. */
export function gameSize(input: {
  /** The booker, and everybody on the booking. */
  players: number;
  /** Places waiting invitations hold (#742). */
  held: number;
  spotsLeft: number;
}): number {
  return input.players + input.held + input.spotsLeft;
}

/** Whether a game of `size` players of `sport` has two halves. */
export function playsInSides(sport: SportType, size: number): boolean {
  return supportsCapability(sport, 'teams') && size >= SIDED_GAME_MIN_PLAYERS;
}

/** How many players one half holds: half the game, rounded up. */
export function halfLimit(size: number): number {
  return Math.ceil(size / 2);
}

/**
 * Everybody's half, in the order given (the booker first, then by when they
 * joined): a stored side stays, a missing one goes to the half with more room
 * as it stands after the stored ones and the ones filled before it, side A on
 * a tie. A stored side is kept even past the half's limit: a game that shrank
 * is not reshuffled behind its players' backs.
 */
export function fillSides(stored: ReadonlyArray<GameSide | null>): GameSide[] {
  const count = { A: 0, B: 0 };
  for (const s of stored) if (s) count[s] += 1;
  return stored.map((s) => {
    if (s) return s;
    const side: GameSide = count.B < count.A ? 'B' : 'A';
    count[side] += 1;
    return side;
  });
}

/** How many are on each half. */
export function sideCounts(sides: ReadonlyArray<GameSide>): Record<GameSide, number> {
  const count = { A: 0, B: 0 };
  for (const s of sides) count[s] += 1;
  return count;
}

/**
 * The half a joiner goes to: the one they asked for while it has room,
 * otherwise the half with more room (side A on a tie).
 */
export function sideForJoiner(
  sides: ReadonlyArray<GameSide>,
  limit: number,
  wish: GameSide | null,
): GameSide {
  const count = sideCounts(sides);
  if (wish && count[wish] < limit) return wish;
  return count.B < count.A ? 'B' : 'A';
}

/** One person on a game, as the halves are worked out from them. */
export interface SeatInput {
  side: GameSide | null;
  joinedAt: Date;
  position: number;
}

export interface ResolvedSides<P> {
  /** The most one half holds. */
  limit: number;
  /** The booker's half, or null for a booking whose booker's account is gone. */
  booker: GameSide | null;
  /** Each participant's half, in the order they joined. */
  players: Array<{ seat: P; side: GameSide }>;
  count: Record<GameSide, number>;
}

/**
 * A game's halves from what is stored, or null for a game with no sides: the
 * booker first, then everybody else by when they joined (their place on the
 * booking breaks a tie), each missing side filled by `fillSides`.
 */
export function resolveSides<P extends SeatInput>(input: {
  sport: SportType;
  size: number;
  hasBooker: boolean;
  bookerSide: GameSide | null;
  participants: readonly P[];
}): ResolvedSides<P> | null {
  if (!playsInSides(input.sport, input.size)) return null;
  const ordered = [...input.participants].sort(
    (a, z) => a.joinedAt.getTime() - z.joinedAt.getTime() || a.position - z.position,
  );
  const stored = [...(input.hasBooker ? [input.bookerSide] : []), ...ordered.map((p) => p.side)];
  const filled = fillSides(stored);
  const others = input.hasBooker ? filled.slice(1) : filled;
  return {
    limit: halfLimit(input.size),
    booker: input.hasBooker ? (filled[0] ?? 'A') : null,
    players: ordered.map((seat, i) => ({ seat, side: others[i] ?? 'A' })),
    count: sideCounts(filled),
  };
}
