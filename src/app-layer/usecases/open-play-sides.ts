import type { PrismaClient } from '@prisma/client';

import {
  BookingPlayersClosedError,
  isOpenForPlayers,
  lockBooking,
  takenPlaces,
  type LockedBooking,
} from '@/app-layer/usecases/booking-players';
import { OpenPlayError } from '@/app-layer/usecases/open-play-roster';
import { appendAuditEntry, AUDIT_ACTIONS } from '@/lib/audit';
import { runInTenantContext } from '@/lib/db/rls-middleware';
import {
  gameSize,
  resolveSides,
  sideForJoiner,
  type GameSide,
  type ResolvedSides,
} from '@/lib/open-play/sides';

/**
 * THE HALVES OF AN OPEN GAME, ON THE DATABASE (#796, owner 2026-12-23).
 *
 * Which games have sides, how many a half holds and how a side nobody picked
 * is filled are pure rules (`@/lib/open-play/sides`). This module reads and
 * writes them:
 *
 *   - `lockedSides`: a game's halves, under the booking's lock, for a write
 *     that checks a half's room (asking for one, accepting into one, moving).
 *   - `writeSides`: every side as resolved, written down, with a change. Each
 *     write of anybody's side writes them ALL, so a player who came on by a
 *     link (no side stored) does not drift to the other half when somebody
 *     else moves: what everybody saw before the move is what is stored after.
 *   - `moveToSide`: a player switches their own half while the other has
 *     room; the booker moves anybody, themselves included, on the same rule.
 *   - `bookingSides`: the halves of a played game, for the result form to
 *     start its teams from (`readBookingResult`).
 *
 * The booker's half is `open_game."bookerSide"` (they have no participant
 * row); everybody else's is `booking_participant."side"`. Both under RLS,
 * read and written bound to the booking's club.
 *
 * Its own module, as `open-play-roster.ts` is: `open-play.ts` and
 * `match-results.ts` both use it, and it imports neither.
 */

// ─── Errors ─────────────────────────────────────────────────────────────

const gameNotFound = () => new OpenPlayError('GAME_NOT_FOUND', 404, 'That game was not found.');
export const noSides = () =>
  new OpenPlayError('NO_SIDES', 409, 'This game has no sides: it is not played in two halves.');
export const sideFull = () =>
  new OpenPlayError('SIDE_FULL', 409, 'That half of the game has no room left.');
const notBooker = () =>
  new OpenPlayError('NOT_BOOKER', 403, 'Only the booker can move another player.');
const playerNotFound = () =>
  new OpenPlayError('PLAYER_NOT_FOUND', 404, 'That player is not in this game.');

// ─── Spots ──────────────────────────────────────────────────────────────

/** How many more players the game takes now: the booker's wish, and the court's room. */
export function spotsLeftOf(input: {
  spotsWanted: number;
  accepted: number;
  capacity: number;
  participants: number;
}): number {
  return Math.max(
    0,
    Math.min(input.spotsWanted - input.accepted, input.capacity - 1 - input.participants),
  );
}

// ─── Reading the halves under the lock ──────────────────────────────────

export interface StoredSeat {
  id: string;
  userId: string | null;
  side: GameSide | null;
  joinedAt: Date;
  position: number;
}

export interface LockedSides {
  tenantId: string;
  gameId: string;
  /** The booker's side as stored, to write only what changed. */
  bookerStored: GameSide | null;
  sides: ResolvedSides<StoredSeat>;
}

/**
 * The booking's game's halves now, inside a tenant transaction that holds
 * the booking's lock. Null when the booking has no open game, or its game has
 * no sides (`playsInSides`).
 */
export async function lockedSides(tx: PrismaClient, b: LockedBooking): Promise<LockedSides | null> {
  const game = await tx.openGame.findFirst({
    where: { tenantId: b.tenantId, bookingId: b.id },
    select: { id: true, spotsWanted: true, bookerSide: true },
  });
  if (!game) return null;
  const accepted = await tx.openGameRequest.count({
    where: { tenantId: b.tenantId, gameId: game.id, status: 'ACCEPTED' },
  });
  const seats = await tx.bookingParticipant.findMany({
    where: { tenantId: b.tenantId, bookingId: b.id },
    select: { id: true, userId: true, side: true, joinedAt: true, position: true },
    take: b.capacity,
  });
  const spotsLeft = spotsLeftOf({
    spotsWanted: game.spotsWanted,
    accepted,
    capacity: b.capacity,
    participants: takenPlaces(b),
  });
  const sides = resolveSides({
    sport: b.sport,
    size: gameSize({
      players: (b.bookedByUserId ? 1 : 0) + seats.length,
      held: b.held.length,
      spotsLeft,
    }),
    hasBooker: b.bookedByUserId !== null,
    bookerSide: game.bookerSide,
    participants: seats,
  });
  return sides
    ? { tenantId: b.tenantId, gameId: game.id, bookerStored: game.bookerSide, sides }
    : null;
}

/**
 * Write every side as `s` resolved it, with `change` on top: the booker's,
 * and each participant's by their row id (one who has just come on, not in
 * `s` yet, too). Only the rows whose stored side differs are written.
 */
export async function writeSides(
  tx: PrismaClient,
  s: LockedSides,
  change: { booker?: GameSide; participants?: ReadonlyMap<string, GameSide> } = {},
): Promise<void> {
  const tenantId = s.tenantId;
  const booker = change.booker ?? s.sides.booker;
  if (booker && booker !== s.bookerStored) {
    await tx.openGame.updateMany({
      where: { id: s.gameId, tenantId },
      data: { bookerSide: booker },
    });
  }
  const wanted = new Map(s.sides.players.map((p) => [p.seat.id, p.side]));
  for (const [id, side] of change.participants ?? []) wanted.set(id, side);
  const stored = new Map(s.sides.players.map((p) => [p.seat.id, p.seat.side]));
  for (const side of ['A', 'B'] as const) {
    const ids = [...wanted].filter(([id, w]) => w === side && stored.get(id) !== side);
    if (ids.length === 0) continue;
    await tx.bookingParticipant.updateMany({
      where: { tenantId, id: { in: ids.map(([id]) => id) } },
      data: { side },
    });
  }
}

/**
 * The half for somebody who has just been accepted (`acceptInto`): the one
 * they asked for, or the one their lineup position is on (#750), while it has
 * room; otherwise the one with more room. Null for a game with no sides.
 */
export async function placeJoiner(
  tx: PrismaClient,
  s: LockedSides | null,
  participantId: string,
  wish: GameSide | null,
): Promise<GameSide | null> {
  if (!s) return null;
  const now = [...(s.sides.booker ? [s.sides.booker] : []), ...s.sides.players.map((p) => p.side)];
  const side = sideForJoiner(now, s.sides.limit, wish);
  await writeSides(tx, s, { participants: new Map([[participantId, side]]) });
  return side;
}

// ─── Moving ─────────────────────────────────────────────────────────────

/**
 * Put a player on `side`. Without `participantId`, the caller themselves
 * (the booker's own half, or their place on the booking); with it, the player
 * on that place, which only the booker may move unless it is the caller's own.
 * The half must have room (`SIDE_FULL`), for the booker as for anybody: the
 * booker balances the teams, never past a half's size. Moving to the half a
 * player is on already changes nothing. Until the start, as every change of
 * who plays (`BOOKING_PLAYERS_CLOSED` after it).
 *
 * Somebody who is not on the game is told it was not found, as a booking read
 * by somebody not on it is.
 *
 * `where` is the game's club and booking, which `moveGameSide` (open-play.ts)
 * looks up from the game id before any club is bound.
 */
export async function moveToSide(
  where: { tenantId: string; bookingId: string },
  input: {
    userId: string;
    side: GameSide;
    participantId?: string | null;
    now?: Date;
  },
): Promise<{ moved: boolean }> {
  const now = input.now ?? new Date();
  return runInTenantContext(where.tenantId, async (tx) => {
    const b = await lockBooking(tx, where.tenantId, where.bookingId);
    if (!b) throw gameNotFound();
    const isBooker = b.bookedByUserId === input.userId;
    const mine = b.participants.find((p) => p.userId === input.userId);
    if (!isBooker && !mine) throw gameNotFound();
    if (!isOpenForPlayers(b, now)) throw new BookingPlayersClosedError();

    const s = await lockedSides(tx, b);
    if (!s) throw noSides();

    // Whose half: the booker's own (no row), or a place on the booking.
    let seat: { id: string; side: GameSide; userId: string | null } | null = null;
    if (input.participantId) {
      const found = s.sides.players.find((p) => p.seat.id === input.participantId);
      if (!found) throw playerNotFound();
      if (found.seat.userId !== input.userId && !isBooker) throw notBooker();
      seat = { id: found.seat.id, side: found.side, userId: found.seat.userId };
    } else if (!isBooker) {
      const found = s.sides.players.find((p) => p.seat.id === mine!.id);
      if (!found) throw playerNotFound();
      seat = { id: found.seat.id, side: found.side, userId: found.seat.userId };
    }
    const from = seat ? seat.side : s.sides.booker;
    if (from === input.side) return { moved: false };
    if (s.sides.count[input.side] >= s.sides.limit) throw sideFull();

    await writeSides(
      tx,
      s,
      seat ? { participants: new Map([[seat.id, input.side]]) } : { booker: input.side },
    );
    await appendAuditEntry(tx, {
      tenantId: where.tenantId,
      actorUserId: input.userId,
      entity: seat ? 'BookingParticipant' : 'OpenGame',
      entityId: seat ? seat.id : s.gameId,
      action: AUDIT_ACTIONS.OPEN_GAME_SIDE_CHANGED,
      details: `Moved a player to side ${input.side} on booking ${b.id}`,
      detailsJson: {
        category: 'booking',
        bookingId: b.id,
        side: input.side,
        who: seat ? (seat.userId === input.userId ? 'self' : 'player') : 'booker',
      },
    });
    return { moved: true };
  });
}

// ─── A played game's halves, for its result ─────────────────────────────

/**
 * The halves of the game on a booking, as the user ids on each (guests and a
 * gone booker left out), for the result form to start its teams from (#796:
 * the reporter can still change them). Null when the booking has no game with
 * sides, or a half has nobody with an account on it.
 */
export async function bookingSides(
  tenantId: string,
  bookingId: string,
): Promise<[string[], string[]] | null> {
  return runInTenantContext(tenantId, async (tx) => {
    const b = await tx.booking.findFirst({
      where: { id: bookingId, tenantId },
      select: {
        bookedByUserId: true,
        participants: {
          select: { id: true, userId: true, side: true, joinedAt: true, position: true },
        },
        resource: { select: { sport: true, capacity: true } },
        openGame: {
          select: {
            spotsWanted: true,
            bookerSide: true,
            _count: { select: { requests: { where: { status: 'ACCEPTED' } } } },
          },
        },
      },
    });
    const game = b?.openGame;
    if (!b || !game) return null;
    // A played game holds no places for invitations any more: they lapsed
    // an hour before the start.
    const spotsLeft = spotsLeftOf({
      spotsWanted: game.spotsWanted,
      accepted: game._count.requests,
      capacity: b.resource.capacity,
      participants: b.participants.length,
    });
    const sides = resolveSides({
      sport: b.resource.sport,
      size: gameSize({
        players: (b.bookedByUserId ? 1 : 0) + b.participants.length,
        held: 0,
        spotsLeft,
      }),
      hasBooker: b.bookedByUserId !== null,
      bookerSide: game.bookerSide,
      participants: b.participants,
    });
    if (!sides) return null;
    const on = (side: GameSide) => [
      ...(b.bookedByUserId && sides.booker === side ? [b.bookedByUserId] : []),
      ...sides.players.flatMap((p) => (p.side === side && p.seat.userId ? [p.seat.userId] : [])),
    ];
    const halves: [string[], string[]] = [on('A'), on('B')];
    return halves[0].length > 0 && halves[1].length > 0 ? halves : null;
  });
}
