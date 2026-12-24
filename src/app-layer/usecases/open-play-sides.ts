import type { Prisma, PrismaClient } from '@prisma/client';

import type { LockedBooking } from '@/app-layer/usecases/booking-players';
import { OpenPlayError } from '@/app-layer/usecases/open-play-roster';
import { runInTenantContext } from '@/lib/db/rls-middleware';
import { hasLineup } from '@/lib/open-play/formations';
import type { SlotPlace } from '@/lib/open-play/reconcile';
import {
  heldInvitations,
  resolveGame,
  sideForJoiner,
  sidesOfGame,
  spotsLeftOf,
  type DrawnLineup,
  type GameSide,
  type ResolvedSides,
} from '@/lib/open-play/sides';

/**
 * THE HALVES OF AN OPEN GAME, ON THE DATABASE (#796, owner 2026-12-23).
 *
 * Which games have sides, how many a half holds, how a side nobody picked is
 * filled and how a football lineup draws them are pure rules
 * (`@/lib/open-play/sides`). This module reads and writes them:
 *
 *   - `readSides`: a booking's halves and its lineup's drawing, from one
 *     read, for every reader (the lineup's pitch, a move, an ask, a join).
 *   - `lockedSides`: the same, inside a transaction that holds the booking's
 *     lock, for a write that checks a half's room.
 *   - `writeSides`: every side as resolved, written down, with a change. Each
 *     write of anybody's side writes them ALL, so a player who came on with
 *     no side stored does not drift to the other half when somebody else
 *     moves: what everybody saw before the change is what is stored after.
 *   - `placeJoiner` and `recordSides`: what every change of who plays calls
 *     (`booking-players.ts`: a link, an invitation, the booker adding a
 *     friend, open play, leaving, removal), so the halves are written down
 *     before anybody comes or goes.
 *   - `seatOnLineup` and `swapOnLineup`: a move or a swap on a football
 *     booking with a lineup (#750) moves the player on the pitch too.
 *   - `bookingSides`: the halves of a played game, for the result forms to
 *     start their teams from.
 *
 * The booker's half is `open_game."bookerSide"` (they have no participant
 * row); everybody else's is `booking_participant."side"`. Both under RLS,
 * read and written bound to the booking's club.
 *
 * Its own module, as `open-play-roster.ts` is: `booking-players.ts`,
 * `lineup.ts`, `open-play.ts` and `match-results.ts` all use it, so it
 * imports none of them (a type only). The move itself, which takes the
 * booking's lock, is `moveToSide` in `open-play.ts`.
 */

// ─── Errors ─────────────────────────────────────────────────────────────

export const noSides = () =>
  new OpenPlayError('NO_SIDES', 409, 'This game has no sides: it is not played in two halves.');
export const sideFull = () =>
  new OpenPlayError('SIDE_FULL', 409, 'That half of the game has no room left.');
export const notBooker = () =>
  new OpenPlayError('NOT_BOOKER', 403, 'Only the booker can move another player.');
export const playerNotFound = () =>
  new OpenPlayError('PLAYER_NOT_FOUND', 404, 'That player is not in this game.');
export const notOnSide = () =>
  new OpenPlayError('NOT_ON_SIDE', 409, 'That player is not on that half of the game.');

export { spotsLeftOf };

// ─── Reading ────────────────────────────────────────────────────────────

/** What the halves are worked out from, read from the booking. */
const SIDES_SELECT = {
  id: true,
  tenantId: true,
  startTs: true,
  bookedByUserId: true,
  resource: { select: { sport: true, capacity: true } },
  participants: {
    select: { id: true, userId: true, side: true, joinedAt: true, position: true },
    orderBy: { position: 'asc' as const },
  },
  // Places held by invitations (#742), as `heldInvitations` counts them.
  gameInvitations: {
    where: { status: 'PENDING' as const, position: { not: null } },
    select: { inviteeId: true, position: true },
  },
  lineup: {
    select: { id: true, slots: { select: { id: true, side: true, index: true, userId: true } } },
  },
  openGame: {
    select: {
      id: true,
      spotsWanted: true,
      bookerSide: true,
      _count: { select: { requests: { where: { status: 'ACCEPTED' as const } } } },
    },
  },
} satisfies Prisma.BookingSelect;

export interface StoredSeat {
  id: string;
  userId: string | null;
  side: GameSide | null;
  joinedAt: Date;
  position: number;
}

export interface BookingSidesRead {
  tenantId: string;
  bookingId: string;
  /** The booking's open game; null when it has none (a lineup can stand alone). */
  gameId: string | null;
  bookerId: string | null;
  /** The booker's side as stored, to write only what changed. */
  bookerStored: GameSide | null;
  /** Null for a booking with no game, or a game with no sides (`playsInSides`). */
  sides: ResolvedSides<StoredSeat> | null;
  /** A football booking's lineup (#750), as drawn now; null without one. */
  lineup: { id: string; slots: SlotPlace[]; drawn: DrawnLineup } | null;
}

/**
 * A booking's halves, and who its lineup draws where, read in `tx` (bound to
 * the booking's club). Null for no such booking.
 */
export async function readSides(
  tx: PrismaClient,
  tenantId: string,
  bookingId: string,
  now: Date = new Date(),
): Promise<BookingSidesRead | null> {
  const b = await tx.booking.findFirst({
    where: { id: bookingId, tenantId },
    select: SIDES_SELECT,
  });
  if (!b) return null;
  const held = heldInvitations(b.gameInvitations, b.startTs, now);
  const l = b.lineup && hasLineup(b.resource.sport) ? b.lineup : null;
  const lineup = l ? { slots: l.slots, invited: held.map((i) => i.inviteeId) } : null;
  const game = b.openGame;
  const people = {
    sport: b.resource.sport,
    bookerId: b.bookedByUserId,
    bookerSide: game?.bookerSide ?? null,
    participants: b.participants,
    lineup,
  };
  // Without a game there are no halves: a lineup alone draws as it always
  // has, side A first.
  const { sides, drawn } = game
    ? sidesOfGame({
        ...people,
        capacity: b.resource.capacity,
        spotsWanted: game.spotsWanted,
        accepted: game._count.requests,
        held: held.length,
      })
    : resolveGame({ ...people, size: 0 });
  return {
    tenantId,
    bookingId: b.id,
    gameId: game?.id ?? null,
    bookerId: b.bookedByUserId,
    bookerStored: game?.bookerSide ?? null,
    sides,
    lineup: l && drawn ? { id: l.id, slots: l.slots, drawn } : null,
  };
}

export interface LockedSides extends BookingSidesRead {
  gameId: string;
  sides: ResolvedSides<StoredSeat>;
}

/**
 * The booking's game's halves now, inside a tenant transaction that holds
 * the booking's lock. Null when the booking has no open game, or its game has
 * no sides.
 */
export async function lockedSides(
  tx: PrismaClient,
  b: Pick<LockedBooking, 'tenantId' | 'id'>,
): Promise<LockedSides | null> {
  const read = await readSides(tx, b.tenantId, b.id);
  return read?.sides && read.gameId ? { ...read, gameId: read.gameId, sides: read.sides } : null;
}

// ─── Writing ────────────────────────────────────────────────────────────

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
 * Write the halves down as they read now, under the booking's lock: before
 * somebody leaves or is removed (so nobody else drifts when the count
 * changes), and after a lineup change (the halves the pitch shows). Nothing
 * for a booking with no game with sides.
 */
export async function recordSides(
  tx: PrismaClient,
  b: Pick<LockedBooking, 'tenantId' | 'id'>,
): Promise<void> {
  const s = await lockedSides(tx, b);
  if (s) await writeSides(tx, s);
}

/**
 * The half for somebody who has just come on, by any path (`insertParticipant`):
 * the one they asked for (open play's ask, or its lineup position's half,
 * #750) while it has room, otherwise the one with more room; everybody's
 * written down with it. `s` is the halves as they stood before they came on.
 * Null for a game with no sides.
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

// ─── The lineup's part of a move (#750) ─────────────────────────────────

/** The slot the lineup draws `userId` on now, if any. */
function drawnSlot(l: NonNullable<LockedSides['lineup']>, userId: string): SlotPlace | undefined {
  return l.slots.find((slot) => l.drawn.get(slot.id)?.userId === userId);
}

/**
 * A player moved to `side` on a football booking with a lineup stands on its
 * first free position, off wherever the host had them: the lineup is the
 * host's word on halves (`@/lib/open-play/sides`), so it has to say the same.
 * False when that half of the lineup has no position free; true with no
 * lineup, or for a guest, whom it does not draw.
 */
export async function seatOnLineup(
  tx: PrismaClient,
  s: LockedSides,
  userId: string | null,
  side: GameSide,
): Promise<boolean> {
  const l = s.lineup;
  if (!l || !userId) return true;
  const free = l.slots
    .filter((slot) => slot.side === side && l.drawn.get(slot.id)?.kind === 'OPEN')
    .sort((a, z) => a.index - z.index)[0];
  if (!free) return false;
  await tx.lineupSlot.updateMany({
    where: { tenantId: s.tenantId, lineupId: l.id, userId },
    data: { userId: null },
  });
  await tx.lineupSlot.updateMany({
    where: { tenantId: s.tenantId, id: free.id },
    data: { userId },
  });
  return true;
}

/**
 * Two players swapped between the halves swap their lineup positions too
 * (each takes the other's; numbers and the captain's mark stay with the
 * position, as `setLineupSlot` keeps them). Nothing without a lineup.
 */
export async function swapOnLineup(
  tx: PrismaClient,
  s: LockedSides,
  a: string | null,
  b: string | null,
): Promise<void> {
  const l = s.lineup;
  if (!l) return;
  const people = [a, b].filter((u): u is string => u !== null);
  if (people.length === 0) return;
  const slotA = a ? drawnSlot(l, a) : undefined;
  const slotB = b ? drawnSlot(l, b) : undefined;
  // Off first: a person stands in one slot at most (the unique index).
  await tx.lineupSlot.updateMany({
    where: { tenantId: s.tenantId, lineupId: l.id, userId: { in: people } },
    data: { userId: null },
  });
  if (slotB && a) {
    await tx.lineupSlot.updateMany({
      where: { tenantId: s.tenantId, id: slotB.id },
      data: { userId: a },
    });
  }
  if (slotA && b) {
    await tx.lineupSlot.updateMany({
      where: { tenantId: s.tenantId, id: slotA.id },
      data: { userId: b },
    });
  }
}

// ─── A played game's halves, for its result ─────────────────────────────

/**
 * The halves of the game on a booking, as the user ids on each (guests and a
 * gone booker left out), for the result form to start its teams from (#796:
 * the reporter can still change them). Null when the booking has no game with
 * sides, or a half has nobody with an account on it. A played game holds no
 * places for invitations any more: they lapsed an hour before the start.
 */
export async function bookingSides(
  tenantId: string,
  bookingId: string,
): Promise<[string[], string[]] | null> {
  const read = await runInTenantContext(tenantId, (tx) => readSides(tx, tenantId, bookingId));
  const sides = read?.sides;
  if (!read || !sides) return null;
  const on = (side: GameSide) => [
    ...(read.bookerId && sides.booker === side ? [read.bookerId] : []),
    ...sides.players.flatMap((p) => (p.side === side && p.seat.userId ? [p.seat.userId] : [])),
  ];
  const halves: [string[], string[]] = [on('A'), on('B')];
  return halves[0].length > 0 && halves[1].length > 0 ? halves : null;
}
