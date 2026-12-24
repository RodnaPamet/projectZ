import type { LineupSide, PrismaClient } from '@prisma/client';

import {
  BookingNotFoundForPlayersError,
  BookingPlayersClosedError,
  isOpenForPlayers,
  lockBooking,
  locate,
  locateAsBooker,
  type LockedBooking,
} from '@/app-layer/usecases/booking-players';
import { sendMessage } from '@/app-layer/usecases/messaging';
import { readSides, recordSides } from '@/app-layer/usecases/open-play-sides';
import { blockedEitherWay } from '@/app-layer/usecases/messaging-directory';
import { getTeam } from '@/app-layer/usecases/teams';
import { runAsSuperuser, runInTenantContext } from '@/lib/db/rls-middleware';
import { translateFor } from '@/lib/i18n/server-messages';
import { avatarUrlOf } from '@/lib/media/avatar-url';
import type { OccupantKind } from '@/lib/open-play/reconcile';
import {
  FOOTBALL_FORMATS,
  FORMATIONS,
  formatFits,
  formationOf,
  hasLineup,
  mirrored,
  type FootballFormat,
  type FormationSlot,
  type PositionCode,
} from '@/lib/open-play/formations';

/**
 * THE FOOTBALL LINEUP (#750, owner 2026-12-10).
 *
 * A football booking draws its players on one pitch, both halves, in a
 * formation for its size (5, 8 or 11 a side, as the court holds). Who stands
 * where is the host's choice, kept per slot; where a slot is on the pitch comes
 * from the formation (`@/lib/open-play/formations`).
 *
 * ═══ WHO STANDS WHERE, AT READ TIME ═══
 *
 * The assignment is a WISH: people come and go by every path a booking has
 * (a link, an invitation, open play, leaving, removal), and none of those has
 * to know about the lineup. Each read reconciles (`reconcile`):
 *
 *   1. a slot whose assigned person is on the booking shows them; one whose
 *      person holds an invitation's place shows them as invited; any other
 *      assignment is stale and the slot is free;
 *   2. everybody on the booking without a slot fills the free slots in order
 *      (the booker first, then by their place on the booking), then the
 *      invited do;
 *   3. what is left is «?»: a position still wanted. In Игри a player taps
 *      one and asks for it (`slotId` on the request); accepting puts them
 *      there when it is still free.
 *
 * In an open game with sides (#796) the pitch and the game's halves are one
 * reading (`readSides`, `@/lib/open-play/sides`): a position the host gives
 * somebody is that half's, and everybody else fills the free positions of
 * their own half first. Every lineup write then writes the halves it shows
 * (`recordSides`), so a team on the pitch is the team in the game.
 *
 * ═══ WHO SEES WHAT ═══
 *
 * The booker and the players on the booking see names and pictures. Anyone
 * else, in Игри, sees which positions are taken and which are free, and the
 * position they asked for, never who stands where (#668: a game's players are
 * shown only to those involved).
 */

export const DEFAULT_KITS = { A: '#6D3FE8', B: '#DDA13F' } as const;

export class LineupNotFootballError extends Error {
  constructor() {
    super('Only a football game has a lineup.');
    this.name = 'LineupNotFootballError';
  }
}

export class LineupFormatTooLargeError extends Error {
  constructor(capacity: number) {
    super(`The court holds ${capacity} players: pick a smaller game.`);
    this.name = 'LineupFormatTooLargeError';
  }
}

export class LineupSlotNotFoundError extends Error {
  constructor() {
    super('That position is not on this lineup.');
    this.name = 'LineupSlotNotFoundError';
  }
}

export class LineupPlayerNotOnBookingError extends Error {
  constructor() {
    super('Only somebody on the booking can stand on its lineup.');
    this.name = 'LineupPlayerNotOnBookingError';
  }
}

export interface LineupMarker {
  slotId: string;
  side: LineupSide;
  index: number;
  code: PositionCode;
  /** On a normalised pitch: x across, y from side A's goal (0) to side B's (1). */
  x: number;
  y: number;
  number: number | null;
  captain: boolean;
  kind: OccupantKind;
  /** Shown to the people on the booking only; null for anyone else and for «?». */
  person: {
    userId: string;
    name: string | null;
    avatarUrl: string | null;
    isYou: boolean;
    isBooker: boolean;
  } | null;
  /** The booker's: how many waiting requests ask for this position. */
  requests: number | null;
  /** The viewer's own waiting request is for this position. */
  askedByYou: boolean;
}

export interface LineupView {
  format: FootballFormat;
  /** The sizes this court holds. */
  formats: FootballFormat[];
  /** The formations a host may pick, per size. */
  formations: Record<number, string[]>;
  formationA: string;
  formationB: string;
  kitA: string;
  kitB: string;
  markers: LineupMarker[];
  /** How many positions are still «?». */
  open: number;
  /** The viewer is the booker and may change it. */
  canEdit: boolean;
}

/** Where each slot of a lineup is on the pitch, by side and index. */
function geometry(format: FootballFormat, formationA: string, formationB: string) {
  const a = formationOf(format, formationA).slots;
  const b = formationOf(format, formationB).slots.map(mirrored);
  return (side: LineupSide, index: number): FormationSlot | undefined =>
    side === 'A' ? a[index] : b[index];
}

// ─── Reading ────────────────────────────────────────────────────────────

/** The lineup of a booking the caller is on; null when it has none, or they are not on it. */
export async function readBookingLineup(input: {
  userId: string;
  bookingId: string;
}): Promise<LineupView | null> {
  const at = await locate(input.userId, input.bookingId);
  if (!at) return null;
  return runInTenantContext(at.tenantId, (tx) =>
    buildView(tx, at.tenantId, input.bookingId, {
      viewerId: input.userId,
      involved: true,
      isBooker: at.role === 'BOOKER',
    }),
  );
}

/**
 * For a football booking the caller is on: its lineup, or null before the
 * host picks a size, with the sizes the court holds. Null for a booking the
 * caller is not on; `football: false` for any other sport.
 */
export async function readBookingLineupState(input: {
  userId: string;
  bookingId: string;
}): Promise<{ football: boolean; formats: FootballFormat[]; lineup: LineupView | null } | null> {
  const at = await locate(input.userId, input.bookingId);
  if (!at) return null;
  const court = await runInTenantContext(at.tenantId, (tx) =>
    tx.booking.findFirst({
      where: { id: input.bookingId, tenantId: at.tenantId },
      select: { resource: { select: { sport: true, capacity: true } } },
    }),
  );
  if (!court) return null;
  const football = hasLineup(court.resource.sport);
  return {
    football,
    formats: football ? FOOTBALL_FORMATS.filter((f) => formatFits(f, court.resource.capacity)) : [],
    lineup: football ? await readBookingLineup(input) : null,
  };
}

/**
 * The lineup of a game in Игри: positions taken and free, kits, the viewer's
 * own ask. Names only for somebody on the booking. Null when the game has no
 * lineup, or the viewer and the booker are in a block either way.
 */
export async function readGameLineup(input: {
  gameId: string;
  viewerId: string | null;
}): Promise<LineupView | null> {
  // guardrail-allow: cross-tenant — which club a public game id is at, before
  // any club is bound; the id came from the public listing.
  const where = await runAsSuperuser(async (db) => {
    const g = await db.openGame.findUnique({
      where: { id: input.gameId },
      select: { tenantId: true, bookingId: true, booking: { select: { bookedByUserId: true } } },
    });
    if (!g) return null;
    if (input.viewerId && g.booking.bookedByUserId) {
      const blocked = await blockedEitherWay(db, input.viewerId);
      if (blocked.includes(g.booking.bookedByUserId)) return null;
    }
    return g;
  });
  if (!where) return null;
  return runInTenantContext(where.tenantId, async (tx) => {
    const involved = input.viewerId
      ? where.booking.bookedByUserId === input.viewerId ||
        (await tx.bookingParticipant.count({
          where: { tenantId: where.tenantId, bookingId: where.bookingId, userId: input.viewerId },
        })) > 0
      : false;
    return buildView(tx, where.tenantId, where.bookingId, {
      viewerId: input.viewerId,
      involved,
      isBooker: where.booking.bookedByUserId === input.viewerId,
    });
  });
}

async function buildView(
  tx: PrismaClient,
  tenantId: string,
  bookingId: string,
  who: { viewerId: string | null; involved: boolean; isBooker: boolean },
): Promise<LineupView | null> {
  const b = await tx.booking.findFirst({
    where: { id: bookingId, tenantId },
    select: {
      bookedByUserId: true,
      resource: { select: { capacity: true, sport: true } },
      lineup: {
        select: {
          format: true,
          formationA: true,
          formationB: true,
          kitA: true,
          kitB: true,
          slots: {
            select: {
              id: true,
              side: true,
              index: true,
              userId: true,
              number: true,
              captain: true,
            },
          },
        },
      },
      openGame: {
        select: {
          requests: {
            where: { status: 'PENDING' },
            select: { slotId: true, userId: true },
            take: 200,
          },
        },
      },
    },
  });
  if (!b?.lineup || !hasLineup(b.resource.sport)) return null;
  const l = b.lineup;
  const format = l.format as FootballFormat;
  const at = geometry(format, l.formationA, l.formationB);
  // Who stands where: the same reading as the game's halves (#796).
  const who2 = (await readSides(tx, tenantId, bookingId))?.lineup?.drawn ?? new Map();

  const ids = [...new Set([...who2.values()].flatMap((o) => (o.userId ? [o.userId] : [])))];
  // guardrail-allow: cross-tenant — the public name and picture of the people
  // on this booking, for those on it.
  const users =
    who.involved && ids.length
      ? await runAsSuperuser((db) =>
          db.user.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: { id: true, name: true, avatarUrl: true },
            take: ids.length,
          }),
        )
      : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  const requests = b.openGame?.requests ?? [];

  const markers: LineupMarker[] = l.slots.flatMap((s) => {
    const g = at(s.side, s.index);
    if (!g) return [];
    const o = who2.get(s.id) ?? { kind: 'OPEN' as const, userId: null };
    const u = o.userId ? byId.get(o.userId) : undefined;
    return [
      {
        slotId: s.id,
        side: s.side,
        index: s.index,
        code: g.code,
        x: g.x,
        y: g.y,
        number: s.number,
        captain: s.captain,
        kind: o.kind,
        person:
          who.involved && o.userId
            ? {
                userId: o.userId,
                name: u?.name ?? null,
                avatarUrl: avatarUrlOf(u?.avatarUrl),
                isYou: o.userId === who.viewerId,
                isBooker: o.userId === b.bookedByUserId,
              }
            : null,
        requests: who.isBooker ? requests.filter((r) => r.slotId === s.id).length : null,
        askedByYou:
          !!who.viewerId && requests.some((r) => r.slotId === s.id && r.userId === who.viewerId),
      },
    ];
  });
  markers.sort((a, z) => (a.side === z.side ? a.index - z.index : a.side === 'A' ? -1 : 1));

  return {
    format,
    formats: FOOTBALL_FORMATS.filter((f) => formatFits(f, b.resource.capacity)),
    formations: Object.fromEntries(
      FOOTBALL_FORMATS.map((f) => [f, FORMATIONS[f].map((x) => x.id)]),
    ),
    formationA: formationOf(format, l.formationA).id,
    formationB: formationOf(format, l.formationB).id,
    kitA: l.kitA,
    kitB: l.kitB,
    markers,
    open: markers.filter((m) => m.kind === 'OPEN').length,
    canEdit: who.isBooker,
  };
}

// ─── Writing (the booker) ───────────────────────────────────────────────

const KIT = /^#[0-9A-F]{6}$/;

/**
 * Set the game's size, formations and kits. A new size or formation keeps
 * each assigned person on the same side in a slot of the same position where
 * there is one, else the first free slot; numbers and the captain go with them.
 */
export async function saveBookingLineup(input: {
  userId: string;
  bookingId: string;
  format: FootballFormat;
  formationA?: string | null;
  formationB?: string | null;
  kitA?: string | null;
  kitB?: string | null;
  now?: Date;
}): Promise<LineupView> {
  const now = input.now ?? new Date();
  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, input.bookingId);
    if (!b || b.bookedByUserId !== input.userId) throw new BookingNotFoundForPlayersError();
    if (!hasLineup(b.sport)) throw new LineupNotFootballError();
    if (!isOpenForPlayers(b, now)) throw new BookingPlayersClosedError();
    if (!formatFits(input.format, b.capacity)) throw new LineupFormatTooLargeError(b.capacity);

    const prior = await tx.bookingLineup.findUnique({
      where: { bookingId: b.id },
      select: {
        id: true,
        format: true,
        formationA: true,
        formationB: true,
        kitA: true,
        kitB: true,
        slots: {
          select: { id: true, side: true, index: true, userId: true, number: true, captain: true },
        },
      },
    });
    const fA = formationOf(input.format, input.formationA ?? prior?.formationA);
    const fB = formationOf(input.format, input.formationB ?? prior?.formationB);
    const kitA = kit(input.kitA, prior?.kitA ?? DEFAULT_KITS.A);
    const kitB = kit(input.kitB, prior?.kitB ?? DEFAULT_KITS.B);

    // Who stood where, by side, with the position they had.
    const oldAt = prior
      ? geometry(prior.format as FootballFormat, prior.formationA, prior.formationB)
      : null;
    // What the old lineup SHOWED: an auto-placed booker stands in goal as
    // surely as an assigned one, with the number and mark on that place. The
    // same reading as the game's halves (#796), so nobody changes team.
    const shown = prior ? ((await readSides(tx, tenantId, b.id))?.lineup?.drawn ?? null) : null;
    const kept = (prior?.slots ?? []).flatMap((s, i) => {
      const userId = shown?.get(s.id)?.userId ?? null;
      if (!userId && s.number === null && !s.captain) return [];
      return [{ ...s, userId, code: oldAt?.(s.side, s.index)?.code ?? null, key: i }];
    });

    const lineup = await tx.bookingLineup.upsert({
      where: { bookingId: b.id },
      create: {
        tenantId,
        bookingId: b.id,
        format: input.format,
        formationA: fA.id,
        formationB: fB.id,
        kitA,
        kitB,
      },
      update: { format: input.format, formationA: fA.id, formationB: fB.id, kitA, kitB },
      select: { id: true },
    });
    // The slots are rebuilt; a request's position goes with its slot.
    await tx.lineupSlot.deleteMany({ where: { tenantId, lineupId: lineup.id } });

    const rows: Array<{
      side: LineupSide;
      index: number;
      userId: string | null;
      number: number | null;
      captain: boolean;
    }> = [];
    for (const [side, f] of [
      ['A', fA],
      ['B', fB],
    ] as const) {
      const mine = kept.filter((k) => k.side === side);
      const used = new Set<number>();
      const take = (pred: (k: (typeof mine)[number]) => boolean) => {
        const k = mine.find((x) => !used.has(x.key) && pred(x));
        if (k) used.add(k.key);
        return k;
      };
      const slots = f.slots.map((s, index) => ({
        side,
        index,
        code: s.code,
        k: undefined as (typeof mine)[number] | undefined,
      }));
      // The same place first (an unchanged formation keeps everybody where
      // they stood), then the same position elsewhere, then any place.
      for (const s of slots) s.k = take((k) => k.index === s.index && k.code === s.code);
      for (const s of slots) if (!s.k) s.k = take((k) => k.code === s.code);
      for (const s of slots) if (!s.k) s.k = take(() => true);
      for (const s of slots) {
        rows.push({
          side,
          index: s.index,
          userId: s.k?.userId ?? null,
          number: s.k?.number ?? null,
          captain: s.k?.captain ?? false,
        });
      }
    }
    await tx.lineupSlot.createMany({
      data: rows.map((r) => ({ ...r, tenantId, lineupId: lineup.id })),
    });
    // The halves the new lineup shows are the game's (#796).
    await recordSides(tx, b);
  });
  const view = await readBookingLineup({ userId: input.userId, bookingId: input.bookingId });
  if (!view) throw new BookingNotFoundForPlayersError();
  return view;
}

function kit(value: string | null | undefined, fallback: string): string {
  const v = value?.toUpperCase();
  return v && KIT.test(v) ? v : fallback;
}

/**
 * Change one position: who stands there (somebody on the booking; whoever
 * stood there moves to where they came from), the shirt number, the captain
 * (one a side: the mark moves).
 */
export async function setLineupSlot(input: {
  userId: string;
  bookingId: string;
  slotId: string;
  playerUserId?: string | null;
  number?: number | null;
  captain?: boolean;
  now?: Date;
}): Promise<LineupView> {
  const now = input.now ?? new Date();
  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, input.bookingId);
    if (!b || b.bookedByUserId !== input.userId) throw new BookingNotFoundForPlayersError();
    if (!isOpenForPlayers(b, now)) throw new BookingPlayersClosedError();
    const slot = await tx.lineupSlot.findFirst({
      where: { id: input.slotId, tenantId, lineup: { bookingId: b.id } },
      select: { id: true, lineupId: true, side: true, userId: true },
    });
    if (!slot) throw new LineupSlotNotFoundError();

    if (input.playerUserId !== undefined) {
      const target = input.playerUserId;
      if (target !== null) {
        const onBooking =
          b.bookedByUserId === target || b.participants.some((p) => p.userId === target);
        if (!onBooking) throw new LineupPlayerNotOnBookingError();
        // Wherever they stood, the one standing here goes there.
        const from = await tx.lineupSlot.findFirst({
          where: { tenantId, lineupId: slot.lineupId, userId: target },
          select: { id: true },
        });
        if (from && from.id !== slot.id) {
          await tx.lineupSlot.update({ where: { id: from.id }, data: { userId: null } });
          await tx.lineupSlot.update({ where: { id: slot.id }, data: { userId: target } });
          await tx.lineupSlot.update({ where: { id: from.id }, data: { userId: slot.userId } });
        } else if (!from) {
          await tx.lineupSlot.update({ where: { id: slot.id }, data: { userId: target } });
        }
      } else {
        await tx.lineupSlot.update({ where: { id: slot.id }, data: { userId: null } });
      }
    }
    if (input.number !== undefined) {
      const n = input.number;
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 99))
        throw new LineupSlotNotFoundError();
      await tx.lineupSlot.update({ where: { id: slot.id }, data: { number: n } });
    }
    if (input.captain !== undefined) {
      if (input.captain) {
        await tx.lineupSlot.updateMany({
          where: { tenantId, lineupId: slot.lineupId, side: slot.side, captain: true },
          data: { captain: false },
        });
      }
      await tx.lineupSlot.update({ where: { id: slot.id }, data: { captain: input.captain } });
    }
    // Somebody put on the other half's position is on that team now (#796).
    await recordSides(tx, b);
  });
  const view = await readBookingLineup({ userId: input.userId, bookingId: input.bookingId });
  if (!view) throw new BookingNotFoundForPlayersError();
  return view;
}

// ─── From a saved team ──────────────────────────────────────────────────

/** Not a team the caller made or plays in. */
export class LineupTeamNotFoundError extends Error {
  constructor() {
    super('Team not found');
    this.name = 'LineupTeamNotFoundError';
  }
}

/**
 * Side A from a saved team (#757, owner 2026-12-10): the team's size,
 * formation and kit; each of its players who is on the booking (or holds an
 * invitation to it) on their team position, with their number and the
 * captain's mark. Anybody else keeps their place unless a team player needs
 * it; the rest of side A reads «?». Side B keeps its formation and kit;
 * anybody standing there who now stands on side A leaves that place.
 *
 * Answers the lineup and the team's people on playerz who are NOT on the
 * booking, so the host can invite them.
 */
export async function lineupFromTeam(input: {
  userId: string;
  bookingId: string;
  teamId: string;
  now?: Date;
}): Promise<{ lineup: LineupView; notOnBooking: Array<{ userId: string; name: string | null }> }> {
  const team = await getTeam(input.userId, input.teamId);
  if (!team) throw new LineupTeamNotFoundError();
  // The size, formation and kit through the ordinary save: the same checks
  // (the booker, football, still open, the court holds the size).
  await saveBookingLineup({
    userId: input.userId,
    bookingId: input.bookingId,
    format: team.format,
    formationA: team.formation,
    kitA: team.kit,
    now: input.now,
  });

  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  const notOnBooking = await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, input.bookingId);
    if (!b || b.bookedByUserId !== input.userId) throw new BookingNotFoundForPlayersError();
    const here = new Set([
      ...(b.bookedByUserId ? [b.bookedByUserId] : []),
      ...b.participants.flatMap((p) => (p.userId ? [p.userId] : [])),
      ...b.held.map((h) => h.userId),
    ]);
    const lineup = await tx.bookingLineup.findUnique({
      where: { bookingId: b.id },
      select: { id: true },
    });
    if (!lineup) throw new BookingNotFoundForPlayersError();

    const placed = team.players.filter(
      (p): p is typeof p & { userId: string; index: number } =>
        p.userId !== null && p.index !== null && here.has(p.userId),
    );
    // The team's people take their team places. Anybody else keeps the place
    // they stand on (a position they asked for, #750) unless a team player
    // needs it: then it is freed, and they stand on the next free one when
    // the lineup is read. The team's people leave any other place first.
    if (placed.length > 0) {
      await tx.lineupSlot.updateMany({
        where: { tenantId, lineupId: lineup.id, userId: { in: placed.map((p) => p.userId) } },
        data: { userId: null, number: null, captain: false },
      });
      await tx.lineupSlot.updateMany({
        where: {
          tenantId,
          lineupId: lineup.id,
          side: 'A',
          index: { in: placed.map((p) => p.index) },
        },
        data: { userId: null, number: null, captain: false },
      });
      // One captain a side: the team's, when it has one here.
      if (placed.some((p) => p.captain)) {
        await tx.lineupSlot.updateMany({
          where: { tenantId, lineupId: lineup.id, side: 'A', captain: true },
          data: { captain: false },
        });
      }
    }
    for (const p of placed) {
      await tx.lineupSlot.updateMany({
        where: { tenantId, lineupId: lineup.id, side: 'A', index: p.index },
        data: { userId: p.userId, number: p.number, captain: p.captain },
      });
    }
    // The team's people are on side A of the game too (#796).
    await recordSides(tx, b);
    return team.players
      .filter((p) => p.userId !== null && !here.has(p.userId))
      .map((p) => ({ userId: p.userId!, name: p.name }));
  });

  const view = await readBookingLineup({ userId: input.userId, bookingId: input.bookingId });
  if (!view) throw new BookingNotFoundForPlayersError();
  return { lineup: view, notOnBooking };
}

// ─── Open play's part ───────────────────────────────────────────────────

/**
 * The slot an ask names, checked inside the booking's lock: on this booking's
 * lineup and free now. Null for an ask without a position.
 */
export async function slotForAsk(
  tx: PrismaClient,
  tenantId: string,
  bookingId: string,
  slotId: string | null | undefined,
): Promise<string | null> {
  if (!slotId) return null;
  const view = await buildView(tx, tenantId, bookingId, {
    viewerId: null,
    involved: false,
    isBooker: false,
  });
  const marker = view?.markers.find((m) => m.slotId === slotId);
  if (!marker) throw new LineupSlotNotFoundError();
  if (marker.kind !== 'OPEN') throw new LineupSlotNotFoundError();
  return slotId;
}

/**
 * An accepted player goes to the position they asked for, when nobody on the
 * booking stands there (an assignment of somebody who left is free).
 */
export async function placeAccepted(
  tx: PrismaClient,
  b: Pick<LockedBooking, 'tenantId' | 'bookedByUserId' | 'participants'>,
  slotId: string | null,
  userId: string,
): Promise<void> {
  if (!slotId) return;
  const tenantId = b.tenantId;
  const slot = await tx.lineupSlot.findFirst({
    where: { id: slotId, tenantId },
    select: { id: true, lineupId: true, userId: true },
  });
  if (!slot) return;
  const holder = slot.userId;
  if (holder && (holder === b.bookedByUserId || b.participants.some((p) => p.userId === holder))) {
    return;
  }
  const elsewhere = await tx.lineupSlot.findFirst({
    where: { tenantId, lineupId: slot.lineupId, userId },
    select: { id: true },
  });
  if (elsewhere) return;
  await tx.lineupSlot.update({ where: { id: slot.id }, data: { userId } });
}

// ─── Sharing ────────────────────────────────────────────────────────────

/** No lineup yet: the booker has not picked a size. */
export class LineupNotSetError extends Error {
  constructor() {
    super('This booking has no lineup yet.');
    this.name = 'LineupNotSetError';
  }
}

/** No game chat yet: it opens when the booker accepts the first player. */
export class LineupNoChatError extends Error {
  constructor() {
    super('The game chat opens once a player is accepted.');
    this.name = 'LineupNoChatError';
  }
}

/**
 * The booker posts the lineup into the game chat (#750, owner 2026-12-10): a
 * message in their own words and locale, carrying the booking, so every
 * member's card shows the lineup as it is now. Sent as any message is: the
 * same checks, rate limit and bell.
 */
export async function shareLineupToChat(input: {
  userId: string;
  bookingId: string;
}): Promise<{ conversationId: string; messageId: string }> {
  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  const found = await runInTenantContext(tenantId, (tx) =>
    tx.booking.findFirst({
      where: { id: input.bookingId, tenantId, bookedByUserId: input.userId },
      select: {
        lineup: { select: { format: true } },
        openGame: { select: { id: true, conversationId: true } },
      },
    }),
  );
  if (!found) throw new BookingNotFoundForPlayersError();
  if (!found.lineup) throw new LineupNotSetError();
  const game = found.openGame;
  if (!game?.conversationId) throw new LineupNoChatError();

  // guardrail-allow: cross-tenant — the booker's own locale, by their session id.
  const me = await runAsSuperuser((db) =>
    db.user.findUnique({ where: { id: input.userId }, select: { locale: true } }),
  );
  const text = await translateFor(me?.locale, 'messaging.lineupShare', {
    format: found.lineup.format,
  });
  const sent = await sendMessage(
    { kind: 'player', userId: input.userId },
    game.conversationId,
    text,
    null,
    { kind: 'lineup', bookingId: input.bookingId, gameId: game.id },
  );
  return { conversationId: game.conversationId, messageId: sent.id };
}
