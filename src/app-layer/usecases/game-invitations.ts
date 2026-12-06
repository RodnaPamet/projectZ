import type { GameInvitationStatus } from '@prisma/client';

import {
  BookingFullError,
  BookingNotFoundForPlayersError,
  BookingPlayersClosedError,
  freePosition,
  insertParticipant,
  isOpenForPlayers,
  lockBooking,
  locateAsBooker,
  onBookingPlayersChanged,
  requirePlayerAccount,
} from '@/app-layer/usecases/booking-players';
import { notifyGameInvited } from '@/app-layer/usecases/booking-notifications';
import { assertMayBookOnline } from '@/app-layer/usecases/booking-rules';
import { blockedEitherWay } from '@/app-layer/usecases/messaging-directory';
import { assertPhoneConfirmed } from '@/app-layer/usecases/phone-verification';
import { appendAuditEntry, AUDIT_ACTIONS } from '@/lib/audit';
import { PLAYING_KINDS } from '@/lib/auth/account-kind';
import { playerCancellableUntil, playerMayCancel } from '@/lib/booking/cutoff';
import { runAsSuperuser, runInTenantContext } from '@/lib/db/rls-middleware';
import { avatarUrlOf } from '@/lib/media/avatar-url';

/**
 * INVITATIONS TO A GAME, FOR PLAYERS FOUND BY NAME (#742, «Близък кръг» part B).
 *
 * Owner decisions 2026-12-06: a host adds a circle member or a co-player
 * straight away (`addCoPlayer`); a player they found by name gets an
 * invitation instead, because nobody lands on a stranger's booking without
 * saying yes. Their place is held, with a push, until they answer.
 *
 * ═══ THE HELD PLACE ═══
 *
 * A PENDING invitation holds a court position. The booking's lock counts it
 * as taken (`LockedBooking.held`), so a link, a co-player or an open-play
 * accept cannot take it, and accepting puts the player in exactly that place
 * (`insertParticipant`). Every "places left" count subtracts it.
 *
 * ═══ WHEN IT ENDS ═══
 *
 * - Accepted: the player is on the booking, and the booker is told.
 * - Declined: the place is free again. The booker may invite them again
 *   later (owner 2026-12-06); the same row goes back to PENDING.
 * - Cancelled by the booker: the place is free; the player is not told.
 * - Lapsed: nobody answered before the club's cancellation cutoff, like an
 *   open-play request. From then on it holds nothing, whether or not the
 *   sweep (`lapseGameInvitations`, every 5 minutes) has written LAPSED yet.
 *   Inviting is closed from the cutoff on too: a late answer could not keep
 *   the place.
 *
 * ═══ WHO MAY BE INVITED ═══
 *
 * A playing account (player or coach), not deleted, never the booker, never
 * somebody in a block with them either way. A refusal reads "not found", as
 * the circle's does: a block is not something to learn by asking.
 */

export class GameInvitationPlayerNotFoundError extends Error {
  constructor() {
    super('Player not found');
    this.name = 'GameInvitationPlayerNotFoundError';
  }
}

export class GameInvitationNotFoundError extends Error {
  constructor() {
    super('Invitation not found');
    this.name = 'GameInvitationNotFoundError';
  }
}

/** Answered, cancelled, lapsed, or its booking no longer takes players. */
export class GameInvitationClosedError extends Error {
  constructor() {
    super('This invitation can no longer be answered.');
    this.name = 'GameInvitationClosedError';
  }
}

/** Past the club's cancellation cutoff: an invitation could not hold the place. */
export class GameInvitationTooLateError extends Error {
  constructor() {
    super('Too close to the start to invite: add a player you know instead.');
    this.name = 'GameInvitationTooLateError';
  }
}

export interface SentInvitation {
  invitationId: string;
  /** PENDING, or ON_BOOKING when the player is on it already. */
  state: 'PENDING' | 'ON_BOOKING';
  /** The place it holds while PENDING. */
  position: number | null;
}

/**
 * The booker invites `inviteeId`. Idempotent: inviting somebody whose
 * invitation waits answers the same one, and nobody is told twice. Asking
 * again after a decline, a cancel or a lapse sends it anew.
 */
export async function inviteToGame(input: {
  userId: string;
  bookingId: string;
  inviteeId: string;
  now?: Date;
}): Promise<SentInvitation> {
  const now = input.now ?? new Date();
  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  if (input.inviteeId === input.userId) throw new GameInvitationPlayerNotFoundError();
  await requireInvitable(input.userId, input.inviteeId);

  const result = await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, input.bookingId);
    if (!b || b.bookedByUserId !== input.userId) throw new BookingNotFoundForPlayersError();
    const on = b.participants.find((p) => p.userId === input.inviteeId);
    if (on)
      return { sent: null, answer: { invitationId: '', state: 'ON_BOOKING', position: null } };
    if (!isOpenForPlayers(b, now)) throw new BookingPlayersClosedError();
    if (!playerMayCancel(b.startTs, b.cutoffHours, now)) throw new GameInvitationTooLateError();

    const waiting = b.held.find((h) => h.userId === input.inviteeId);
    if (waiting) {
      return {
        sent: null,
        answer: { invitationId: waiting.id, state: 'PENDING', position: waiting.position },
      };
    }
    const position = freePosition(b);
    if (position === null) throw new BookingFullError(b.capacity);

    const fields = {
      inviterId: input.userId,
      status: 'PENDING' as const,
      position,
      invitedAt: now,
      answeredAt: null,
      participantId: null,
    };
    // One row per (booking, player): a lapsed one past the cutoff is still
    // PENDING until the sweep, and is sent anew here like any other.
    const row = await tx.gameInvitation.upsert({
      where: { bookingId_inviteeId: { bookingId: b.id, inviteeId: input.inviteeId } },
      create: { tenantId, bookingId: b.id, inviteeId: input.inviteeId, ...fields },
      update: fields,
      select: { id: true },
    });
    await appendAuditEntry(tx, {
      tenantId,
      actorUserId: input.userId,
      entity: 'GameInvitation',
      entityId: row.id,
      action: AUDIT_ACTIONS.GAME_INVITATION_SENT,
      details: `Invited a player to booking ${b.id}`,
      detailsJson: { category: 'booking', bookingId: b.id, position },
    });
    return {
      sent: row.id,
      answer: { invitationId: row.id, state: 'PENDING', position },
    };
  });

  if (result.sent) await notifyGameInvited({ tenantId, invitationId: result.sent });
  return result.answer as SentInvitation;
}

/** The booker takes an invitation back: its place is free. Idempotent; the player is not told. */
export async function cancelGameInvitation(input: {
  userId: string;
  bookingId: string;
  invitationId: string;
}): Promise<void> {
  const tenantId = await locateAsBooker(input.userId, input.bookingId);
  await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, input.bookingId);
    if (!b || b.bookedByUserId !== input.userId) throw new BookingNotFoundForPlayersError();
    const ended = await tx.gameInvitation.updateMany({
      where: { id: input.invitationId, tenantId, bookingId: b.id, status: 'PENDING' },
      data: { status: 'CANCELLED', position: null, answeredAt: new Date() },
    });
    if (ended.count > 0) {
      await appendAuditEntry(tx, {
        tenantId,
        actorUserId: input.userId,
        entity: 'GameInvitation',
        entityId: input.invitationId,
        action: AUDIT_ACTIONS.GAME_INVITATION_CANCELLED,
        details: `Took back an invitation to booking ${b.id}`,
        detailsJson: { category: 'booking', bookingId: b.id },
      });
    }
  });
}

export interface MyInvitation {
  invitationId: string;
  bookingId: string;
  invitedAt: Date;
  /** Answer by then: the club's cancellation cutoff. */
  answerBy: Date;
  inviter: { name: string | null; avatarUrl: string | null };
  sport: string;
  venueName: string;
  venueCity: string;
  courtName: string;
  startTs: Date;
  endTs: Date;
  timezone: string;
  capacity: number;
  /** Who plays so far, the booker included. */
  playersCount: number;
}

/**
 * The invitations waiting for the caller's answer, across every club, soonest
 * game first. Only the ones still answerable: before the cutoff, on a booking
 * that still takes players.
 */
export async function myGameInvitations(
  userId: string,
  opts: { now?: Date } = {},
): Promise<MyInvitation[]> {
  const now = opts.now ?? new Date();
  // guardrail-allow: cross-tenant — the caller's own invitations at every
  // club, by their session id, as "my requests" reads open play.
  const rows = await runAsSuperuser((db) =>
    db.gameInvitation.findMany({
      where: {
        inviteeId: userId,
        status: 'PENDING',
        booking: { status: { in: ['PENDING', 'CONFIRMED'] }, startTs: { gt: now } },
      },
      take: 100,
      select: {
        id: true,
        inviterId: true,
        invitedAt: true,
        booking: {
          select: {
            id: true,
            startTs: true,
            endTs: true,
            bookedByUserId: true,
            _count: { select: { participants: true } },
            resource: {
              select: {
                name: true,
                sport: true,
                capacity: true,
                venue: {
                  select: { name: true, city: true, timezone: true, cancellationCutoffHours: true },
                },
              },
            },
          },
        },
      },
      orderBy: { booking: { startTs: 'asc' } },
    }),
  );
  const open = rows.filter((r) =>
    playerMayCancel(r.booking.startTs, r.booking.resource.venue.cancellationCutoffHours, now),
  );
  if (open.length === 0) return [];

  const inviterIds = [...new Set(open.map((r) => r.inviterId))];
  // guardrail-allow: cross-tenant — the public name and picture of whoever invited the caller.
  const inviters = await runAsSuperuser((db) =>
    db.user.findMany({
      where: { id: { in: inviterIds }, deletedAt: null },
      select: { id: true, name: true, avatarUrl: true },
      take: inviterIds.length,
    }),
  );
  const byId = new Map(inviters.map((u) => [u.id, u]));
  return open.map((r) => {
    const v = r.booking.resource.venue;
    const inviter = byId.get(r.inviterId);
    return {
      invitationId: r.id,
      bookingId: r.booking.id,
      invitedAt: r.invitedAt,
      answerBy: playerCancellableUntil(r.booking.startTs, v.cancellationCutoffHours),
      inviter: { name: inviter?.name ?? null, avatarUrl: avatarUrlOf(inviter?.avatarUrl) },
      sport: r.booking.resource.sport,
      venueName: v.name,
      venueCity: v.city,
      courtName: r.booking.resource.name,
      startTs: r.booking.startTs,
      endTs: r.booking.endTs,
      timezone: v.timezone,
      capacity: r.booking.resource.capacity,
      playersCount: (r.booking.bookedByUserId ? 1 : 0) + r.booking._count.participants,
    };
  });
}

/**
 * The invited player answers. Yes puts them in the held place, and the
 * booker is told; no frees it. Answering again the same way is harmless.
 */
export async function answerGameInvitation(input: {
  userId: string;
  invitationId: string;
  accept: boolean;
  now?: Date;
}): Promise<{ bookingId: string; status: GameInvitationStatus }> {
  const now = input.now ?? new Date();
  // guardrail-allow: cross-tenant — one invitation to the caller, by its id,
  // to find its club before binding it.
  const found = await runAsSuperuser((db) =>
    db.gameInvitation.findFirst({
      where: { id: input.invitationId, inviteeId: input.userId },
      select: { tenantId: true, bookingId: true },
    }),
  );
  if (!found) throw new GameInvitationNotFoundError();
  const { tenantId, bookingId } = found;

  const result = await runInTenantContext(tenantId, async (tx) => {
    const b = await lockBooking(tx, tenantId, bookingId);
    if (!b) throw new GameInvitationNotFoundError();
    const inv = await tx.gameInvitation.findFirst({
      where: { id: input.invitationId, tenantId, inviteeId: input.userId },
      select: { id: true, status: true },
    });
    if (!inv) throw new GameInvitationNotFoundError();
    // Said already: the same answer again is harmless.
    if (inv.status === (input.accept ? 'ACCEPTED' : 'DECLINED')) {
      return { status: inv.status, participantId: null };
    }
    const held = b.held.find((h) => h.id === inv.id);
    if (inv.status !== 'PENDING' || !held || !isOpenForPlayers(b, now)) {
      throw new GameInvitationClosedError();
    }

    if (!input.accept) {
      await tx.gameInvitation.update({
        where: { id: inv.id },
        data: { status: 'DECLINED', position: null, answeredAt: now },
      });
      return { status: 'DECLINED' as const, participantId: null };
    }

    await requirePlayerAccount(tx, input.userId);
    // Accepting is joining a game: the confirmed phone (#500) and the club's
    // no-show block, as asking to join one is.
    await assertPhoneConfirmed(input.userId, tx);
    await assertMayBookOnline(tx, tenantId, input.userId, now);
    const added = await insertParticipant(tx, b, input.userId);
    if (added.joined && added.participantId) {
      await appendAuditEntry(tx, {
        tenantId,
        actorUserId: input.userId,
        entity: 'BookingParticipant',
        entityId: added.participantId,
        action: AUDIT_ACTIONS.BOOKING_PLAYER_JOINED,
        details: `Joined booking ${b.id} by invitation`,
        detailsJson: {
          category: 'booking',
          bookingId: b.id,
          via: 'invitation',
          invitationId: inv.id,
        },
      });
    }
    return {
      status: 'ACCEPTED' as const,
      participantId: added.joined ? added.participantId : null,
    };
  });

  if (result.participantId) {
    await onBookingPlayersChanged({
      type: 'joined',
      tenantId,
      bookingId,
      userId: input.userId,
      participantId: result.participantId,
      via: 'invitation',
    });
  }
  return { bookingId, status: result.status };
}

// ─── The lapse sweep ────────────────────────────────────────────────────

export const INVITATION_LAPSE_BATCH = 500;

/**
 * Every invitation still waiting at its club's cutoff lapses, and lets go of
 * its place. Nobody is told: the booker sees the place free, and the player's
 * list no longer shows it. Run with the open-play sweep, every 5 minutes.
 */
export async function lapseGameInvitations(opts: { now?: Date } = {}): Promise<{ lapsed: number }> {
  const now = opts.now ?? new Date();
  // guardrail-allow: cross-tenant — the sweep runs for every club at once, as
  // the open-play lapse does; it touches PENDING rows only.
  const lapsed = await runAsSuperuser(
    (db) =>
      db.$executeRaw`
      UPDATE "game_invitation"
         SET status = 'LAPSED', position = NULL, "answeredAt" = ${now}, "updatedAt" = ${now}
       WHERE id IN (
         SELECT i.id
           FROM "game_invitation" i
           JOIN "booking" b ON b.id = i."bookingId"
           JOIN "court" r ON r.id = b."resourceId"
           JOIN "venue" v ON v.id = r."venueId"
          WHERE i.status = 'PENDING'
            AND b."startTs" - make_interval(hours => v."cancellationCutoffHours") < ${now}
          ORDER BY i."invitedAt"
          LIMIT ${INVITATION_LAPSE_BATCH}
          FOR UPDATE OF i SKIP LOCKED
       )
         AND status = 'PENDING'`,
  );
  return { lapsed };
}

// ─── Helpers ────────────────────────────────────────────────────────────

/** A playing account, not deleted, no block either way: else "not found". */
async function requireInvitable(bookerId: string, inviteeId: string): Promise<void> {
  // guardrail-allow: cross-tenant — whether the invitee is a playing account
  // and whether a block stands between the two: identity checks only.
  const ok = await runAsSuperuser(async (db) => {
    const other = await db.user.findFirst({
      where: { id: inviteeId, accountKind: { in: [...PLAYING_KINDS] }, deletedAt: null },
      select: { id: true },
    });
    if (!other) return false;
    return !(await blockedEitherWay(db, bookerId)).includes(inviteeId);
  });
  if (!ok) throw new GameInvitationPlayerNotFoundError();
}
