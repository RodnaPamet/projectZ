import type { AuditActorType, Prisma, PrismaClient } from '@prisma/client';

import { getRequestId } from '@/lib/observability/context';

/**
 * Writing down who changed what.
 *
 * ═══ IT TAKES YOUR `db`, AND THAT IS THE WHOLE DESIGN ═══
 *
 * The obvious signature is `appendAuditEntry(input)`, reaching for a shared
 * client internally. It is also wrong, and wrong in a way that only shows up
 * when something else goes wrong:
 *
 *   - A write on its own connection can COMMIT while the change it describes
 *     ROLLS BACK. The log then asserts something happened that did not, which
 *     is worse than no log: an investigation trusts it.
 *   - Or the change commits and the audit write fails, leaving a privileged
 *     action with no record — the exact case the table exists for.
 *
 * Taking the caller's handle means the row joins their transaction. The change
 * and its record commit together or not at all. That is not achievable from
 * inside a helper that owns its own connection, which is why the parameter is
 * mandatory rather than optional-with-a-fallback.
 *
 * ═══ IT THROWS ═══
 *
 * Deliberately not `.catch(() => {})`. A swallowed failure means the audit log
 * is silently incomplete and nothing anywhere says so — the same shape as a
 * check that reports success by not looking. A caller that genuinely wants
 * best-effort has to write the catch itself, and in writing it, decide.
 *
 * For a privileged change the right answer is usually to let it throw: an
 * unauditable privilege change should not happen.
 *
 * ═══ RLS ═══
 *
 * `audit_entry` is tenant-isolated with a symmetric WITH CHECK, so a handle
 * bound to tenant A physically cannot write a row stamped tenant B. Calls from
 * a superuser path must therefore pass the right `tenantId` themselves — the
 * binding is not there to catch them.
 */

/**
 * The verbs. A constant rather than a bare string at the call site, so a typo
 * is a compile error instead of a row nobody will ever find again — `action`
 * is a String column precisely so this set can grow without a migration, and
 * that freedom is what makes the typo possible.
 */
export const AUDIT_ACTIONS = {
  MEMBER_ROLE_CHANGED: 'MEMBER_ROLE_CHANGED',
  MEMBER_REMOVED: 'MEMBER_REMOVED',
  BOOKING_CANCELLED: 'BOOKING_CANCELLED',
  /// A PENDING booking whose checkout window elapsed. Nobody decided it.
  BOOKING_EXPIRED: 'BOOKING_EXPIRED',
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
  /// A CONFIRMED booking whose end time passed. A timer decided it, on the
  /// presumption that a paid booking was played — which is what makes it
  /// reviewable, and why staff can overturn it with BOOKING_NO_SHOW.
  BOOKING_COMPLETED: 'BOOKING_COMPLETED',
  /// Staff recorded that the player did not turn up. Always a person.
  BOOKING_NO_SHOW: 'BOOKING_NO_SHOW',
  /// Money arrived that could not be applied to its booking. Always needs a human.
  PAYMENT_UNAPPLIED: 'PAYMENT_UNAPPLIED',
  /// A tournament entry fee paid online (#581). The webhook decided it.
  TOURNAMENT_FEE_PAID: 'TOURNAMENT_FEE_PAID',
  /// A tournament entry fee given back (#581; decisions 64, 65).
  TOURNAMENT_FEE_REFUNDED: 'TOURNAMENT_FEE_REFUNDED',
  SESSIONS_REVOKED: 'SESSIONS_REVOKED',
  CONNECT_ACCOUNT_CREATED: 'CONNECT_ACCOUNT_CREATED',
  BILLING_CUSTOMER_CREATED: 'BILLING_CUSTOMER_CREATED',
  SSO_GROUP_MAPPING_CREATED: 'SSO_GROUP_MAPPING_CREATED',
  SSO_GROUP_MAPPING_UPDATED: 'SSO_GROUP_MAPPING_UPDATED',
  SSO_GROUP_MAPPING_DELETED: 'SSO_GROUP_MAPPING_DELETED',
  COURT_CREATED: 'COURT_CREATED',
  COURT_UPDATED: 'COURT_UPDATED',
  /// Status moved to CLOSED. Deliberately not DELETED: the row stays, because
  /// bookings, payments and ledger entries still point at it.
  COURT_ARCHIVED: 'COURT_ARCHIVED',
  COURT_REOPENED: 'COURT_REOPENED',
  /// A court moved, turned, resized, drawn or taken off its venue's plan by
  /// the club (#626). The outline before and after are in the details.
  COURT_PLAN_CHANGED: 'COURT_PLAN_CHANGED',
  PRICING_RULE_CREATED: 'PRICING_RULE_CREATED',
  PRICING_RULE_UPDATED: 'PRICING_RULE_UPDATED',
  /// Pricing rules CAN be deleted — unlike a court, nothing references one.
  /// A booking stores the price it was charged, not the rule that produced it.
  PRICING_RULE_DELETED: 'PRICING_RULE_DELETED',
  PLAYER_TAGS_CHANGED: 'PLAYER_TAGS_CHANGED',
  /// A staff member moved a player's credit by hand. The ledger row is the
  /// record of the money; this is the record of the decision.
  PLAYER_CREDIT_ADJUSTED: 'PLAYER_CREDIT_ADJUSTED',
  /// Staff lifted a player's no-show block on online booking (#354).
  PLAYER_NO_SHOW_BLOCK_CLEARED: 'PLAYER_NO_SHOW_BLOCK_CLEARED',
  /// A club admin changed how long before the start a player may cancel.
  VENUE_CANCELLATION_CUTOFF_CHANGED: 'VENUE_CANCELLATION_CUTOFF_CHANGED',
  /// Venue photos (#366). A cover upload that replaces one records the old
  /// photo in `before`; removing the cover is VENUE_PHOTO_DELETED.
  VENUE_PHOTO_ADDED: 'VENUE_PHOTO_ADDED',
  VENUE_PHOTO_ALT_CHANGED: 'VENUE_PHOTO_ALT_CHANGED',
  VENUE_PHOTO_MOVED: 'VENUE_PHOTO_MOVED',
  VENUE_PHOTO_DELETED: 'VENUE_PHOTO_DELETED',
  /// What a club says about itself and about a venue on their public pages
  /// (#530): the club's description; a venue's description and phone.
  CLUB_DESCRIPTION_CHANGED: 'CLUB_DESCRIPTION_CHANGED',
  VENUE_INFO_CHANGED: 'VENUE_INFO_CHANGED',
  /// A venue's opening hours or amenities (#667), the week and the list whole.
  VENUE_FACILITIES_CHANGED: 'VENUE_FACILITIES_CHANGED',
  /// The sports a club offers (#724), set by its OWNER or MANAGER.
  CLUB_SPORTS_CHANGED: 'CLUB_SPORTS_CHANGED',
  /// A club admin changed how many upcoming online bookings one player may hold (#380).
  CLUB_ONLINE_BOOKING_CAP_CHANGED: 'CLUB_ONLINE_BOOKING_CAP_CHANGED',
  /// Staff entered a booking from the diary for a customer (#364). A desk
  /// cancel is BOOKING_CANCELLED with `actor: 'STAFF'`, as for any booking.
  DESK_BOOKING_CREATED: 'DESK_BOOKING_CREATED',
  /// Staff changed a desk booking's customer or notes (#364).
  DESK_BOOKING_UPDATED: 'DESK_BOOKING_UPDATED',
  /// Staff set a price other than the server's quote (#364): the quote and
  /// the price are both in `detailsJson`, on the booking or the series.
  DESK_PRICE_OVERRIDDEN: 'DESK_PRICE_OVERRIDDEN',
  /// A weekly series and its occurrences were created (#364).
  BOOKING_SERIES_CREATED: 'BOOKING_SERIES_CREATED',
  /// "Cancel the rest": every live occurrence from a date on (#364). Each one
  /// also gets its own BOOKING_CANCELLED.
  BOOKING_SERIES_CANCELLED: 'BOOKING_SERIES_CANCELLED',
  BOOKING_SERIES_MOVED: 'BOOKING_SERIES_MOVED',
  /// MEMBER_ROLE_CHANGED and MEMBER_REMOVED already exist at the top of this
  /// list — the staff screen reuses them rather than minting near-duplicates.
  MEMBER_REINSTATED: 'MEMBER_REINSTATED',
  INVITE_SENT: 'INVITE_SENT',
  INVITE_REVOKED: 'INVITE_REVOKED',
  /// The invitee accepted. actorUserId is THEM, not the person who invited.
  INVITE_ACCEPTED: 'INVITE_ACCEPTED',
  /// Players on a booking (#358). The booker made or stopped a link to share;
  /// the token itself is never recorded.
  BOOKING_INVITE_LINK_CREATED: 'BOOKING_INVITE_LINK_CREATED',
  BOOKING_INVITE_LINK_REVOKED: 'BOOKING_INVITE_LINK_REVOKED',
  /// A player was added, by a link (actor: the player) or by the booker.
  BOOKING_PLAYER_JOINED: 'BOOKING_PLAYER_JOINED',
  /// An added player left; actor: them.
  BOOKING_PLAYER_LEFT: 'BOOKING_PLAYER_LEFT',
  /// The booker took a player off; actor: the booker.
  BOOKING_PLAYER_REMOVED: 'BOOKING_PLAYER_REMOVED',
  /// The booker invited a player found by name, holding a place (#742), or
  /// took the invitation back; actor: the booker. An accepted one is recorded
  /// as BOOKING_PLAYER_JOINED (via `invitation`, actor: the player).
  GAME_INVITATION_SENT: 'GAME_INVITATION_SENT',
  GAME_INVITATION_CANCELLED: 'GAME_INVITATION_CANCELLED',
  /// Open play (#376). The booker opened their booking to other players, or
  /// changed how many they want, the level wish or the note; actor: the booker.
  OPEN_GAME_OPENED: 'OPEN_GAME_OPENED',
  OPEN_GAME_UPDATED: 'OPEN_GAME_UPDATED',
  /// The booker closed it, or the booking was cancelled (actor: who cancelled).
  OPEN_GAME_CLOSED: 'OPEN_GAME_CLOSED',
  /// A player asked to join; actor: them. An accepted request is recorded as
  /// BOOKING_PLAYER_JOINED with `via: 'open_play'` (actor: the booker), a
  /// declined one as OPEN_PLAY_DECLINED.
  OPEN_PLAY_REQUESTED: 'OPEN_PLAY_REQUESTED',
  OPEN_PLAY_WITHDRAWN: 'OPEN_PLAY_WITHDRAWN',
  OPEN_PLAY_DECLINED: 'OPEN_PLAY_DECLINED',
  /// Somebody's half of a game with sides changed (#796): a player switched
  /// their own, or the booker moved one (or themselves); actor: who moved.
  OPEN_GAME_SIDE_CHANGED: 'OPEN_GAME_SIDE_CHANGED',
  /// Staff recorded that a player who joined through open play did not come
  /// (#376, rule 2). The booking-level BOOKING_NO_SHOW is the booker's.
  BOOKING_PLAYER_NO_SHOW: 'BOOKING_PLAYER_NO_SHOW',
  /// `scripts/onboard-club.ts` (#365) created a club, venue, court, owner or
  /// base pricing rule. actorType SYSTEM; the operator is in `detailsJson`.
  CLUB_ONBOARDING_CREATED: 'CLUB_ONBOARDING_CREATED',
  /// The same script changed an existing row, only ever with `--update`.
  /// `detailsJson.diffs` holds each field's before and after.
  CLUB_ONBOARDING_UPDATED: 'CLUB_ONBOARDING_UPDATED',
  /// The platform set a club's fee percentage or the day its free period
  /// ends (#372). The platform audit row records the request; this one gives
  /// the club's own log the values before and after.
  CLUB_FEE_TERMS_CHANGED: 'CLUB_FEE_TERMS_CHANGED',
  CLUB_STATUS_CHANGED: 'CLUB_STATUS_CHANGED',
  /// A coach and a club's venue (#546). The coach asked to teach there
  /// (actor: the coach); the club accepted or declined (actor: staff); either
  /// side ended it; the coach changed the rates, lengths, cutoff or hours.
  COACH_REQUESTED: 'COACH_REQUESTED',
  COACH_ACCEPTED: 'COACH_ACCEPTED',
  COACH_DECLINED: 'COACH_DECLINED',
  COACH_LINK_ENDED: 'COACH_LINK_ENDED',
  COACH_TERMS_CHANGED: 'COACH_TERMS_CHANGED',
  COACH_LESSON_BOOKED: 'COACH_LESSON_BOOKED',
  COACH_LESSON_FEE_CHANGED: 'COACH_LESSON_FEE_CHANGED',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface AuditInput {
  tenantId: string;
  /** NULL when nothing human acted. Not the same as "we did not record it". */
  actorUserId?: string | null;
  actorType?: AuditActorType;
  /** Prisma model name of the thing acted upon. */
  entity: string;
  entityId: string;
  action: AuditAction;
  details?: string | null;
  detailsJson?: Prisma.InputJsonValue;
  /**
   * Defaults to the current request's id, so an audit row can be lined up
   * against the log lines for the same request. `getRequestId()` returns
   * 'unknown' outside a request context; that is stored as NULL rather than
   * the literal string, because a column full of 'unknown' reads like a value.
   */
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function appendAuditEntry(db: PrismaClient, input: AuditInput): Promise<void> {
  await db.auditEntry.create({ data: toRow(input) });
}

/**
 * The same rows, many at once — for a sweep that changes a batch.
 *
 * One INSERT rather than one round trip per row, inside the caller's
 * transaction exactly as above: the batch and its record commit together. A
 * sweep that looped `appendAuditEntry` would hold its transaction open for
 * five hundred sequential inserts, which is the part of the run that scales.
 */
export async function appendAuditEntries(
  db: PrismaClient,
  inputs: readonly AuditInput[],
): Promise<void> {
  if (inputs.length === 0) return;
  await db.auditEntry.createMany({ data: inputs.map(toRow) });
}

function toRow(input: AuditInput): Prisma.AuditEntryCreateManyInput {
  const resolvedRequestId = input.requestId ?? getRequestId();

  return {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId ?? null,
    actorType: input.actorType ?? 'USER',
    entity: input.entity,
    entityId: input.entityId,
    action: input.action,
    details: input.details ?? null,
    detailsJson: input.detailsJson ?? {},
    requestId: resolvedRequestId === 'unknown' ? null : resolvedRequestId,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  };
}
