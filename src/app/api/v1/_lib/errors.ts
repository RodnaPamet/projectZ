import { AppError, toApiErrorResponse, type ApiErrorResponse } from '@/lib/errors/types';

/**
 * Domain errors → HTTP.
 *
 * ═══ WHY THIS FILE EXISTS ═══
 *
 * Thirty domain errors extend plain `Error`, not `AppError`. `toApiErrorResponse`
 * therefore maps every one of them to 500 INTERNAL: a player spending credit they
 * do not have gets "an unexpected internal server error occurred", and the client
 * cannot tell a rule it broke from an outage on our side.
 *
 * The fix is NOT to make the app layer extend `AppError`. `src/app-layer` imports
 * nothing from Next and knows nothing about HTTP — that is why it is portable to a
 * worker, a CLI, or an iOS-facing API in the first place. A use case should not
 * have an opinion about 409 versus 422.
 *
 * So the translation lives here, at the boundary where HTTP starts.
 *
 * ═══ WHY IT MATCHES ON `name`, NOT `instanceof` ═══
 *
 * `instanceof` would mean importing all thirty modules into every route bundle,
 * dragging Prisma, Stripe and the chess engine behind them. Every class in this
 * codebase assigns `this.name = '...'` explicitly in its constructor (verified:
 * 31 classes, 31 assignments), so the name survives minification, which is the
 * usual objection to matching on it.
 *
 * The cost is honest: renaming a class without updating this table silently
 * downgrades its route to a 500. `api-v1-error-map` pins the table against the
 * classes that actually exist.
 */

export interface ErrorMapping {
  status: number;
  /** Stable, machine-readable. A client switches on this, never on `message`. */
  code: string;
  /**
   * Sent to the client INSTEAD of the error's own message.
   *
   * The mapper otherwise echoes `error.message` verbatim, which is right for a
   * domain error whose message is written for the person who caused it —
   * "that slot is taken" explains itself.
   *
   * It is wrong when the message is written for a DEVELOPER. The platform
   * errors below say things like "asPlatformAdmin() was called without a live
   * platform grant. Platform authority is a row in platform_admin_grant with an
   * expiry, re-read from the database on every request." Useful in a stack
   * trace; free reconnaissance in a 403 body for anyone probing
   * `/api/v1/platform/*`.
   *
   * This repo already draws that line elsewhere: the 429 body deliberately
   * omits which limiter bucket was exhausted, because naming it "maps our
   * rate-limiting topology for anyone willing to trip it".
   */
  clientMessage?: string;
  /**
   * Structured, client-safe facts to send as `error.details`, read off the
   * error instance. Only for numbers the client renders — never anything
   * internal — and only where the class carries them as fields.
   */
  details?: (error: Error) => Record<string, unknown>;
}

/**
 * The table.
 *
 * `expose` is not a field here: everything in this map is a rule the caller
 * broke, so the message is theirs to see. Anything NOT in the map falls through
 * to `toApiErrorResponse`, which defaults to a 500 with a generic message —
 * failing closed on disclosure, which is the right default for an error nobody
 * has classified yet.
 */
export const DOMAIN_ERROR_MAP: Readonly<Record<string, ErrorMapping>> = {
  // ── 400: the request itself is malformed ──────────────────────────
  InvalidBookingSpanError: { status: 400, code: 'INVALID_BOOKING_SPAN' },
  InvalidChannelIdError: { status: 400, code: 'INVALID_CHANNEL_ID' },
  InvalidCoordinateError: { status: 400, code: 'INVALID_COORDINATES' },
  RangeTooWideError: { status: 400, code: 'RANGE_TOO_WIDE' },
  // 400, not 409. The club never offered that time — outside opening hours,
  // off the step grid, or not a whole number of billable units. Retrying
  // unchanged will never succeed, which is exactly what separates this from
  // SlotTakenError below.
  SlotNotBookableError: { status: 400, code: 'SLOT_NOT_BOOKABLE' },
  // A lesson (#548) of a length the coach does not teach at that venue;
  // `details.offered` lists the ones they do.
  LessonLengthNotOfferedError: {
    status: 400,
    code: 'LESSON_LENGTH_NOT_OFFERED',
    details: (e) => ({ offered: (e as Error & { offered: number[] }).offered }),
  },
  // A coach booking a lesson with themself.
  OwnLessonError: { status: 400, code: 'OWN_LESSON' },
  ShareSumMismatchError: { status: 400, code: 'SHARE_SUM_MISMATCH' },
  UnsupportedCapabilityError: { status: 400, code: 'UNSUPPORTED_CAPABILITY' },
  GuestContactRequiredError: { status: 400, code: 'GUEST_CONTACT_REQUIRED' },
  // A weekly series that runs backwards, past a year, or skips every week (#364).
  InvalidSeriesError: { status: 400, code: 'INVALID_SERIES' },
  PasswordBreachedError: { status: 400, code: 'PASSWORD_BREACHED' },
  WebhookSignatureError: { status: 400, code: 'WEBHOOK_SIGNATURE_INVALID' },
  // A rating that is not a whole number from 1 to 5. The review route passes
  // the client's number straight to the use case, which owns the range.
  InvalidRatingError: { status: 400, code: 'INVALID_RATING' },

  // The phone step (#500): not a number that can get a code, or not the code.
  // `PHONE_CODE_EXPIRED` also covers "no code was sent to this number": ask
  // for a new one either way.
  PhoneInvalidError: { status: 400, code: 'PHONE_INVALID' },
  PhoneCodeWrongError: { status: 400, code: 'PHONE_CODE_WRONG' },
  PhoneCodeExpiredError: { status: 400, code: 'PHONE_CODE_EXPIRED' },

  // A booking's result (#575): the sides or the score cannot be right.
  ResultSidesError: { status: 400, code: 'INVALID_SIDES' },
  InvalidScoreError: { status: 400, code: 'INVALID_SCORE' },
  ResultOrderError: { status: 400, code: 'INVALID_ORDER' },

  // Sign in with Apple's hidden-address step (#442): the Apple sign-in it
  // continues has expired (sign in again); the address typed is not one, or is
  // Apple's relay itself; the code is wrong, or expired (ask for a new one).
  AppleTicketInvalidError: { status: 400, code: 'APPLE_SIGN_IN_EXPIRED' },
  EmailInvalidError: { status: 400, code: 'EMAIL_INVALID' },
  EmailIsRelayError: { status: 400, code: 'EMAIL_IS_RELAY' },
  EmailCodeWrongError: { status: 400, code: 'EMAIL_CODE_WRONG' },
  EmailCodeExpiredError: { status: 400, code: 'EMAIL_CODE_EXPIRED' },

  // ── 402: the rule is about money, and the client can fix it ───────
  //
  // Not 403. A wallet that is short is not a permissions problem, and a client
  // that cannot tell them apart will show "access denied" for "top up first".
  InsufficientCreditError: { status: 402, code: 'INSUFFICIENT_CREDIT' },

  // ── 403: you may not, and retrying will not help ──────────────────
  // A result (#575) is answered by the side that did not report it.
  ResultNotYoursToAnswerError: { status: 403, code: 'RESULT_NOT_YOURS_TO_ANSWER' },
  AccountLockedError: { status: 403, code: 'ACCOUNT_LOCKED' },
  StravaTosViolationError: { status: 403, code: 'STRAVA_TOS_VIOLATION' },
  // You cannot review a venue you never visited. A precondition on the actor,
  // not on the payload — hence 403 rather than 400.
  NoProofOfVisitError: { status: 403, code: 'NO_PROOF_OF_VISIT' },
  // A write that carried the session cookie from another origin — CSRF, or a
  // sibling subdomain SameSite=Lax lets through. Not retryable from there; the
  // native client is unaffected because it sends a Bearer token and no cookie.
  // See request-guard.ts. clientMessage: the internal one names the header.
  CrossSiteRequestError: {
    status: 403,
    code: 'CROSS_SITE_REQUEST',
    clientMessage: 'Cross-site requests with a session cookie are refused.',
  },
  // Booking a court needs a PLAYER account (#263): a club account
  // books with a separate one. About the caller's account, never the club, so
  // the same answer at every slug. No clientMessage: the use case already wrote
  // it in the caller's own language, and it is the sentence they need.
  PlayerAccountRequiredError: { status: 403, code: 'PLAYER_ACCOUNT_REQUIRED' },
  // Booking, asking to join a game or writing a message needs a confirmed
  // phone number (#500). The cure is the phone step (`POST /me/phone/start`,
  // then `/confirm`), after which the same request succeeds.
  PhoneRequiredError: { status: 403, code: 'PHONE_REQUIRED' },
  // Three no-shows in 90 days at this club block ONLINE booking there until
  // staff lift it (#354). About the caller's standing at THIS club, so — unlike
  // the account refusal above — it is only reachable once the club is known.
  // No clientMessage: written in the caller's own language, saying to contact
  // the club, which is the only cure.
  NoShowBlockedError: { status: 403, code: 'NO_SHOW_BLOCKED' },
  // A player cancelling after the venue's cutoff, or after the start (#354).
  // Staff are not bound by it, so the message says to contact the club. In the
  // caller's own language, like the two above.
  CancellationCutoffPassedError: { status: 403, code: 'CANCELLATION_CUTOFF_PASSED' },
  // A member writing to a club the platform has suspended or closed (#254):
  // their admin is read-only until the platform reopens it.
  ClubNotActiveError: {
    status: 403,
    code: 'CLUB_NOT_ACTIVE',
    clientMessage: 'This club is suspended or closed; its admin is read-only.',
  },

  // ── 400: a malformed platform request ─────────────────────────────
  //
  // An unknown cursor otherwise returns zero rows and therefore a null
  // nextCursor, which tells the caller the walk finished when it read nothing.
  // See platform-cursor.ts.
  UnknownPlatformCursorError: {
    status: 400,
    code: 'INVALID_CURSOR',
    // Spelled out here rather than imported from platform-cursor.ts, which
    // pulls in `next/server`. This module is imported by jsdom unit tests,
    // where `Request` does not exist — the same import-time-runtime mismatch
    // context.ts documents for `pg` and TextEncoder, and it fails the whole
    // suite rather than one assertion.
    clientMessage:
      'That cursor does not name a row. It may be from a different endpoint, or the row ' +
      'may have been removed. Start again from the first page.',
  },

  // ── 403: platform authority ───────────────────────────────────────
  //
  // These were UNMAPPED, and therefore 500s. `MissingPlatformGrantError` in
  // `src/app/api/v1/_lib/bind.ts` states in its own message that "an expired or
  // revoked grant is an ordinary 403" — so the routine denial path would have
  // paged somebody, and a probe would have been indistinguishable from a bug.
  //
  // Unreachable until the first platform route exists, which is why it had not
  // bitten. Each carries a clientMessage because their own messages are written
  // for whoever is debugging the binding, not for whoever was refused.
  MissingPlatformGrantError: {
    status: 403,
    code: 'PLATFORM_AUTHORITY_REQUIRED',
    clientMessage: 'Platform authority is required for this endpoint.',
  },
  MissingPlatformCapabilityError: {
    status: 403,
    code: 'PLATFORM_CAPABILITY_REQUIRED',
    // Deliberately does not name the missing capability: an enumeration of what
    // the caller lacks is a map of what exists. Somebody who needs to know what
    // their grant carries asks whoever can run the CLI — `--list` prints EVERY
    // live grant, not the caller's own, so it is not a self-service answer.
    clientMessage: 'Your platform grant does not carry the capability this endpoint needs.',
  },
  PlatformWriteNotEnabledError: {
    status: 403,
    code: 'PLATFORM_WRITE_NOT_ENABLED',
    clientMessage: 'Cross-club writes are not enabled.',
  },

  // ── 403: the second factor (#262) ─────────────────────────────────
  //
  // A client MUST tell these apart: STEP_UP_REQUIRED is cured by a code
  // (POST /me/mfa/step-up, then retry), MFA_ENROLMENT_REQUIRED only by
  // enrolling first, and MFA_REAUTH_REQUIRED by signing in again. Each has a
  // clientMessage because their own messages name internals for the log.
  PlatformStepUpRequiredError: {
    status: 403,
    code: 'STEP_UP_REQUIRED',
    clientMessage: 'Confirm with your authenticator code, then try again.',
  },
  MfaEnrolmentRequiredError: {
    status: 403,
    code: 'MFA_ENROLMENT_REQUIRED',
    clientMessage: 'Set up two-step verification before doing this.',
  },
  MfaNotEligibleError: {
    status: 403,
    code: 'MFA_NOT_ELIGIBLE',
    clientMessage: 'Two-step verification is available to platform administrators.',
  },
  MfaReauthRequiredError: {
    status: 403,
    code: 'MFA_REAUTH_REQUIRED',
    clientMessage: 'Sign out and sign in again, then set up two-step verification.',
  },
  // A wrong, expired, replayed or spent code. One answer for all four: which
  // of them it was would tell a guesser how close they are.
  MfaCodeRejectedError: {
    status: 403,
    code: 'MFA_CODE_REJECTED',
    clientMessage: 'That code was not accepted.',
  },
  MfaAlreadyEnrolledError: { status: 409, code: 'MFA_ALREADY_ENROLLED' },
  MfaEnrolmentNotStartedError: { status: 409, code: 'MFA_ENROLMENT_NOT_STARTED' },

  // ── 404: it is not there, or not there for you ────────────────────
  ResultNotFoundError: { status: 404, code: 'RESULT_NOT_FOUND' },
  UnknownPlayerRatingError: { status: 404, code: 'UNKNOWN_PLAYER_RATING' },
  // Only reachable from the platform moderation route, whose caller holds
  // REVIEW_MODERATE — so saying "no such case" discloses nothing to a stranger.
  ModerationCaseNotFoundError: { status: 404, code: 'CASE_NOT_FOUND' },
  WearableNotConnectedError: { status: 404, code: 'WEARABLE_NOT_CONNECTED' },
  // The account a desk booking would link is not one of the club's players —
  // or does not exist. One answer for both: the link is not a probe (#364).
  DeskPlayerNotFoundError: { status: 404, code: 'PLAYER_NOT_FOUND' },

  // ── 409: the world moved; the request was fine ────────────────────
  // A booking's result (#575): not reportable now (`details.reason`), already
  // reported, or no longer waiting for that step.
  ResultNotReportableError: {
    status: 409,
    code: 'RESULT_NOT_REPORTABLE',
    details: (e) => ({ reason: (e as Error & { reason: string }).reason }),
  },
  ResultAlreadyReportedError: { status: 409, code: 'RESULT_ALREADY_REPORTED' },
  ResultNotAwaitingError: { status: 409, code: 'RESULT_NOT_AWAITING' },
  // A tournament match's booking (#580): leave the tournament, not the booking.
  TournamentMatchBookingError: { status: 409, code: 'BOOKING_IS_TOURNAMENT_MATCH' },
  //
  // These are the ones a mobile client MUST distinguish, because every one of
  // them is "try again with fresh data", not "you did something wrong".
  SlotTakenError: { status: 409, code: 'SLOT_TAKEN' },
  // A no-show the club's own rules refuse (`markNoShow`), asked for by the
  // lesson's coach (#549): `details.reason` is NOT_STARTED, ALREADY_NO_SHOW,
  // NOT_ATTENDABLE, REVIEWED or ACCOUNT_DELETED. (The desk marks no-shows
  // through a server action, which reads the same reason.)
  NoShowRefusedError: {
    status: 409,
    code: 'NO_SHOW_REFUSED',
    details: (e) => ({ reason: (e as Error & { reason: string }).reason }),
  },
  // A coach cancels a lesson until it starts (#549, decision 8); after that it
  // has happened, and what is left to say about it is whether the player came.
  LessonStartedError: { status: 409, code: 'LESSON_STARTED' },
  // A lesson (#548): the coach was booked for that time first, here or at
  // another club. `SLOT_TAKEN` above is the other half: no court is left.
  CoachTakenError: { status: 409, code: 'COACH_TAKEN' },
  // The lesson would now cost more than the total the client said it showed
  // (`expectedTotalCents`): the court that price was for has gone. Nothing
  // was booked; `details.totalCents` is what it costs now.
  LessonPriceChangedError: {
    status: 409,
    code: 'LESSON_PRICE_CHANGED',
    details: (e) => ({ totalCents: (e as Error & { totalCents: number }).totalCents }),
  },
  // The coach does not teach then: outside their hours, a day off, or the
  // time has started. Refetch the times.
  LessonTimeNotOfferedError: { status: 409, code: 'LESSON_TIME_NOT_OFFERED' },
  // The number already confirms another account (#500). Said only after the
  // code proved the caller holds the phone.
  PhoneInUseError: { status: 409, code: 'PHONE_IN_USE' },
  IdempotencyRaceError: { status: 409, code: 'IDEMPOTENCY_RACE' },
  // The expiry sweeper (or another tab) moved the booking out of a cancellable
  // state between our read and our write. Refetch and the client will see why.
  BookingNotCancellableError: { status: 409, code: 'BOOKING_NOT_CANCELLABLE' },
  // Desk bookings (#364): an online booking's customer is an account, not the
  // desk's to edit; a cancelled or played one is history.
  NotADeskBookingError: { status: 409, code: 'NOT_A_DESK_BOOKING' },
  DeskBookingNotEditableError: { status: 409, code: 'BOOKING_NOT_EDITABLE' },
  // Weeks of a series another booking holds, or the club does not offer.
  // Nothing was written; `details.clashes` names each week and why.
  SeriesClashError: {
    status: 409,
    code: 'SERIES_CLASH',
    details: (e) => ({ clashes: (e as Error & { clashes: unknown }).clashes }),
  },
  // One review per venue per person. Not "try again" like its neighbours —
  // retrying cannot succeed — but a conflict with a row that exists, which is
  // what 409 says. The client shows the review they already left.
  AlreadyReviewedError: { status: 409, code: 'ALREADY_REVIEWED' },
  // Another moderator decided the case first. Refetch the queue; it is gone.
  CaseAlreadyResolvedError: { status: 409, code: 'CASE_ALREADY_RESOLVED' },
  // The page was rendered for another account than the one signed in now
  // (#263: a player and a club account in one browser). The request was fine;
  // the cure is a reload. Sent only to a client that set `x-playerz-viewer`.
  ViewerChangedError: { status: 409, code: 'VIEWER_CHANGED' },
  PayoutsNotEnabledError: { status: 409, code: 'PAYOUTS_NOT_ENABLED' },
  VenueNotPayableError: { status: 409, code: 'VENUE_NOT_PAYABLE' },
  // The club takes payment at the club, not online (#354, the Sofia pilot).
  // Its bookings are CONFIRMED when made; there is nothing to check out.
  // The player already holds the club's cap of upcoming ONLINE bookings (#380).
  // Not "you may not": one of them being played or cancelled frees a place.
  // The message is in the caller's own language; `details` carries the two
  // numbers so a client can say "3 of 3" without parsing it. The code is agreed
  // with the venue page (#355) — do not rename it.
  BookingLimitReachedError: {
    status: 409,
    code: 'BOOKING_LIMIT_REACHED',
    details: (e) => {
      const { limit, upcoming } = e as Error & { limit: number; upcoming: number };
      return { limit, upcoming };
    },
  },
  OnlinePaymentDisabledError: {
    status: 409,
    code: 'ONLINE_PAYMENT_DISABLED',
    clientMessage: 'This club takes payment at the club. The booking is already confirmed.',
  },

  // ── Players on a booking (#358) and the account kind (#360) ───────
  //
  // Not a booking the caller booked or is on: the same 404 an id that never
  // existed gets, so a stranger holding a booking id learns nothing.
  BookingNotFoundForPlayersError: {
    status: 404,
    code: 'NOT_FOUND',
    clientMessage: 'Booking not found',
  },
  // Expired, revoked, unknown, or its booking cancelled or started: one
  // answer, so live tokens cannot be told from dead ones by probing.
  BookingInviteNotUsableError: { status: 404, code: 'BOOKING_INVITE_NOT_USABLE' },
  // A participant id not on this booking, or a user id the booker never
  // played with (the only people `POST …/participants` accepts).
  BookingPlayerNotFoundError: { status: 404, code: 'PLAYER_NOT_FOUND' },
  // On the booking, but not its booker: inviting and removing are theirs.
  BookerOnlyError: { status: 403, code: 'BOOKER_ONLY' },
  // The account is a club account; joining a game needs a player.
  BookingNeedsPlayerAccountError: { status: 403, code: 'PLAYER_ACCOUNT_REQUIRED' },
  // The account has not chosen player or coach yet (#360): choose, then retry.
  AccountKindRequiredError: { status: 403, code: 'ACCOUNT_KIND_REQUIRED' },
  // Every place up to the court's capacity is taken. Somebody leaving frees one.
  BookingFullError: { status: 409, code: 'BOOKING_FULL' },
  // Started, ended or cancelled: who played is settled.
  BookingPlayersClosedError: { status: 409, code: 'BOOKING_PLAYERS_CLOSED' },
  // The booker cancels their booking; they do not "leave" it.
  BookerCannotLeaveError: { status: 409, code: 'BOOKER_CANNOT_LEAVE' },
  TooManyInviteLinksError: { status: 409, code: 'TOO_MANY_INVITE_LINKS' },
  // Chosen once, never switched (#263).
  AccountKindAlreadySetError: { status: 409, code: 'ACCOUNT_KIND_ALREADY_SET' },
  // An old undecided account holding a role of the other kind (P37's trigger).
  AccountKindNotAllowedError: { status: 409, code: 'ACCOUNT_KIND_NOT_ALLOWED' },

  // ── Deleting an account (#370) ────────────────────────────────────
  //
  // A club account does not delete itself (owner decision 3): it asks through
  // the contact form and the platform does it. 403, because retrying will not
  // help, with a code that names the cure.
  ClubAccountDeletionRefusedError: { status: 403, code: 'CLUB_ACCOUNT_DELETION_BY_REQUEST' },
  // Bookings still to play (owner decision 1). 409: the world can change —
  // cancel or leave them, or wait until they are played — and the same
  // request then succeeds. `details` lists them, so a client can link each.
  UpcomingBookingsError: {
    status: 409,
    code: 'UPCOMING_BOOKINGS',
    details: (e) => {
      const { bookings, total, lessons, tournaments } = e as Error & {
        total: number;
        lessons: number;
        tournaments: number;
        bookings: Array<{
          bookingId: string;
          role: string;
          cure: string;
          startTs: Date;
          endTs: Date;
          cancellableUntil: Date;
          deletableFrom: Date;
        }>;
      };
      return {
        total,
        // Upcoming lessons the account teaches (#377): cancelled or waited out.
        lessons,
        // Tournaments it is entered in (#579): withdrawn from.
        tournaments,
        bookings: bookings.map((b) => ({
          bookingId: b.bookingId,
          role: b.role,
          cure: b.cure,
          startTs: b.startTs.toISOString(),
          endTs: b.endTs.toISOString(),
          cancellableUntil: b.cancellableUntil.toISOString(),
          deletableFrom: b.deletableFrom.toISOString(),
        })),
      };
    },
  },
  // ── A coach's profile and the owner's approval (#545) ─────────────
  CoachAccountRequiredError: { status: 403, code: 'COACH_ACCOUNT_REQUIRED' },
  CoachProfileInvalidError: {
    status: 400,
    code: 'VALIDATION_ERROR',
    details: (e) => {
      const { field, reason } = e as Error & { field: string; reason: string };
      return { field, reason };
    },
  },
  // What the file is decides, not what it is called: `details.reason` is
  // EMPTY, TOO_LARGE or NOT_A_CERTIFICATE.
  CertificateRefusedError: {
    status: 400,
    code: 'CERTIFICATE_REFUSED',
    clientMessage: 'Upload a PDF, or a JPEG, PNG or WebP image, of 5 MB at most.',
    details: (e) => ({ reason: (e as Error & { reason: string }).reason }),
  },
  CoachProfileLockedError: {
    status: 409,
    code: 'COACH_PROFILE_LOCKED',
    details: (e) => ({ state: (e as Error & { state: string }).state }),
  },
  CoachProfileIncompleteError: {
    status: 409,
    code: 'COACH_PROFILE_INCOMPLETE',
    details: (e) => ({ missing: (e as Error & { missing: string[] }).missing }),
  },
  CoachProfileNotSubmittedError: { status: 409, code: 'COACH_PROFILE_NOT_SUBMITTED' },
  CoachApplicationNotFoundError: { status: 404, code: 'COACH_APPLICATION_NOT_FOUND' },
  CoachApplicationStateError: {
    status: 409,
    code: 'COACH_APPLICATION_STATE',
    details: (e) => ({ status: (e as Error & { status: string }).status }),
  },
  CoachHasUpcomingLessonsError: {
    status: 409,
    code: 'COACH_HAS_UPCOMING_LESSONS',
    details: (e) => ({ lessons: (e as Error & { lessons: number }).lessons }),
  },

  // ── A coach and a club's venue (#546) ─────────────────────────────
  CoachNotApprovedError: { status: 403, code: 'COACH_NOT_APPROVED' },
  CoachSuspendedAtClubError: { status: 403, code: 'COACH_SUSPENDED_AT_CLUB' },
  CoachVenueNotFoundError: { status: 404, code: 'VENUE_NOT_FOUND' },
  CoachLinkNotFoundError: { status: 404, code: 'COACH_LINK_NOT_FOUND' },
  // Booking a lesson (#548). No such coach at a venue, or a lesson cannot be
  // booked with them there: not approved, the link ended, no terms or hours.
  LessonLinkNotFoundError: { status: 404, code: 'COACH_NOT_BOOKABLE' },
  // One of the coach's OWN lessons (#549): not theirs, or nobody's.
  LessonNotFoundError: { status: 404, code: 'LESSON_NOT_FOUND' },
  // Coach reviews (#551). Not a completed lesson the caller was on, or
  // somebody else's booking: the two look the same.
  NoLessonToReviewError: { status: 403, code: 'NO_LESSON_TO_REVIEW' },
  // One review per coach per player (decision 24).
  CoachAlreadyReviewedError: { status: 409, code: 'COACH_ALREADY_REVIEWED' },
  CoachReviewNotFoundError: { status: 404, code: 'COACH_REVIEW_NOT_FOUND' },
  OwnCoachReviewReportError: { status: 400, code: 'REPORT_OWN_REVIEW' },
  CoachLinkExistsError: {
    status: 409,
    code: 'COACH_LINK_EXISTS',
    details: (e) => ({ status: (e as Error & { status: string }).status }),
  },
  CoachLinkStateError: {
    status: 409,
    code: 'COACH_LINK_STATE',
    details: (e) => ({ status: (e as Error & { status: string }).status }),
  },
  TeachingInvalidError: {
    status: 400,
    code: 'VALIDATION_ERROR',
    details: (e) => {
      const { field, reason } = e as Error & { field: string; reason: string };
      return { field, reason };
    },
  },
  CoachTimeOffLimitError: { status: 409, code: 'COACH_TIME_OFF_LIMIT' },
  CoachTimeOffNotFoundError: { status: 404, code: 'COACH_TIME_OFF_NOT_FOUND' },
  // A sport whose facts file has not landed yet (src/content/sport-facts).
  SportFactsNotFoundError: { status: 404, code: 'FACT_NOT_FOUND' },

  // The account is gone (deleted from another tab) or never was: from the
  // caller's side that is "not signed in", as GET /me answers a missing row.
  AccountNotFoundForDeletionError: {
    status: 401,
    code: 'UNAUTHORIZED',
    clientMessage: 'Authentication required',
  },

  // ── Google Calendar sync (owner 2026-11-14) ───────────────────────
  // Off on this deployment (GOOGLE_CALENDAR_SYNC): the app hides the switch.
  GoogleCalendarSyncDisabledError: { status: 404, code: 'GOOGLE_CALENDAR_SYNC_DISABLED' },
  GoogleCalendarNotConnectedError: { status: 404, code: 'GOOGLE_CALENDAR_NOT_CONNECTED' },
  // Google refused the grant (removed in the Google account, or expired):
  // «Свържете отново».
  GoogleCalendarRevokedError: { status: 409, code: 'GOOGLE_CALENDAR_REVOKED' },
  // The client showed an older disclosure (#713): refetch, show, ask again.
  GoogleCalendarDisclosureOutdatedError: {
    status: 409,
    code: 'GOOGLE_CALENDAR_DISCLOSURE_OUTDATED',
  },

  // ── «Асистент» (owner 2026-11-14, #704) ──────────────────────────
  // Off on this deployment (ASSISTANT_ENABLED): the app hides the launcher.
  AssistantDisabledError: { status: 404, code: 'ASSISTANT_DISABLED' },
  // «Близък кръг» (P96). Not a playing account, deleted, a block either way,
  // or the caller: one answer, as for an unknown id, so a block is never
  // learned by asking.
  CirclePlayerNotFoundError: { status: 404, code: 'PLAYER_NOT_FOUND' },
  // Not a request to the caller (or gone: declined, cancelled).
  CircleRequestNotFoundError: { status: 404, code: 'CIRCLE_REQUEST_NOT_FOUND' },
  CircleFullError: { status: 409, code: 'CIRCLE_FULL' },
  // Invitations by name (#742). Who cannot be invited reads as unknown, as
  // in the circle.
  GameInvitationPlayerNotFoundError: { status: 404, code: 'PLAYER_NOT_FOUND' },
  // Not an invitation to the caller.
  GameInvitationNotFoundError: { status: 404, code: 'INVITATION_NOT_FOUND' },
  // Answered, taken back, lapsed, or the booking no longer takes players.
  GameInvitationClosedError: { status: 409, code: 'INVITATION_CLOSED' },
  // Past the club's cutoff: a co-player or circle member can still be added.
  GameInvitationTooLateError: { status: 409, code: 'INVITATION_TOO_LATE' },
  // The football lineup (#750).
  LineupNotFootballError: { status: 409, code: 'LINEUP_NOT_FOOTBALL' },
  LineupFormatTooLargeError: { status: 409, code: 'LINEUP_FORMAT_TOO_LARGE' },
  // Not on this lineup, or (for an ask) no longer free: one answer.
  LineupSlotNotFoundError: { status: 409, code: 'LINEUP_SLOT_UNAVAILABLE' },
  LineupPlayerNotOnBookingError: { status: 404, code: 'PLAYER_NOT_FOUND' },
  // Saved teams (#751). Not the caller's team (or one they play in): one answer.
  TeamNotFoundError: { status: 404, code: 'TEAM_NOT_FOUND' },
  LineupTeamNotFoundError: { status: 404, code: 'TEAM_NOT_FOUND' },
  TeamLimitError: { status: 409, code: 'TEAM_LIMIT' },
  // Only somebody who agreed to the owner's close circle joins their team.
  TeamPlayerNotInCircleError: { status: 409, code: 'TEAM_PLAYER_NOT_IN_CIRCLE' },
  TeamInvalidError: { status: 400, code: 'TEAM_INVALID' },
  // Sharing the lineup into the game chat: no lineup yet, or no chat yet.
  LineupNotSetError: { status: 409, code: 'LINEUP_NOT_SET' },
  LineupNoChatError: { status: 409, code: 'LINEUP_NO_CHAT' },
  // A club account, or one that has not chosen its kind: the assistant plays.
  AssistantPlayersOnlyError: { status: 403, code: 'ASSISTANT_PLAYERS_ONLY' },
  MemoryPointNotFoundError: { status: 404, code: 'MEMORY_POINT_NOT_FOUND' },
  MemoryPointEmptyError: { status: 400, code: 'MEMORY_POINT_EMPTY' },
  AssistantConversationNotFoundError: { status: 404, code: 'ASSISTANT_CONVERSATION_NOT_FOUND' },

  // ── 503: ours, not theirs, and retryable ──────────────────────────
  // Google did not answer, or rate-limited us. Nothing is lost; try later.
  GoogleCalendarUnavailableError: { status: 503, code: 'GOOGLE_CALENDAR_UNAVAILABLE' },
  EngineUnavailableError: { status: 503, code: 'ENGINE_UNAVAILABLE' },
  ModerationUnavailableError: { status: 503, code: 'MODERATION_UNAVAILABLE' },
  // The SMS provider is not configured, or did not answer (#500). Nothing
  // was confirmed; the person may try again.
  PhoneVerifyUnavailableError: { status: 503, code: 'PHONE_VERIFY_UNAVAILABLE' },
  // The code email could not be sent (#442): retry later.
  EmailUnavailableError: { status: 503, code: 'EMAIL_UNAVAILABLE' },

  // ── Deliberately ABSENT ───────────────────────────────────────────
  //
  // InvalidTenantIdError, InvalidUserIdError and NestedTenantContextError are
  // programmer errors on the tenancy path. They mean a caller wired something
  // wrong, never that the request was bad. They fall through to a 500 with a
  // generic message ON PURPOSE: the detail would describe our tenancy internals
  // to whoever triggered it, and a 4xx would invite a client to "fix" it.
};

/**
 * Translate any thrown value into the canonical envelope.
 *
 * `AppError` is checked FIRST: it already carries its own status and expose
 * flag, and a subclass that happened to share a name with a table entry must
 * not be silently re-mapped.
 */
export function toV1ErrorResponse(
  error: unknown,
  requestId?: string,
): { payload: ApiErrorResponse; status: number } {
  if (error instanceof AppError) return toApiErrorResponse(error, requestId);

  const name = error instanceof Error ? error.name : '';
  const mapped = DOMAIN_ERROR_MAP[name];

  if (!mapped) return toApiErrorResponse(error, requestId);

  return {
    status: mapped.status,
    payload: {
      error: {
        code: mapped.code,
        // The mapping's own wording wins when it has one — see ErrorMapping.
        message: mapped.clientMessage ?? (error as Error).message,
        requestId,
        ...(mapped.details ? { details: mapped.details(error as Error) } : {}),
      },
    },
  };
}
