import { Prisma, type PrismaClient, type ResourceType } from '@prisma/client';

import { listUpcomingBookingsForUser } from '@/app-layer/repositories/booking';
import { tombstoneEmail } from '@/lib/account/deleted-user';
import { bookingCutoffHours, playerCancellableUntil, playerMayCancel } from '@/lib/booking/cutoff';
import { runAsSuperuser } from '@/lib/db/rls-middleware';
import { DEFAULT_LOCALE } from '@/lib/i18n/locales';
import { purgeAvatarObjects } from '@/lib/media/avatar-objects';
import { getMediaStorage } from '@/lib/media/storage';
import { decryptField } from '@/lib/security/encryption';
import { revokeGoogleCalendarGrant } from './google-calendar';
import { logger } from '@/lib/observability/logger';

import { carryNoShowStanding } from './no-show-carry';
import { recomputeVenueRating } from './reviews';

/**
 * Deleting an account (#370, owner decisions 2026-10-08).
 *
 *   1. A player or coach with upcoming bookings cancels them first: the ones
 *      they booked and the ones they were added to. Inside a club's
 *      cancellation cutoff they cannot cancel, so they wait until it has been
 *      played. A club never loses a booking without notice.
 *   2. Deletion happens at once and cannot be undone. Past bookings stay in
 *      the club's records as "Изтрит потребител", because the club's
 *      statements and the platform fee are computed from them.
 *   3. A CLUB account cannot delete itself. It asks through the contact form
 *      and the platform deletes it.
 *   4. A COACH account is a player's case: the coach module does not exist yet.
 *   5. Unused credit at a club is lost with the account. The person is told
 *      how much, at which club, and may still delete (#370 review: warn, then
 *      allow).
 *   6. A no-show standing is not escaped by deleting the account: what still
 *      counts at each club carries to the next account made with the same
 *      address, for as long as it would have counted (#370 review, P53).
 *
 * What happens to every table is decided, with the reason, in
 * src/lib/account/deletion-plan.ts; `deleteAccount` below is that list in code,
 * in ONE transaction, and tests/integration/account-deletion.test.ts holds the
 * two to each other.
 *
 * ═══ ONE CODE PATH ═══
 *
 * The person (`DELETE /api/v1/me`) and the operator (`scripts/delete-account.ts`,
 * for a deletion asked for by email) both call `deleteAccount` with a handle
 * bound to app_superuser. The rules are checked inside it, not by the callers,
 * so neither path can skip one.
 *
 * ═══ WHY THIS BINDS SUPERUSER ═══
 *
 * A person's rows sit at every club they played at, under tenant-scoped RLS,
 * and on owner-only tables keyed on `app.user_id`. There is no binding that
 * means "this person, everywhere". Every statement is keyed on the one user id,
 * which the route takes from a verified session and the script from the
 * address the operator typed, and the transaction starts by locking that row.
 */

/** Most upcoming bookings one refusal lists; the rule counts them all. */
export const UPCOMING_LISTED = 25;

/** What the profile page and the refusal say about one upcoming booking. */
export interface UpcomingBooking {
  bookingId: string;
  venueName: string;
  courtName: string;
  resourceType: ResourceType;
  timezone: string;
  startTs: Date;
  endTs: Date;
  /** The person's side of it: they booked it, or were added to it. */
  role: 'BOOKER' | 'PARTICIPANT';
  /**
   * What frees the account, now: `cancel` (the booker, before the club's
   * cutoff), `leave` (an added player, before the start), or `wait` (too late
   * for either: it has to be played first).
   */
  cure: 'cancel' | 'leave' | 'wait';
  /** The last moment the booker may cancel it in the app (#354). */
  cancellableUntil: Date;
  /**
   * From when deletion becomes possible if nothing is done: the moment the
   * booking is over. Always set; the profile page says it for `wait`.
   */
  deletableFrom: Date;
}

/**
 * Unused credit at one club, which the account loses when it is deleted. The
 * owner's decision (#370 review): warn, then allow. The ledger itself is kept,
 * naming the tombstone (deletion-plan.ts); the balance is simply nobody's.
 */
export interface ClubCredit {
  tenantId: string;
  club: string;
  /** Positive: a club with nothing left, or a debt, is not listed. */
  balanceCents: number;
}

export type DeletionStanding =
  | { kind: 'allowed'; credit: ClubCredit[] }
  | { kind: 'club' }
  | {
      kind: 'blocked';
      bookings: UpcomingBooking[];
      total: number;
      /**
       * Upcoming lessons the account TEACHES (#377): a coach cancels them, or
       * waits them out, before the account can go. The lessons it BOOKED as a
       * player are among `bookings`, as any court booking is.
       */
      lessons: number;
      /**
       * Tournaments the account is entered in, as entrant or partner, and not
       * yet over (#579): withdraw from them first.
       */
      tournaments: number;
      credit: ClubCredit[];
    };

/** A CLUB account, or one that runs a club: deleted by the platform on request. */
export class ClubAccountDeletionRefusedError extends Error {
  constructor() {
    super(
      'A club account is not deleted from the app. Ask through the contact form on playerz.bg and the platform deletes it.',
    );
    this.name = 'ClubAccountDeletionRefusedError';
  }
}

/** Upcoming bookings first: cancel or leave them, or wait until they are played. */
export class UpcomingBookingsError extends Error {
  constructor(
    readonly bookings: UpcomingBooking[],
    readonly total: number,
    /** Upcoming lessons the account teaches (#377). */
    readonly lessons = 0,
    /** Tournaments the account is entered in, not yet over (#579). */
    readonly tournaments = 0,
  ) {
    super(
      `The account still has ${total} upcoming booking(s), ${lessons} lesson(s) to teach and ${tournaments} tournament entr(y/ies). Cancel them, leave the ones you were added to, withdraw from the tournaments, and try again.`,
    );
    this.name = 'UpcomingBookingsError';
  }
}

/** No such account, or it was deleted already. */
export class AccountNotFoundForDeletionError extends Error {
  constructor() {
    super('No such account.');
    this.name = 'AccountNotFoundForDeletionError';
  }
}

/** The rows a deletion changed, by plan entry: what the operator's dry run prints. */
export type DeletionSummary = Record<string, number>;

const CLUB_ROLES = ['OWNER', 'MANAGER', 'STAFF'] as const;

const REVOKE_REASON = 'The account was deleted by its holder (#370).';
const REVOKE_REASON_OPERATOR = 'The account was deleted by the platform, on request (#370).';

function describeUpcoming(
  rows: Awaited<ReturnType<typeof listUpcomingBookingsForUser>>,
  userId: string,
  now: Date,
): UpcomingBooking[] {
  return rows.map((b) => {
    const role = b.bookedByUserId === userId ? 'BOOKER' : 'PARTICIPANT';
    const cutoff = bookingCutoffHours(
      b.resource.venue.cancellationCutoffHours,
      b.lesson?.cancelCutoffHours,
    );
    const cure =
      role === 'BOOKER'
        ? playerMayCancel(b.startTs, cutoff, now)
          ? 'cancel'
          : 'wait'
        : b.startTs.getTime() > now.getTime()
          ? 'leave'
          : 'wait';
    return {
      bookingId: b.id,
      venueName: b.resource.venue.name,
      courtName: b.resource.name,
      resourceType: b.resource.resourceType,
      timezone: b.resource.venue.timezone,
      startTs: b.startTs,
      endTs: b.endTs,
      role,
      cure,
      cancellableUntil: playerCancellableUntil(b.startTs, cutoff),
      deletableFrom: b.endTs,
    };
  });
}

/**
 * Whether the account still runs a club, so deleting it is refused.
 *
 *   by the person   a CLUB account never deletes itself (owner decision 3,
 *                   #370), and nobody deletes themselves out of a club role
 *   by the operator a club account may be deleted once every club it runs is
 *                   CLOSED (#459: `npm run retire:club` closes it first, with
 *                   its bookings cancelled and its records kept)
 *
 * A role at a CLOSED club no longer counts: that club takes no bookings and
 * reopens for nobody, so the membership is history, not a job.
 */
async function runsAClub(
  db: PrismaClient,
  userId: string,
  kind: string | null,
  by: 'self' | 'operator',
): Promise<boolean> {
  if (kind === 'CLUB' && by === 'self') return true;
  const roles = await db.tenantMembership.count({
    where: {
      userId,
      status: 'ACTIVE',
      role: { in: [...CLUB_ROLES] },
      tenant: { status: { not: 'CLOSED' } },
    },
  });
  return roles > 0;
}

async function upcoming(db: PrismaClient, userId: string, now: Date) {
  const rows = await listUpcomingBookingsForUser(db, { userId, now, take: UPCOMING_LISTED + 1 });
  // The rule counts every one; the list names the first UPCOMING_LISTED.
  const total =
    rows.length > UPCOMING_LISTED
      ? await db.booking.count({
          // guardrail-allow: cross-tenant — the person's own bookings, by their id.
          where: {
            OR: [{ bookedByUserId: userId }, { participants: { some: { userId } } }],
            status: { in: ['PENDING', 'CONFIRMED'] },
            endTs: { gt: now },
          },
        })
      : rows.length;
  // The lessons this account TEACHES (#377, decision 8: a coach cancels until
  // the start). `active` is the lesson's booking still holding its court; a
  // cancelled or played one no longer counts.
  // guardrail-allow: cross-tenant — the person's own lessons, at every club.
  const lessons = await db.coachLesson.count({
    where: { coachUserId: userId, active: true, endTs: { gt: now } },
  });
  // The tournaments it is entered in (#579), as entrant or partner, live and
  // not yet over: the entrant or the partner withdraws until it starts.
  // guardrail-allow: cross-tenant — the person's own entries, at every club.
  const tournaments = await db.tournamentEntry.count({
    where: {
      OR: [{ playerUserId: userId }, { partnerUserId: userId }],
      status: { in: ['PENDING', 'CONFIRMED'] },
      tournament: { status: { in: ['DRAFT', 'REGISTRATION', 'IN_PROGRESS'] } },
    },
  });
  return {
    bookings: describeUpcoming(rows.slice(0, UPCOMING_LISTED), userId, now),
    total,
    lessons,
    tournaments,
  };
}

/**
 * The person's positive credit at each club, by club name. The balance is the
 * sum of the ledger's deltas, as the club's players list reads it.
 */
async function creditAtClubs(db: PrismaClient, userId: string): Promise<ClubCredit[]> {
  // guardrail-allow: cross-tenant — the person's own credit, at every club.
  const sums = await db.creditLedgerEntry.groupBy({
    by: ['tenantId'],
    where: { userId },
    _sum: { deltaCents: true },
  });
  const positive = sums.filter((s) => (s._sum.deltaCents ?? 0) > 0);
  if (positive.length === 0) return [];
  // guardrail-allow: cross-tenant — the names of the clubs that hold it.
  const clubs = await db.venueOrg.findMany({
    where: { id: { in: positive.map((s) => s.tenantId) } },
    select: { id: true, name: true },
    take: positive.length,
  });
  const names = new Map(clubs.map((c) => [c.id, c.name]));
  return positive
    .map((s) => ({
      tenantId: s.tenantId,
      club: names.get(s.tenantId) ?? '',
      balanceCents: s._sum.deltaCents ?? 0,
    }))
    .sort((a, b) => a.club.localeCompare(b.club, 'bg'));
}

/**
 * May this account delete itself now, and if not, why: what the profile page
 * draws. Read-only. `deleteAccount` decides again, under the row lock.
 *
 * Credit never blocks it: it is listed, so the person is told what they lose.
 */
export async function deletionStanding(
  db: PrismaClient,
  userId: string,
  now: Date = new Date(),
  by: 'self' | 'operator' = 'self',
): Promise<DeletionStanding> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { accountKind: true, deletedAt: true },
  });
  if (!user || user.deletedAt) throw new AccountNotFoundForDeletionError();
  if (await runsAClub(db, userId, user.accountKind, by)) return { kind: 'club' };
  const { bookings, total, lessons, tournaments } = await upcoming(db, userId, now);
  const credit = await creditAtClubs(db, userId);
  return total > 0 || lessons > 0 || tournaments > 0
    ? { kind: 'blocked', bookings, total, lessons, tournaments, credit }
    : { kind: 'allowed', credit };
}

/** `deletionStanding` for the signed-in person, bound as the deletion is. */
export async function readMyDeletionStanding(userId: string): Promise<DeletionStanding> {
  return runAsSuperuser((db) => deletionStanding(db, userId));
}

/**
 * Delete the account, inside the caller's transaction (bound to
 * app_superuser): every rule checked, then every table, then the tombstone.
 *
 * Throws, writing nothing, for a club account
 * (`ClubAccountDeletionRefusedError`), an account with an upcoming booking
 * (`UpcomingBookingsError`) or one that does not exist or is already deleted
 * (`AccountNotFoundForDeletionError`).
 */
export async function deleteAccount(
  db: PrismaClient,
  input: { userId: string; by: 'self' | 'operator'; now?: Date },
): Promise<DeletionSummary> {
  const { userId } = input;
  const now = input.now ?? new Date();
  const summary: DeletionSummary = {};
  const count = (key: string, n: number) => {
    if (n > 0) summary[key] = (summary[key] ?? 0) + n;
  };

  // ═══ 1. LOCK THE PERSON, THEN DECIDE ═══
  //
  // FOR UPDATE on the app_user row, before anything is read: every writer of a
  // booking, a place on one, a series or a membership takes FOR KEY SHARE on
  // the same row (P52's `account_not_deleted`), so none can slip a booking in
  // between the check below and the commit.
  const [locked] = await db.$queryRaw<
    Array<{
      id: string;
      email: string;
      accountKind: string | null;
      deletedAt: Date | null;
      phoneHash: string | null;
    }>
  >`SELECT id, email, "accountKind"::text AS "accountKind", "deletedAt", "phoneHash"
      FROM app_user WHERE id = ${userId} FOR UPDATE`;
  if (!locked || locked.deletedAt) throw new AccountNotFoundForDeletionError();

  if (await runsAClub(db, userId, locked.accountKind, input.by)) {
    throw new ClubAccountDeletionRefusedError();
  }

  const pending = await upcoming(db, userId, now);
  if (pending.total > 0 || pending.lessons > 0 || pending.tournaments > 0) {
    throw new UpcomingBookingsError(
      pending.bookings,
      pending.total,
      pending.lessons,
      pending.tournaments,
    );
  }

  // ═══ 2. PLATFORM AUTHORITY ENDS WITH THE ACCOUNT ═══
  //
  // A grant row is never deleted (P31's trigger refuses it), so a live one is
  // revoked: the only change its trigger admits.
  count(
    'PlatformAdminGrant.revoked',
    // guardrail-allow: cross-tenant — the person's own grant; it names no club.
    (
      await db.platformAdminGrant.updateMany({
        where: { userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedByUserId: userId,
          revokeReason: input.by === 'self' ? REVOKE_REASON : REVOKE_REASON_OPERATOR,
        },
      })
    ).count,
  );

  // ═══ 3. SIGNING IN: EVERY SESSION, EVERY CREDENTIAL ═══
  //
  // guardrail-allow: cross-tenant — the person's own sessions and credentials,
  // by their id; a session row's tenant is only the club it last addressed.
  count('UserSession', (await db.userSession.deleteMany({ where: { userId } })).count);
  count(
    // guardrail-allow: cross-tenant — the person's own reset tokens.
    'PasswordResetToken',
    (await db.passwordResetToken.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own recovery codes.
    'MfaRecoveryCode',
    (await db.mfaRecoveryCode.deleteMany({ where: { userId } })).count,
  );

  // The security log's addresses go last, after the tombstone (step 10): P52's
  // trigger admits that one update only for an account already deleted.

  // ═══ 4. THE PERSON'S OWN DATA ═══
  count('PlayerProfile', (await db.playerProfile.deleteMany({ where: { userId } })).count);
  count('PlayerSportLevel', (await db.playerSportLevel.deleteMany({ where: { userId } })).count);
  count('DeviceToken', (await db.deviceToken.deleteMany({ where: { userId } })).count);
  count(
    // guardrail-allow: cross-tenant — the person's own hearts (#672), by their id.
    'FavouriteVenue',
    (await db.favouriteVenue.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own Google Calendar grant
    // (owner 2026-11-14), by their id. Revoked at Google after the commit.
    'GoogleCalendarConnection',
    (await db.googleCalendarConnection.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own consent states, by their id.
    'CalendarOAuthState',
    (await db.calendarOAuthState.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own assistant turns (#704), by their id.
    'AssistantTurn',
    (await db.assistantTurn.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own assistant conversations (#704).
    'AssistantConversation',
    (await db.assistantConversation.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — what the assistant remembered about the person (#704).
    'AssistantMemoryFact',
    (await db.assistantMemoryFact.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own assistant spend rows (#704).
    'AssistantSpend',
    (await db.assistantSpend.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own browsers, by their id.
    'PushSubscription',
    (await db.pushSubscription.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own email, by their id.
    'EmailOutbox',
    (await db.emailOutbox.deleteMany({ where: { userId } })).count,
  );

  // Other people's bell rows that name this person (#358, #416). Their copy
  // carries the name:
  //
  //   joined, left    to the booker, naming the player: "{name} напусна играта"
  //   added, removed  to the player, naming the booker: "{name} ви добави в игра"
  //
  // A joined or left row is keyed `booking:<bookingId>:<event>:<placeId>`
  // (booking-notifications.ts). The place is often gone by now: leaving and
  // being removed delete it, and the profile page tells a blocked player to
  // leave their games first. So the person's places are read from the club's
  // audit log as well, which keeps them: a place they joined by link or left
  // (they are the actor), or one the booker took them off (`removedUserId`).
  // Every row names its booking, which is how the bell rows are found.
  count(
    'Notification.namingTheAccount',
    await db.$executeRaw`
      WITH places AS (
        SELECT p.id AS place, p."bookingId" AS booking
          FROM booking_participant p
         WHERE p."userId" = ${userId}
        UNION
        SELECT a."entityId", a."detailsJson" ->> 'bookingId'
          FROM audit_entry a
         WHERE a.entity = 'BookingParticipant'
           AND (
             (a.action IN ('BOOKING_PLAYER_JOINED', 'BOOKING_PLAYER_LEFT')
               AND a."actorUserId" = ${userId})
             OR (a.action = 'BOOKING_PLAYER_REMOVED'
               AND a."detailsJson" ->> 'removedUserId' = ${userId})
           )
      )
      DELETE FROM notification n
       USING places
       WHERE n."userId" <> ${userId}
         AND n."refType" = 'booking'
         AND n."refId" = places.booking
         AND n.kind IN ('BOOKING_PLAYER_JOINED', 'BOOKING_PLAYER_LEFT')
         AND split_part(n."dedupeKey", ':', 4) = places.place`,
  );
  // The booker's side: every added or removed row on a booking they made.
  count(
    'Notification.namingTheAccount',
    await db.$executeRaw`
      DELETE FROM notification n
       WHERE n."userId" <> ${userId}
         AND n."refType" = 'booking'
         AND n.kind IN ('BOOKING_PLAYER_ADDED', 'BOOKING_PLAYER_REMOVED')
         AND n."refId" IN (SELECT id FROM booking WHERE "bookedByUserId" = ${userId})`,
  );
  // Open play (#376): a booker's bell row about this person's request to join
  // names them ("{name} иска да играе с вас"). Every row about one of their
  // requests, to anybody else; the requests themselves go in step 6.
  count(
    'Notification.namingTheAccount',
    await db.$executeRaw`
      DELETE FROM notification n
       USING open_game_request q
       WHERE q."userId" = ${userId}
         AND n."userId" <> ${userId}
         AND n."refType" = 'open_game_request'
         AND n."refId" = q.id`,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own bell, by their id.
    'Notification',
    (await db.notification.deleteMany({ where: { userId } })).count,
  );

  // ═══ 5. CLUBS ═══
  //
  // First the no-show standing, while the clubs' lifted blocks are still
  // there to read: what still counts at each club waits for the next account
  // made with this address (P53, owner decision: "carry the no-show block
  // over"). Nothing is kept when nothing counts.
  // The number the account had confirmed carries it too (#500): a new address
  // with the same phone takes the standing over.
  count(
    'NoShowCarry',
    await carryNoShowStanding(db, {
      userId,
      email: locked.email,
      phoneFingerprint: locked.phoneHash,
      now,
    }),
  );
  count('TenantMembership', (await db.tenantMembership.deleteMany({ where: { userId } })).count);
  count(
    'TenantMembership.invitedBy',
    (
      await db.tenantMembership.updateMany({
        where: { invitedById: userId },
        data: { invitedById: null },
      })
    ).count,
  );
  count(
    'Invite',
    // guardrail-allow: cross-tenant — invitations addressed to this person, at any club.
    // In any case: a club types the address, and MARIA@ is still Maria.
    (
      await db.invite.deleteMany({
        where: { email: { equals: locked.email, mode: 'insensitive' } },
      })
    ).count,
  );
  count(
    'Invite.invitedBy',
    // guardrail-allow: cross-tenant — invitations this person sent, at any club.
    (await db.invite.updateMany({ where: { invitedById: userId }, data: { invitedById: null } }))
      .count,
  );
  count(
    'ApiKey.createdBy',
    // guardrail-allow: cross-tenant — keys this person made, at any club.
    (
      await db.apiKey.updateMany({
        where: { createdByUserId: userId },
        data: { createdByUserId: null },
      })
    ).count,
  );
  count(
    'PlayerVenueRelationship',
    // guardrail-allow: cross-tenant — every club's notes on this person, by their id.
    (await db.playerVenueRelationship.deleteMany({ where: { playerUserId: userId } })).count,
  );
  count(
    'PlayerVenueRelationship.clearedBy',
    // guardrail-allow: cross-tenant — blocks this person lifted as staff, at any club.
    (
      await db.playerVenueRelationship.updateMany({
        where: { noShowBlockClearedByUserId: userId },
        data: { noShowBlockClearedByUserId: null },
      })
    ).count,
  );

  // ═══ 6. BOOKINGS STAY; WHAT NAMES THE PERSON ON THEM GOES ═══
  count(
    'Booking.scrubbed',
    // guardrail-allow: cross-tenant — the bookings this person booked, at every club.
    (
      await db.booking.updateMany({
        where: {
          bookedByUserId: userId,
          OR: [
            { guestName: { not: null } },
            { guestPhone: { not: null } },
            { guestEmail: { not: null } },
            { notes: { not: null } },
          ],
        },
        data: { guestName: null, guestPhone: null, guestEmail: null, notes: null },
      })
    ).count,
  );
  count(
    'Booking.cancellationReason',
    await db.$executeRaw`
      UPDATE booking
         SET "cancellationReasonJson" = jsonb_set("cancellationReasonJson", '{reason}', 'null'::jsonb)
       WHERE "bookedByUserId" = ${userId}
         AND "cancellationReasonJson" ->> 'reason' IS NOT NULL`,
  );
  count(
    'BookingSeries.scrubbed',
    // guardrail-allow: cross-tenant — the series linked to this person, at every club.
    (
      await db.bookingSeries.updateMany({
        where: { customerUserId: userId },
        data: { customerName: '', customerPhone: '', notes: null },
      })
    ).count,
  );
  count(
    'BookingInviteLink',
    // guardrail-allow: cross-tenant — the links this person made, at every club.
    (await db.bookingInviteLink.deleteMany({ where: { createdByUserId: userId } })).count,
  );
  count(
    'BookingInviteLink.revokedBy',
    // guardrail-allow: cross-tenant — links this person stopped, at every club.
    (
      await db.bookingInviteLink.updateMany({
        where: { revokedByUserId: userId },
        data: { revokedByUserId: null },
      })
    ).count,
  );
  // Open play (#376): their requests to join other people's games, with the
  // notes they wrote to the bookers, and the notes on games they opened.
  count(
    'OpenGameRequest',
    // guardrail-allow: cross-tenant — this person's requests, at every club.
    (await db.openGameRequest.deleteMany({ where: { userId } })).count,
  );
  count(
    'OpenGame.note',
    // guardrail-allow: cross-tenant — the games this person opened, at every club.
    (
      await db.openGame.updateMany({
        where: { note: { not: null }, booking: { bookedByUserId: userId } },
        data: { note: null },
      })
    ).count,
  );
  count(
    'BookingSplit.inviteEmail',
    // guardrail-allow: cross-tenant — this person's shares, at every club.
    (
      await db.bookingSplit.updateMany({
        where: { userId, inviteEmail: { not: null } },
        data: { inviteEmail: null },
      })
    ).count,
  );

  // ═══ 7. REVIEWS: DELETED, AND EVERY RATING THEY MOVED RECOMPUTED ═══
  // guardrail-allow: cross-tenant — this person's reviews, at every club.
  const reviews = await db.review.findMany({
    where: { authorUserId: userId },
    select: { tenantId: true, venueId: true },
    take: 10_000,
  });
  // guardrail-allow: cross-tenant — the same rows, by their author.
  count('Review', (await db.review.deleteMany({ where: { authorUserId: userId } })).count);
  const venues = new Map(reviews.map((r) => [r.venueId, r.tenantId]));
  for (const [venueId, tenantId] of venues) {
    // One per venue the person reviewed, and a person reviews a venue once:
    // bounded by their own reviews, in the transaction that deleted them.
    await recomputeVenueRating(db, { tenantId, venueId }); // guardrail-allow: n-plus-one
  }
  count(
    'ModerationCase.reportedBy',
    // guardrail-allow: cross-tenant — cases this person reported.
    (
      await db.moderationCase.updateMany({
        where: { reportedByUserId: userId },
        data: { reportedByUserId: null },
      })
    ).count,
  );
  count(
    'ContentReport',
    // guardrail-allow: cross-tenant — this person's own reports.
    (await db.contentReport.deleteMany({ where: { reporterUserId: userId } })).count,
  );

  // ═══ 8. THE MODULES NOT BUILT YET ═══
  //
  // No route writes these today. Decided anyway, so the day one does, a
  // deletion already does the right thing (deletion-plan.ts).
  //

  // ═══ 8a. THE COACH (#377, P71) ═══
  //
  // What a coach account holds beyond a player's. Nothing here is upcoming:
  // step 1 refused while a lesson was still to be taught.
  count(
    'CoachReview',
    // guardrail-allow: cross-tenant — the reviews this person wrote of coaches,
    // and the reviews of this person as a coach, who has no page to show them on.
    (
      await db.coachReview.deleteMany({
        where: { OR: [{ authorUserId: userId }, { coachUserId: userId }] },
      })
    ).count,
  );
  // The certificate is a personal document (decision 17): gone with the account.
  count('CoachCertificate', (await db.coachCertificate.deleteMany({ where: { userId } })).count);
  count('CoachTimeOff', (await db.coachTimeOff.deleteMany({ where: { userId } })).count);
  // The profile, and its sports with it (ON DELETE CASCADE).
  count('CoachProfile', (await db.coachProfile.deleteMany({ where: { userId } })).count);
  // The links to venues stay, ENDED: the lessons that were taught point at
  // them, and those stay with their bookings. The hours go: nobody teaches them.
  // guardrail-allow: cross-tenant — this person's links, at every club.
  const links = await db.coach.findMany({ where: { userId }, select: { id: true }, take: 500 });
  if (links.length > 0) {
    count(
      'CoachAvailability',
      // guardrail-allow: cross-tenant — the hours of those links.
      (
        await db.coachAvailability.deleteMany({
          where: { coachId: { in: links.map((l) => l.id) } },
        })
      ).count,
    );
    count(
      'Coach.ended',
      // guardrail-allow: cross-tenant — this person's links, at every club.
      (
        await db.coach.updateMany({
          where: { userId, status: { in: ['REQUESTED', 'INVITED', 'ACTIVE'] } },
          data: { status: 'ENDED', endedAt: now, endedByUserId: userId },
        })
      ).count,
    );
  }
  count('XpEvent', (await db.xpEvent.deleteMany({ where: { userId } })).count); // guardrail-allow: cross-tenant — the person's own points
  count('UserAchievement', (await db.userAchievement.deleteMany({ where: { userId } })).count);
  count(
    'SkillRatingHistory',
    (await db.skillRatingHistory.deleteMany({ where: { userId } })).count,
  );
  count(
    'ConversationParticipant.left',
    (
      await db.conversationParticipant.updateMany({
        where: { userId, leftAt: null },
        data: { leftAt: now },
      })
    ).count,
  );
  await db.chatMessage.updateMany({
    where: { senderId: userId, deletedAt: null },
    data: { deletedAt: now },
  });
  count(
    'ChatMessage.emptied',
    (
      await db.chatMessage.updateMany({
        where: { senderId: userId },
        data: { body: '', attachmentsJson: Prisma.DbNull },
      })
    ).count,
  );
  count(
    'UserBlock',
    (
      await db.userBlock.deleteMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      })
    ).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's places on football lineups
    // (#750), at every club: the positions read as free.
    'LineupSlot',
    (await db.lineupSlot.updateMany({ where: { userId }, data: { userId: null } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's places in other people's
    // saved teams (#751); teams have no club.
    'TeamMember',
    (await db.teamMember.deleteMany({ where: { userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — the saved teams the person made (#751),
    // their players with them (cascade).
    'Team',
    (await db.team.deleteMany({ where: { ownerUserId: userId } })).count,
  );
  count(
    // guardrail-allow: cross-tenant — invitations to games (#742) the person
    // sent or received, at every club.
    'GameInvitation',
    (
      await db.gameInvitation.deleteMany({
        where: { OR: [{ inviterId: userId }, { inviteeId: userId }] },
      })
    ).count,
  );
  count(
    // guardrail-allow: cross-tenant — the person's own connections (P96), both ways.
    'CircleLink',
    (
      await db.circleLink.deleteMany({
        where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
      })
    ).count,
  );
  count(
    'WearableConnection',
    // guardrail-allow: cross-tenant — the person's own links.
    (await db.wearableConnection.deleteMany({ where: { userId } })).count,
  );
  count(
    'Activity',
    // guardrail-allow: cross-tenant — the person's own runs and rides.
    (await db.activity.deleteMany({ where: { userId } })).count,
  );

  // ═══ 9. THE TOMBSTONE ═══
  //
  // ONE update. P52's CHECK refuses a deleted row with anything personal left
  // on it, and its trigger refuses ever clearing `deletedAt` again.
  // `sessionVersion` moves too, so a token minted before this, by an instance
  // that never wrote a session row, is stale as well.
  await db.user.update({
    where: { id: userId },
    data: {
      email: tombstoneEmail(userId),
      name: null,
      phone: null,
      // The number is free again for whoever holds it next (#500); the CHECK
      // app_user_deleted_has_no_phone keeps both null on a tombstone.
      phoneHash: null,
      phoneVerifiedAt: null,
      // The Apple ID can sign up afresh (#442); the CHECK
      // app_user_deleted_has_no_apple_subject keeps it null on a tombstone.
      appleSubject: null,
      avatarUrl: null,
      // Whether the picture was the person's own choice (#668): nothing to
      // keep once there is no person.
      providerPictureOffAt: null,
      passwordHash: null,
      emailVerified: null,
      mfaSecret: null,
      mfaEnabledAt: null,
      mfaLastUsedStep: null,
      emailBookingConfirmations: false,
      emailBookingReminders: false,
      emailClubChanges: false,
      emailMessages: false,
      emailOpenPlay: false,
      emailLessonsTaught: false,
      locale: DEFAULT_LOCALE,
      sessionVersion: { increment: 1 },
      deletedAt: now,
    },
  });
  summary.User = 1;

  // ═══ 10. THE SECURITY LOG KEEPS THE EVENT AND LOSES THE ADDRESS ═══
  //
  // P52's trigger admits this one update, for this one account, under this
  // setting, and only once the account is a tombstone: step 9 first.
  await db.$executeRawUnsafe(`SELECT set_config('app.erasure_user_id', $1, true)`, userId);
  count(
    'AccountSecurityEvent.erased',
    // guardrail-allow: cross-tenant — the person's own security log; it names no club.
    (
      await db.accountSecurityEvent.updateMany({
        where: { userId, OR: [{ ipAddress: { not: null } }, { userAgent: { not: null } }] },
        data: { ipAddress: null, userAgent: null },
      })
    ).count,
  );

  return summary;
}

/**
 * The profile picture's copy (#458), after the deletion has committed: every
 * object under the account's `avatars/{userId}/`. Storage is not part of the
 * transaction, so it goes once the rows are gone, and a failure here does not
 * undo a deletion: it is logged, and the daily media sweep deletes a copy that
 * a deleted account still has. Returns how many objects went.
 */
export async function purgeAccountMedia(userId: string): Promise<number> {
  const storage = getMediaStorage();
  if (!storage) return 0;
  try {
    return await purgeAvatarObjects(storage, userId);
  } catch (error) {
    logger.error('account deletion: the profile picture was not deleted from storage', {
      component: 'account',
      error: error instanceof Error ? error.name : 'unknown',
    });
    return 0;
  }
}

/**
 * The signed-in person deletes their own account: `DELETE /api/v1/me`. Every
 * statement in one transaction; on any throw, nothing changed. Then the
 * picture's copy (`purgeAccountMedia`).
 */
export async function deleteMyAccount(userId: string): Promise<DeletionSummary> {
  let grant: string | null = null;
  const summary = await runAsSuperuser(async (db) => {
    grant = await readGoogleCalendarGrantIn(db, userId);
    return deleteAccount(db, { userId, by: 'self' });
  });
  const pictures = await purgeAccountMedia(userId);
  if (pictures > 0) summary['media.avatars'] = pictures;
  await revokeAccountGrants(grant);
  return summary;
}

/**
 * The account's Google Calendar refresh token, read inside the deletion's own
 * transaction just before `deleteAccount` removes its row, so it can be
 * revoked at Google once the deletion commits (`revokeAccountGrants`).
 */
export async function readGoogleCalendarGrantIn(
  db: PrismaClient,
  userId: string,
): Promise<string | null> {
  // guardrail-allow: cross-tenant — the person's own connection, by their id.
  const row = await db.googleCalendarConnection.findUnique({
    where: { userId },
    select: { refreshTokenEnc: true },
  });
  return row ? decryptField(row.refreshTokenEnc) : null;
}

/**
 * The Google Calendar grant (owner 2026-11-14), revoked at Google after the
 * deletion has committed, with the token read before it (the row goes with
 * the account). Google is not part of the transaction: a failure is logged
 * and does not undo the deletion; the token is gone from playerz either way.
 */
export async function revokeAccountGrants(googleCalendarToken: string | null): Promise<void> {
  if (googleCalendarToken) await revokeGoogleCalendarGrant(googleCalendarToken);
}
