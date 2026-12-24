import type { SportType } from '@prisma/client';

import { playersOpen } from '@/lib/booking/cutoff';
import { reconcile, type OccupantKind, type SlotPlace } from '@/lib/open-play/reconcile';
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
 * Half the game, rounded UP: a game of 10 is 5 and 5; a game of 5 ends 3 and
 * 2, either way round. Rounding up on both halves lets an odd game go either
 * way (nobody has to be told which half is the short one) while the size
 * itself still caps the total, so a half never takes the place of somebody
 * the other half is waiting for. So in a game of 5 with 2 on each half, each
 * half has room for one more, and the game for one: a card says the last
 * place goes to either team, not one on each (`OpenGameHalf.open`).
 *
 * The places invitations hold count in the size (#742) by one definition on
 * every read and write (`heldInvitations`): a waiting invitation with a court
 * position, until an hour before the start, as `lockBooking` holds them.
 *
 * ═══ A SIDE NOBODY PICKED ═══
 *
 * Players come on by every path a booking has (a link, an invitation, the
 * booker adding a friend, open play), and an old phone build asks without a
 * side. A player with no side stored is on the half with more room when they
 * are read, in the order people joined, the booker first, and on a tie side
 * A. That is deterministic, and every change of who plays or where writes
 * them all down (`src/app-layer/usecases/open-play-sides.ts`), so somebody
 * else leaving never moves them.
 *
 * ═══ A FOOTBALL LINEUP (#750) ═══
 *
 * A football booking with a lineup draws its halves on the pitch too, and the
 * two never disagree, because both come from one reading (`resolveGame`):
 *
 *   1. somebody the host put on a position is on that position's half: the
 *      lineup is the host's word;
 *   2. everybody else is on their half as above (stored, or filled);
 *   3. the lineup draws each of them on a free position of their own half,
 *      and only when it has none left, on the other; drawn there, that is
 *      their half.
 *
 * The writes keep it so: moving or swapping a player moves them on the
 * lineup (`open-play.ts`), and a lineup change writes the halves it shows
 * (`lineup.ts`).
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

/** How many more players the game takes now: the booker's wish, and the court's room. */
export function spotsLeftOf(input: {
  spotsWanted: number;
  accepted: number;
  capacity: number;
  /** Places taken beside the booker's: the players on it, and the held ones. */
  participants: number;
}): number {
  return Math.max(
    0,
    Math.min(input.spotsWanted - input.accepted, input.capacity - 1 - input.participants),
  );
}

/**
 * The invitations that hold a place now (#742): the waiting ones (the caller
 * reads only those) with a court position, until an hour before the start.
 * The one definition every read and write of a game's size uses.
 */
export function heldInvitations<I extends { position: number | null }>(
  pending: readonly I[],
  startTs: Date,
  now: Date,
): I[] {
  return playersOpen(startTs, now) ? pending.filter((i) => i.position !== null) : [];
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
  /** Null for a guest, whom no lineup draws. */
  userId: string | null;
  side: GameSide | null;
  joinedAt: Date;
  position: number;
}

/** A football booking's lineup (#750), as the halves read it. */
export interface LineupInput {
  slots: readonly SlotPlace[];
  /** Who holds an invitation's place (`heldInvitations`): the lineup draws them too. */
  invited: readonly string[];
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

/** Who stands on each lineup slot, by slot id (`reconcile`). */
export type DrawnLineup = Map<string, { kind: OccupantKind; userId: string | null }>;

/**
 * A game's halves from what is stored, or null for a game with no sides: the
 * booker first, then everybody else by when they joined (their place on the
 * booking breaks a tie), each missing side filled by `fillSides`. With a
 * lineup, its positions as the header says, and who the lineup draws where
 * (`drawn`, null without one): the same halves the pitch shows.
 */
export interface ResolveInput<P extends SeatInput> {
  sport: SportType;
  /** The players the game takes when full (`gameSize`). */
  size: number;
  /** Null for a booking whose booker's account is gone. */
  bookerId: string | null;
  bookerSide: GameSide | null;
  participants: readonly P[];
  lineup?: LineupInput | null;
}

export function resolveGame<P extends SeatInput>(
  input: ResolveInput<P>,
): { sides: ResolvedSides<P> | null; drawn: DrawnLineup | null } {
  const lineup = input.lineup ?? null;
  // The lineup's order: the booker, then by place on the booking.
  const present = [
    ...(input.bookerId ? [input.bookerId] : []),
    ...[...input.participants]
      .sort((a, z) => a.position - z.position)
      .flatMap((p) => (p.userId && p.userId !== input.bookerId ? [p.userId] : [])),
  ];
  if (!playsInSides(input.sport, input.size)) {
    return { sides: null, drawn: lineup ? reconcile(lineup.slots, present, lineup.invited) : null };
  }

  const ordered = [...input.participants].sort(
    (a, z) => a.joinedAt.getTime() - z.joinedAt.getTime() || a.position - z.position,
  );
  const people = [
    ...(input.bookerId ? [{ userId: input.bookerId, side: input.bookerSide }] : []),
    ...ordered.map((p) => ({ userId: p.userId, side: p.side })),
  ];
  // 1. A position the host put somebody on is that half's.
  const onPitch = lineup ? hostPlaced(lineup.slots, present) : new Map<string, GameSide>();
  // 2. Everybody else: stored, or filled.
  let filled = fillSides(people.map((p) => (p.userId && onPitch.get(p.userId)) || p.side));
  // 3. The lineup draws them on their half where it can; drawn on the other,
  //    that one is theirs.
  let drawn: DrawnLineup | null = null;
  if (lineup) {
    const prefer = new Map<string, GameSide>();
    people.forEach((p, i) => {
      if (p.userId) prefer.set(p.userId, filled[i] ?? 'A');
    });
    drawn = reconcile(lineup.slots, present, lineup.invited, prefer);
    const drawnOn = new Map<string, GameSide>();
    for (const slot of lineup.slots) {
      const o = drawn.get(slot.id);
      if (o?.kind === 'PLAYER' && o.userId) drawnOn.set(o.userId, slot.side);
    }
    filled = filled.map((side, i) => {
      const userId = people[i]?.userId;
      return (userId && drawnOn.get(userId)) || side;
    });
  }

  const offset = input.bookerId ? 1 : 0;
  return {
    sides: {
      limit: halfLimit(input.size),
      booker: input.bookerId ? (filled[0] ?? 'A') : null,
      players: ordered.map((seat, i) => ({ seat, side: filled[i + offset] ?? 'A' })),
      count: sideCounts(filled),
    },
    drawn,
  };
}

/** The halves alone (`resolveGame`). */
export function resolveSides<P extends SeatInput>(input: ResolveInput<P>): ResolvedSides<P> | null {
  return resolveGame(input).sides;
}

/**
 * A game's halves from its counts: how many it takes (`spotsLeftOf`, with
 * the places invitations hold), so its size, so its halves. What every read
 * and write of a game's halves goes through.
 */
export function sidesOfGame<P extends SeatInput>(
  input: Omit<ResolveInput<P>, 'size'> & {
    capacity: number;
    spotsWanted: number;
    /** Requests accepted into it. */
    accepted: number;
    /** Places invitations hold now (`heldInvitations`). */
    held: number;
  },
): { spotsLeft: number; sides: ResolvedSides<P> | null; drawn: DrawnLineup | null } {
  const spotsLeft = spotsLeftOf({
    spotsWanted: input.spotsWanted,
    accepted: input.accepted,
    capacity: input.capacity,
    participants: input.participants.length + input.held,
  });
  const size = gameSize({
    players: (input.bookerId ? 1 : 0) + input.participants.length,
    held: input.held,
    spotsLeft,
  });
  return { spotsLeft, ...resolveGame({ ...input, size }) };
}

/**
 * The half of each person the host put on a lineup position, as `reconcile`
 * honours it: somebody on the booking, on their first such slot, side A first.
 */
function hostPlaced(
  slots: readonly SlotPlace[],
  present: readonly string[],
): Map<string, GameSide> {
  const here = new Set(present);
  const out = new Map<string, GameSide>();
  const ordered = [...slots].sort((a, z) =>
    a.side === z.side ? a.index - z.index : a.side === 'A' ? -1 : 1,
  );
  for (const s of ordered) {
    if (s.userId && here.has(s.userId) && !out.has(s.userId)) out.set(s.userId, s.side);
  }
  return out;
}
