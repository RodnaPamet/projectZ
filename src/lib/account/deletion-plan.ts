/**
 * What deleting an account does to every table (#370): the explicit list.
 *
 * ═══ WHY A LIST, AND NOT JUST THE CODE ═══
 *
 * `deleteAccount` (src/app-layer/usecases/account-deletion.ts) is the code. This
 * is the decision, one line per model or column, with the reason, so that a
 * reviewer can check the two against each other and the owner can read what a
 * deletion keeps without reading SQL.
 *
 * `tests/guardrails/account-deletion-plan.test.ts` parses prisma/schema and
 * fails when a relation to `User`, a column that names a user, or a column that
 * can hold personal data (a name, an address, a phone, a picture, free text, an
 * IP address, a device or a credential) is missing here. So a new table cannot
 * survive a deletion silently: it fails the build until somebody decides what
 * happens to it. `tests/integration/account-deletion.test.ts` seeds every live
 * table and checks that the code does what this says.
 *
 * ═══ THE THREE ACTIONS ═══
 *
 *   delete      the rows that name the account are deleted
 *   anonymise   the row stays; the link to the account or the personal part
 *               of it is cleared
 *   keep        stays as it is, for the reason given: a record somebody else
 *               relies on that names the account only by its id, which now
 *               points at a tombstone with nothing personal on it, or data
 *               that is not the person's at all (a club's own, say)
 *
 * An entry without a `field` covers the whole row, every column of it.
 *
 * Plain data, no imports: the guardrail reads it without a database, and the
 * pull request copies its table from it.
 *
 * ═══ AND AFTERWARDS (#465) ═══
 *
 * The plan says what a deletion does to the rows that exist. `NEW_ROWS`, at
 * the end of this file, says what keeps a deleted account from gaining a new
 * one, column by column, and `upcoming` on an entry marks the rows a person
 * must cancel or leave first. `tests/guardrails/account-deletion-new-rows.test.ts`
 * holds both to the schema, to the migrations and to what a request can reach,
 * so a module that ships has to decide them in its own pull request.
 */

export type DeletionAction = 'delete' | 'anonymise' | 'keep';

export interface DeletionPlanEntry {
  /** The Prisma model. */
  model: string;
  /** One column; omitted for the whole row. */
  field?: string;
  action: DeletionAction;
  /** What happens, and why. */
  reason: string;
  /**
   * These rows can be a FUTURE commitment: something the person has to cancel,
   * leave or wait out before the account can go (#465, owner decision 1).
   *
   *   checked        the deletion's refusal reads it today (`upcoming()` in
   *                  account-deletion.ts), and the database refuses a new one
   *                  for a deleted account (`NEW_ROWS` below says `trigger`)
   *   when-shipped   nothing a request can reach writes the model yet. The day
   *                  something does, the guardrail fails until this becomes
   *                  `checked`: the refusal reads it, the profile and the 409
   *                  list it, and the table has its trigger
   */
  upcoming?: 'checked' | 'when-shipped';
}

export const DELETION_PLAN: readonly DeletionPlanEntry[] = [
  // ── The account itself ────────────────────────────────────────────────
  {
    model: 'User',
    field: 'email',
    action: 'anonymise',
    reason:
      'Replaced by deleted-<id>@deleted.playerz.invalid (pinned by the CHECK app_user_deleted_is_scrubbed). ' +
      'Sign-in finds accounts by address, so the same Google or Facebook address then creates a new account and never finds this one.',
  },
  {
    model: 'User',
    field: 'name',
    action: 'anonymise',
    reason: 'Set to null. Every screen that shows the person shows "Изтрит потребител" instead.',
  },
  {
    model: 'User',
    field: 'phone',
    action: 'anonymise',
    reason:
      'The number the account confirmed by SMS code (#500), stored encrypted. Set to null, with phoneVerifiedAt.',
  },
  {
    model: 'User',
    field: 'phoneVerifiedAt',
    action: 'anonymise',
    reason: 'Set to null with the number it described.',
  },
  {
    model: 'User',
    field: 'phoneHash',
    action: 'anonymise',
    reason:
      'The keyed fingerprint of that number, set to null (pinned by the CHECK app_user_deleted_has_no_phone), so the number can confirm another account. While the account has a no-show standing, the fingerprint waits on its carried rows instead: see NoShowCarry.phoneFingerprint.',
  },
  {
    model: 'User',
    field: 'avatarUrl',
    action: 'anonymise',
    reason:
      'Set to null. It names our copy of the sign-in provider’s picture (#458), or the picture the person uploaded (#668), and that object is deleted from media storage too: see DELETION_MEDIA.',
  },
  {
    model: 'User',
    field: 'providerPictureOffAt',
    action: 'anonymise',
    reason:
      'Set to null: when the person uploaded or removed a picture themselves, or a moderator removed one (#668), so that sign-in stopped copying the provider’s picture. Nothing to keep once there is no person.',
  },
  {
    model: 'User',
    field: 'passwordHash',
    action: 'anonymise',
    reason: 'Set to null (it exists for the test suites only).',
  },
  {
    model: 'User',
    field: 'emailVerified',
    action: 'anonymise',
    reason: 'Set to null: it described an address that is gone.',
  },
  {
    model: 'User',
    field: 'mfaSecret',
    action: 'anonymise',
    reason:
      'The second factor’s seed, with mfaEnabledAt and mfaLastUsedStep, set to null; the recovery codes are deleted.',
  },
  {
    model: 'User',
    action: 'anonymise',
    reason:
      'The row stays as a TOMBSTONE with deletedAt set, because bookings, places and the fee ledger name its id and platform grants hang off it by a foreign key that refuses deletion. ' +
      'emailVerified is cleared, the email settings switched off, the language reset, sessionVersion bumped; accountKind and createdAt stay (nothing personal). ' +
      'The trigger app_user_tombstone_final refuses ever changing deletedAt again, so it is never revived; the CHECK app_user_deleted_is_scrubbed keeps every personal column null while it is set. Other columns may still be written, so a maintenance UPDATE across app_user does not abort on a tombstone.',
  },
  {
    model: 'LegalAcceptance',
    field: 'userId',
    action: 'keep',
    reason:
      'Which version of the terms and the privacy policy the account accepted, and when (#462). Kept: the bookings made under those terms stay in the clubs’ records, and this is the record that the account agreed to them. A row holds the text’s name, its version, a language and a moment; it names the account only by its id, which now points at a tombstone. The retention sweep deletes it 5 years after the deletion (#717).',
  },
  {
    model: 'PlayerProfile',
    action: 'delete',
    reason: 'The display name, bio, date of birth, hand and ratings are the person’s own.',
  },
  {
    model: 'PlayerSportLevel',
    action: 'delete',
    reason: 'The sports and self-declared levels are the person’s own.',
  },

  // ── Signing in ────────────────────────────────────────────────────────
  {
    model: 'UserSession',
    action: 'delete',
    reason:
      'Every session row, with its IP address, user agent and token hashes. checkSession then finds no row, so every token of the account (web cookie or native) is signed out on its next request. None is written after: createUserSession refuses a deleted account, P52’s trigger refuses the row under the race, and checkSession refuses any session of one.',
  },
  {
    model: 'PasswordResetToken',
    action: 'delete',
    reason: 'Credentials of the account.',
  },
  {
    model: 'MfaRecoveryCode',
    action: 'delete',
    reason: 'Credentials of the account.',
  },
  {
    model: 'AccountSecurityEvent',
    field: 'userId',
    action: 'keep',
    reason:
      'The security log keeps the event (who enrolled, stepped up or spent a recovery code, and when). The id now names a tombstone.',
  },
  {
    model: 'AccountSecurityEvent',
    field: 'ipAddress',
    action: 'anonymise',
    reason:
      'Set to null, with userAgent: the one log that stores them. P52 lets the append-only trigger admit exactly this update, for an account already deleted and named by app.erasure_user_id, so it runs after the tombstone.',
  },
  {
    model: 'AccountSecurityEvent',
    field: 'userAgent',
    action: 'anonymise',
    reason: 'Set to null, with ipAddress.',
  },
  {
    model: 'AccountSecurityEvent',
    field: 'userSessionId',
    action: 'keep',
    reason: 'An id of a session row that is itself deleted; nothing personal.',
  },
  {
    model: 'AccountSecurityEvent',
    field: 'detailsJson',
    action: 'keep',
    reason: 'What happened (the method, a count); src/lib/auth/mfa.ts puts nothing personal in it.',
  },

  // ── Clubs ─────────────────────────────────────────────────────────────
  {
    model: 'TenantMembership',
    field: 'userId',
    action: 'delete',
    reason:
      'The account’s memberships at every club (PLAYER rows made by booking, COACH rows). The club still lists the person as "Изтрит потребител" from their past bookings.',
  },
  {
    model: 'TenantMembership',
    field: 'invitedById',
    action: 'anonymise',
    reason: 'Set to null on memberships the account invited (a club account only).',
  },
  {
    model: 'Invite',
    field: 'email',
    action: 'delete',
    reason:
      'Staff invitations addressed to the account’s email, whatever their state, matched in any case (a club types the address).',
  },
  {
    model: 'Invite',
    field: 'invitedById',
    action: 'anonymise',
    reason: 'Set to null on invitations the account sent (a club account only).',
  },
  {
    model: 'Invite',
    field: 'tokenHash',
    action: 'keep',
    reason: 'The hash of an invitation link sent by a club to somebody else; not this person’s.',
  },
  {
    model: 'ApiKey',
    field: 'createdByUserId',
    action: 'anonymise',
    reason: 'Set to null: the key is the club’s, the link to who made it goes.',
  },
  {
    model: 'ApiKey',
    field: 'name',
    action: 'keep',
    reason: 'The club’s label for its key; not personal.',
  },
  {
    model: 'ApiKey',
    field: 'tokenHash',
    action: 'keep',
    reason: 'The club’s key; not personal.',
  },
  {
    model: 'PlayerVenueRelationship',
    field: 'playerUserId',
    action: 'delete',
    reason:
      'A club’s notes on the person (tags, the no-show count): there is no person left to act on. The bookings, their no-shows included, stay, and the no-shows that still count are carried first (NoShowCarry). Tags do not carry over.',
  },
  {
    model: 'PlayerVenueRelationship',
    field: 'tags',
    action: 'delete',
    reason: 'Deleted with the row above.',
  },
  {
    model: 'PlayerVenueRelationship',
    field: 'noShowBlockClearedByUserId',
    action: 'anonymise',
    reason: 'Set to null where the account was the staff member who lifted a block.',
  },
  {
    model: 'NoShowCarry',
    field: 'deletedUserId',
    action: 'keep',
    reason:
      'Owner decision (#370 review): a no-show standing is not escaped by deleting the account. Each no-show that still counts at a club is kept, one row each, naming the tombstone, until it stops counting (90 days from the booking’s start); the completion sweep drops it then. Nothing when nothing counts.',
  },
  {
    model: 'NoShowCarry',
    field: 'fingerprint',
    action: 'keep',
    reason:
      'A keyed HMAC of the address (src/lib/account/no-show-fingerprint.ts), never the address: how the next account made with the same address takes the standing over. Kept and dropped with its row; rotating DATA_ENCRYPTION_KEY ends every carry-over.',
  },
  {
    model: 'NoShowCarry',
    field: 'phoneFingerprint',
    action: 'keep',
    reason:
      'A keyed HMAC of the phone number the account had confirmed (src/lib/account/phone-fingerprint.ts), never the number: how the next account to confirm that number takes the no-show standing over (#500, owner decision 2026-10-13: a number carries blocks). Written only while a no-show still counts, and deleted with the row when it lapses (90 days).',
  },
  {
    model: 'NoShowCarry',
    field: 'inheritedByUserId',
    action: 'delete',
    reason:
      'Rows the account took over from one deleted before it. Its own deletion carries them again, with its own no-shows, under its own tombstone, then deletes these, so nothing counts twice.',
  },

  // ── Bookings: the club's records ──────────────────────────────────────
  {
    model: 'Booking',
    field: 'bookedByUserId',
    action: 'keep',
    upcoming: 'checked',
    reason:
      'Owner decision 2 (#370): a booking stays in the club’s records, because its statement and the platform fee are computed from it. ' +
      'It names a tombstone, shown as "Изтрит потребител" in the diary, the players list, the booking and its players. Deletion is refused while one is upcoming.',
  },
  {
    model: 'Booking',
    field: 'guestName',
    action: 'anonymise',
    reason:
      'Set to null on the bookings the account booked: a desk booking linked to the account carries the name the desk typed, so the diary would still name the person. Guest bookings that were never linked are not the account’s and are untouched.',
  },
  {
    model: 'Booking',
    field: 'guestPhone',
    action: 'anonymise',
    reason: 'Set to null on the bookings the account booked, with guestName.',
  },
  {
    model: 'Booking',
    field: 'guestEmail',
    action: 'anonymise',
    reason: 'Set to null on the bookings the account booked, with guestName.',
  },
  {
    model: 'Booking',
    field: 'notes',
    action: 'anonymise',
    reason:
      'Set to null on the bookings the account booked: free text ("ring the bell, gate code 4471").',
  },
  {
    model: 'Booking',
    field: 'cancellationReasonJson',
    action: 'anonymise',
    reason:
      'On the bookings the account booked, the free-text `reason` inside it is set to null; the refund quote beside it stays, as the record of the money.',
  },
  {
    model: 'BookingParticipant',
    field: 'userId',
    action: 'keep',
    upcoming: 'checked',
    reason:
      'The account’s places on other people’s bookings stay, as the booking does: the people on a game are part of its record. Shown as "Изтрит потребител". Deletion is refused while one is upcoming.',
  },
  {
    model: 'OpenGame',
    field: 'note',
    action: 'anonymise',
    reason:
      'The note the account wrote on a game it opened (#376), set to null. The game stays with its booking: the people who joined it are part of that booking’s record.',
  },
  {
    model: 'OpenGameRequest',
    field: 'userId',
    action: 'delete',
    reason:
      'The account’s requests to join other people’s games (#376), every state. A request it was accepted on has also put it on a booking, and that place stays as BookingParticipant says; deletion is refused while one is upcoming. The bookers’ bell rows about these requests name the account and are deleted with them.',
  },
  {
    model: 'OpenGameRequest',
    field: 'note',
    action: 'delete',
    reason: 'The note the account wrote to a booker when asking; deleted with the request.',
  },
  {
    model: 'BookingParticipant',
    field: 'guestName',
    action: 'keep',
    reason:
      'A guest the booker named on a kept booking: the guest’s, not the account’s, and part of the booking’s record.',
  },
  {
    model: 'BookingParticipant',
    field: 'guestEmail',
    action: 'keep',
    reason: 'As guestName: the guest’s.',
  },
  {
    model: 'BookingSeries',
    field: 'customerUserId',
    action: 'keep',
    reason:
      'A weekly series the club entered for the person stays with its occurrences (bookings, kept). It names a tombstone.',
  },
  {
    model: 'BookingSeries',
    field: 'customerName',
    action: 'anonymise',
    reason:
      'Emptied on the series linked to the account (NOT NULL, so an empty string): the name the desk typed for the person.',
  },
  {
    model: 'BookingSeries',
    field: 'customerPhone',
    action: 'anonymise',
    reason: 'Emptied with customerName.',
  },
  {
    model: 'BookingSeries',
    field: 'notes',
    action: 'anonymise',
    reason: 'Set to null on the series linked to the account.',
  },
  {
    model: 'BookingSeries',
    field: 'createdByUserId',
    action: 'keep',
    reason: 'The staff member who entered it (a club account); the id names a tombstone.',
  },
  {
    model: 'BookingInviteLink',
    field: 'createdByUserId',
    action: 'delete',
    reason:
      'The links the account made to share its bookings. Each died when its booking started, and an account with an upcoming booking cannot be deleted.',
  },
  {
    model: 'BookingInviteLink',
    field: 'revokedByUserId',
    action: 'anonymise',
    reason: 'Set to null anywhere the account stopped a link it did not make.',
  },
  {
    model: 'BookingInviteLink',
    field: 'tokenHash',
    action: 'delete',
    reason: 'Deleted with the account’s links; another booker’s links are not the account’s.',
  },
  {
    model: 'Cancellation',
    field: 'cancelledByUserId',
    action: 'keep',
    reason: 'Who cancelled a kept booking: part of its record, and the id names a tombstone.',
  },
  {
    model: 'Cancellation',
    field: 'reason',
    action: 'keep',
    reason: 'Why a kept booking was cancelled: the club’s record of it.',
  },
  {
    model: 'CheckIn',
    field: 'userId',
    action: 'keep',
    reason: 'A check-in on a kept booking (nothing writes them yet); the id names a tombstone.',
  },
  {
    model: 'Refund',
    field: 'reason',
    action: 'keep',
    reason: 'A financial record of a kept booking.',
  },
  {
    model: 'Payment',
    field: 'failureReasonJson',
    action: 'keep',
    reason: 'What the payment provider said about a failed charge: a financial record.',
  },

  // ── Money ─────────────────────────────────────────────────────────────
  {
    model: 'ClubFeeLine',
    action: 'keep',
    reason:
      'The platform fee ledger: append-only, and it names no person at all, only the booking, venue and court.',
  },
  {
    model: 'TournamentFeeLine',
    action: 'keep',
    reason:
      'playerz’s cut of entry fees paid online (#581): append-only, and it names no person, only the entry and the tournament.',
  },
  {
    model: 'CreditLedgerEntry',
    field: 'userId',
    action: 'keep',
    reason:
      'An append-only money ledger (its trigger refuses changes); a balance must stay reconstructable. The id names a tombstone. Unused credit is lost with the account: the owner’s decision is warn, then allow, so the profile and the deletion dialog list each club’s balance first.',
  },
  {
    model: 'BookingSplit',
    field: 'userId',
    action: 'keep',
    reason:
      'A share of a kept booking’s price (nothing writes them yet); the id names a tombstone.',
  },
  {
    model: 'BookingSplit',
    field: 'inviteEmail',
    action: 'anonymise',
    reason: 'Set to null on the account’s shares.',
  },
  {
    model: 'BookingSplit',
    field: 'tokenHash',
    action: 'keep',
    reason: 'The hash of a payment link; not personal.',
  },
  {
    model: 'Membership',
    field: 'playerUserId',
    action: 'keep',
    reason:
      'A club’s membership plan sold to the person: a commercial record (nothing writes them yet).',
  },
  {
    model: 'SeasonPass',
    field: 'playerUserId',
    action: 'keep',
    reason: 'A pass sold to the person: a commercial record (nothing writes them yet).',
  },
  {
    model: 'SeasonPass',
    field: 'name',
    action: 'keep',
    reason: 'The pass’s product name; not personal.',
  },

  // ── Reviews and moderation ────────────────────────────────────────────
  {
    model: 'Review',
    field: 'authorUserId',
    action: 'delete',
    reason:
      'The account’s reviews, and every venue they rated has its rating recomputed in the same transaction.',
  },
  {
    model: 'Review',
    field: 'body',
    action: 'delete',
    reason: 'Deleted with the review.',
  },
  {
    model: 'ModerationCase',
    field: 'reportedByUserId',
    action: 'anonymise',
    reason: 'Set to null: the case stays, the reporter goes.',
  },
  {
    model: 'ModerationCase',
    field: 'resolvedByUserId',
    action: 'keep',
    reason: 'Which moderator decided: the accountability record. The id names a tombstone.',
  },
  {
    model: 'ModerationCase',
    field: 'reason',
    action: 'keep',
    reason: 'Why the case was opened: a classifier category, not personal.',
  },
  {
    model: 'ContentReport',
    field: 'reporterUserId',
    action: 'delete',
    reason: 'The account’s own reports.',
  },
  {
    model: 'ContentReport',
    field: 'reason',
    action: 'delete',
    reason: 'Deleted with the report.',
  },

  // ── Notifications and devices ─────────────────────────────────────────
  {
    model: 'Notification',
    field: 'userId',
    action: 'delete',
    reason:
      'The account’s bell. Also deleted: other people’s bell rows that name the account, since their copy carries its name: a player joined or left (found by the place, which the club’s audit log keeps after the person left or was removed), or was added or removed by the account as booker.',
  },
  {
    model: 'Notification',
    field: 'body',
    action: 'delete',
    reason: 'Deleted with the rows above.',
  },
  {
    model: 'EmailOutbox',
    field: 'userId',
    action: 'delete',
    reason: 'The account’s email, sent or not, with the copy it carries.',
  },
  {
    model: 'FavouriteVenue',
    action: 'delete',
    reason: 'The account’s favourite clubs (#672).',
  },
  {
    model: 'GoogleCalendarConnection',
    action: 'delete',
    reason:
      'The account’s Google Calendar connection (owner 2026-11-14): the encrypted grant, the Google address and the calendar id. The grant is revoked at Google once the deletion commits; the «playerz» calendar stays in the person’s own Google account.',
  },
  {
    model: 'CalendarOAuthState',
    action: 'delete',
    reason: 'A Google consent the account started: a hash and a ten-minute expiry.',
  },
  {
    model: 'AssistantTurn',
    action: 'delete',
    reason:
      'What the account asked «Асистент» and the answers it was sent (#704): the person’s own words, at no club.',
  },
  {
    model: 'AssistantConversation',
    action: 'delete',
    reason:
      'The account’s conversations with «Асистент» (#704): ids and times; the turns go with them.',
  },
  {
    model: 'AssistantMemoryFact',
    action: 'delete',
    reason:
      'What «Асистент» remembered about the account (#704), with the sentence each point was learned from, the forgotten ones included.',
  },
  {
    model: 'AssistantSpend',
    action: 'delete',
    reason: 'What «Асистент» cost per day for the account (#704), against the daily cap.',
  },
  {
    model: 'PushSubscription',
    action: 'delete',
    reason: 'The account’s browsers: endpoint, keys and user agent.',
  },
  {
    model: 'DeviceToken',
    action: 'delete',
    reason: 'The account’s phones: the APNs token and the device name.',
  },
  {
    model: 'IllegalContentNotice',
    action: 'keep',
    reason:
      'A notice of illegal content from the public form (#715, DSA Art. 16): linked to no account, signed in or not. The retention sweep clears the sender’s name and email 6 months after the decision and deletes the notice 5 years after it, with its moderation case.',
  },
  {
    model: 'ContactRequest',
    action: 'keep',
    reason:
      'An enquiry from the landing page: anonymous, linked to no account. A person who asks for one to be erased is answered by the operator (docs/platform-admin-runbook.md). The retention sweep deletes it 2 years after the last enquiry from the same address or number (#717).',
  },

  // ── Platform ──────────────────────────────────────────────────────────
  {
    model: 'PlatformAdminGrant',
    field: 'userId',
    action: 'keep',
    reason:
      'A grant row is never deleted (its trigger refuses it: who held platform authority is the record). A live grant is REVOKED by the deletion, with the account as the revoker.',
  },
  {
    model: 'PlatformAdminGrant',
    field: 'grantedByUserId',
    action: 'keep',
    reason: 'Who issued a grant: the accountability record. The id names a tombstone.',
  },
  {
    model: 'PlatformAdminGrant',
    field: 'revokedByUserId',
    action: 'keep',
    reason: 'Who ended a grant: the accountability record.',
  },
  {
    model: 'PlatformAdminGrant',
    field: 'reason',
    action: 'keep',
    reason: 'Why a grant was issued: the accountability record.',
  },
  {
    model: 'PlatformAuditEntry',
    field: 'actorUserId',
    action: 'keep',
    reason: 'An append-only record of what a platform admin did. The id names a tombstone.',
  },
  {
    model: 'PlatformAuditEntry',
    field: 'ipAddress',
    action: 'keep',
    reason:
      'Never written: no platform route passes an address to the platform audit writer, and the guardrail keeps it so. Nothing to erase.',
  },
  {
    model: 'PlatformAuditEntry',
    field: 'userAgent',
    action: 'keep',
    reason: 'Never written, as ipAddress.',
  },
  {
    model: 'PlatformAuditEntry',
    field: 'reason',
    action: 'keep',
    reason: 'The admin’s stated reason: the accountability record.',
  },
  {
    model: 'PlatformAuditEntry',
    field: 'detailsJson',
    action: 'keep',
    reason: 'What the admin did (ids, counts, before and after): the accountability record.',
  },
  {
    model: 'AuditEntry',
    field: 'actorUserId',
    action: 'keep',
    reason:
      'A club’s append-only history: the event stays (P26: "erasure is handled by anonymising the User row, not by deleting history"). The id names a tombstone. The retention sweep deletes it after 5 years (#717, P92).',
  },
  {
    model: 'AuditEntry',
    field: 'ipAddress',
    action: 'keep',
    reason:
      'Never written: no caller passes an address to appendAuditEntry, and the guardrail keeps it so. Nothing to erase.',
  },
  {
    model: 'AuditEntry',
    field: 'userAgent',
    action: 'keep',
    reason: 'Never written, as ipAddress.',
  },
  {
    model: 'AuditEntry',
    field: 'details',
    action: 'keep',
    reason:
      'The club’s own history, append-only. About a player it holds ids; where it holds words, they are what the club’s staff typed (a desk customer’s name, a note, the address a staff invitation went to): the club’s record, as its bookings are.',
  },
  {
    model: 'AuditEntry',
    field: 'detailsJson',
    action: 'keep',
    reason: 'As details.',
  },

  // ── Modules not built yet: no route writes these, decided anyway ──────
  // ── Coaches (#377, P71) ───────────────────────────────────────────────
  {
    model: 'CoachProfile',
    action: 'delete',
    reason:
      'The coach’s own profile: the text, the qualifications, the owner’s decision and note. A coach who is gone has no page, so the whole row goes, and its sports with it.',
  },
  {
    model: 'CoachProfileSport',
    action: 'delete',
    reason: 'The sports and levels the coach taught; deleted with the profile (ON DELETE CASCADE).',
  },
  {
    model: 'CoachCertificate',
    action: 'delete',
    reason:
      'The certificate the coach uploaded for the owner’s approval: a personal document, kept only while the coach is active (owner decision 17), so it goes with the account.',
  },
  {
    model: 'CoachTimeOff',
    action: 'delete',
    reason: 'The coach’s days away; nobody is left to be away.',
  },
  {
    model: 'Coach',
    field: 'userId',
    action: 'keep',
    reason:
      'The link to a venue stays, set to ENDED, because the lessons that were taught there point at it. The id names a tombstone; the weekly hours on it are deleted.',
  },
  {
    model: 'Coach',
    field: 'decidedByUserId',
    action: 'keep',
    reason:
      'Which member of the club accepted or declined the coach: the club’s record. The id names a tombstone.',
  },
  {
    model: 'Coach',
    field: 'endedByUserId',
    action: 'keep',
    reason:
      'Who ended the link: a member of the club, or the coach. A deletion ends the coach’s live links and names the tombstone here.',
  },
  {
    model: 'CoachLesson',
    field: 'coachUserId',
    action: 'keep',
    upcoming: 'checked',
    reason:
      'A lesson that was taught stays with its booking, as the booking does: it is the club’s record and the player’s. The coach is shown as "Изтрит потребител". Deletion is refused while a lesson is still to be taught.',
  },
  {
    model: 'CoachReview',
    field: 'authorUserId',
    action: 'delete',
    reason: 'The account’s reviews of coaches.',
  },
  {
    model: 'CoachReview',
    field: 'coachUserId',
    action: 'delete',
    reason: 'The reviews of the account as a coach: there is no coach page left to show them on.',
  },
  {
    model: 'CoachReview',
    field: 'body',
    action: 'delete',
    reason: 'Deleted with the review.',
  },
  {
    model: 'XpEvent',
    action: 'delete',
    reason: 'The account’s points. P18 permits DELETE on this log for exactly this.',
  },
  {
    model: 'UserAchievement',
    action: 'delete',
    reason: 'The account’s badges.',
  },
  {
    model: 'SkillRatingHistory',
    action: 'delete',
    reason: 'The account’s own rating history.',
  },
  {
    model: 'MatchParticipant',
    field: 'userId',
    action: 'keep',
    reason: 'A match other people played and were rated on; the id names a tombstone.',
  },
  {
    model: 'MatchResultRecord',
    field: 'reportedByUserId',
    action: 'keep',
    reason: 'Who reported a result others were rated on; the id names a tombstone.',
  },
  {
    model: 'MatchReport',
    field: 'reportedByUserId',
    action: 'keep',
    reason:
      'Who reported the result of a booking others played (#378); the id names a tombstone, shown as «Изтрит потребител».',
  },
  {
    model: 'MatchReport',
    field: 'answeredByUserId',
    action: 'keep',
    reason: 'Who on the other side confirmed or rejected that result; the id names a tombstone.',
  },
  {
    model: 'MatchReport',
    field: 'decidedByUserId',
    action: 'keep',
    reason: "The club's staff member who decided or entered a result; the id names a tombstone.",
  },
  {
    model: 'Conversation',
    field: 'createdById',
    action: 'keep',
    reason: 'A conversation other people are in; the id names a tombstone.',
  },
  {
    model: 'Conversation',
    field: 'playerUserId',
    action: 'keep',
    reason:
      'The player of a club conversation (#375). The club keeps the conversation, which then names "Изтрит потребител" and takes no new messages; the id names a tombstone, and `pairKey` holds the same id for the same reason.',
  },
  {
    model: 'Conversation',
    field: 'blockedByUserId',
    action: 'keep',
    reason:
      'Who pressed a club conversation’s block (#375). The block is the side’s, not the person’s, and stands; the id names a tombstone.',
  },
  {
    model: 'ConversationParticipant',
    field: 'userId',
    action: 'anonymise',
    reason:
      'The account leaves every conversation (leftAt set). The row stays, so it does not vanish from the others’ history (the schema’s rule); the others see "Изтрит потребител" and cannot write to it any more.',
  },
  {
    model: 'ChatMessage',
    field: 'senderId',
    action: 'keep',
    reason:
      'The message stays as a tombstone in the others’ scrollback, its sender shown as "Изтрит потребител"; the id names a tombstone.',
  },
  {
    model: 'ChatMessage',
    field: 'body',
    action: 'anonymise',
    reason:
      'The ciphertext is emptied, attachments cleared and deletedAt set on every message the account sent, as a player or for a club: the schema’s own soft delete, "message deleted". What the others wrote to them stays theirs.',
  },
  {
    model: 'UserBlock',
    action: 'delete',
    reason: 'Blocks by and of the account.',
  },
  {
    model: 'CircleLink',
    action: 'delete',
    reason:
      '«Близък кръг» (P96): the account’s connections and requests, both ways. The other person’s circle simply no longer has them.',
  },
  {
    model: 'LineupSlot',
    field: 'userId',
    action: 'anonymise',
    reason:
      'Set to null (#750): the person comes off every lineup, and the position reads as free. The slot, its number and captain mark stay: they are the booker\u2019s arrangement.',
  },
  {
    model: 'Team',
    action: 'delete',
    reason:
      'Saved teams (#751, P99) the account made, with their players (typed names included): they are its own arrangement. The team chat stays for the people in it, as a game chat does.',
  },
  {
    model: 'TeamMember',
    action: 'delete',
    reason:
      'The account\u2019s places in other people\u2019s teams: it comes off them, and out of their chats with the rest of its conversations.',
  },
  {
    model: 'GameInvitation',
    action: 'delete',
    reason:
      'Invitations to games (#742, P97) the account sent or received. A waiting one frees its place; an accepted one is history, and the player stays on the booking as its own row.',
  },
  {
    model: 'TournamentEntry',
    field: 'playerUserId',
    action: 'keep',
    upcoming: 'checked',
    reason:
      'An entry in a club’s tournament (#579), and a bracket other people played; the id names a tombstone. Deletion is refused while an entry is live in a tournament not yet over: withdraw first.',
  },
  {
    model: 'TournamentEntry',
    field: 'partnerUserId',
    action: 'keep',
    upcoming: 'checked',
    reason:
      'The partner named on an entry (#579, decision 50): as playerUserId. The partner may withdraw it, and deletion waits until they have.',
  },
  {
    model: 'TournamentEntry',
    field: 'decidedByUserId',
    action: 'keep',
    reason: 'The club staff member who confirmed or declined an entry; the id names a tombstone.',
  },
  {
    model: 'TournamentEntry',
    field: 'withdrawnByUserId',
    action: 'keep',
    reason: 'Who of the pair withdrew an entry; the id names a tombstone.',
  },
  {
    model: 'Tournament',
    field: 'createdByUserId',
    action: 'keep',
    reason: 'The club staff member who created a tournament; the id names a tombstone.',
  },
  {
    model: 'TournamentMatch',
    field: 'decidedByUserId',
    action: 'keep',
    reason: 'The club staff member who recorded a walkover (#580); the id names a tombstone.',
  },
  {
    model: 'WearableConnection',
    action: 'delete',
    reason: 'The account’s Strava (or other) link: encrypted tokens and the provider’s athlete id.',
  },
  {
    model: 'Activity',
    action: 'delete',
    reason: 'The account’s runs and rides.',
  },

  // ── Aggregates ────────────────────────────────────────────────────────
  {
    model: 'UsageDaily',
    action: 'keep',
    reason:
      'Counts per day, event and venue, with nothing that names a person (tests/guardrails/usage-no-personal-data.test.ts).',
  },
];

/**
 * What deleting an account does to the person's objects in media storage
 * (#458), which no table holds: one line per prefix they live under.
 * `tests/guardrails/account-deletion-plan.test.ts` fails when a prefix that
 * src/lib/media/keys.ts builds from an account's id is missing here, or when
 * the deletion stops purging it.
 */
export const DELETION_MEDIA: readonly {
  prefix: string;
  action: 'delete';
  reason: string;
}[] = [
  {
    prefix: 'avatars/{userId}/',
    action: 'delete',
    reason:
      'Every copy of the profile picture, the provider’s and any the person uploaded (#668), deleted once the deletion has committed (purgeAccountMedia, from /me/profile and from scripts/delete-account.ts alike). ' +
      'Storage is not part of the transaction: a failure is logged, and the daily media sweep deletes every copy a deleted account still has.',
  },
];

/**
 * Columns the guardrail's net catches that hold no person's data: a club's or
 * a venue's own business data, product names, a retired table. Listed rather
 * than filtered by a cleverer pattern, so each one is a decision somebody read.
 *
 * A CLUB account is not deleted by the self-service path (owner decision 3);
 * its club and venues are the platform's to retire, see #370's follow-up.
 */
export const NOT_PERSONAL: Readonly<Record<string, string>> = {
  'VenueOrg.name': 'the club’s name',
  'VenueOrg.description': 'what the club says about itself on its public page (#530)',
  'VenueOrg.contactEmail': 'the club’s contact address, published by the club',
  'VenueOrg.contactPhone': 'the club’s contact phone, published by the club',
  'VenueOrg.addressLine': 'the club’s address',
  'Venue.name': 'a venue’s name',
  'Venue.addressLine': 'a venue’s public address',
  'Venue.phone': 'a venue’s public phone',
  'Venue.email': 'a venue’s public address',
  'Venue.lat': 'a venue’s location',
  'Venue.lng': 'a venue’s location',
  'Venue.coverPhotoUrl': 'a venue’s photo',
  'Resource.name': 'a court’s name',
  'PricingRule.name': 'a pricing rule’s label',
  'TenantCustomRole.name': 'a club’s role label',
  'ClubFeeLine.venueName': 'a venue’s name on the fee ledger',
  'ClubFeeLine.courtName': 'a court’s name on the fee ledger',
  'TournamentFeeLine.tournamentName': 'a tournament’s name on the fee ledger',
  'Achievement.name': 'a badge’s name',
  'Tournament.name': 'a tournament’s name',
};

// ─────────────────────────────────────────────────────────────────────────
// AFTER THE DELETION: what a deleted account can still gain (#465)
// ─────────────────────────────────────────────────────────────────────────

/**
 * How "a deleted account gains nothing new" is held for one column that names
 * a user.
 *
 *   trigger     `account_not_deleted('<column>')` on the table (P52, P64, P69):
 *               the database refuses the row, and takes a lock that makes a
 *               write racing the deletion wait for it and then fail
 *   unwritten   nothing a request can reach writes the model: no route, page,
 *               layout, action or middleware imports a file that creates one.
 *               The guardrail fails the day that stops being true
 *   reason      something live writes it, there is no trigger, and `why` says
 *               why that is right
 */
export type NewRowsRule =
  { held: 'trigger' } | { held: 'unwritten' } | { held: 'reason'; why: string };

const TRIGGER: NewRowsRule = { held: 'trigger' };
const UNWRITTEN: NewRowsRule = { held: 'unwritten' };

/**
 * A column that records WHO DID something to a row that is somebody else's: a
 * staff member, a moderator, an operator. The plan keeps such an id on the
 * tombstone or sets it to null, because the id names nobody once the account
 * is scrubbed. One written in the instant the actor's own deletion commits is
 * the same thing, and refusing it would undo a club's action for no gain.
 */
const actor = (who: string): NewRowsRule => ({
  held: 'reason',
  why: `Records who acted (${who}), on a row that is not theirs. The id names a scrubbed tombstone, as the plan already keeps or clears it; refusing the row would undo the action it records.`,
});

/**
 * Every column that names a user, as `Model.column`: the same columns the
 * plan's guardrail finds (a relation to `User`, or a user id by name).
 */
/**
 * The rows a counted result writes for each player in it (#575): their part in
 * the match and their new rating.
 */
const RATED_ON_A_RESULT: NewRowsRule = {
  held: 'reason',
  why: 'A booking\u2019s result counted for everyone who played it (#575): a player who deleted the account after the match is in it as a tombstone, so the other players are rated on the match they played. Nothing shows a tombstone\u2019s rating or record.',
};

export const NEW_ROWS: Readonly<Record<string, NewRowsRule>> = {
  // ── Bookings and places: the commitments (P52) ──────────────────────────
  'Booking.bookedByUserId': TRIGGER,
  'BookingParticipant.userId': TRIGGER,
  'BookingSeries.customerUserId': TRIGGER,
  'BookingSeries.createdByUserId': actor('the staff member who entered the series'),
  'BookingInviteLink.createdByUserId': TRIGGER,
  'BookingInviteLink.revokedByUserId': actor('whoever stopped a link'),
  'BookingSplit.userId': TRIGGER,
  'Cancellation.cancelledByUserId': actor('whoever cancelled a kept booking'),

  // ── The account's own things ────────────────────────────────────────────
  'UserSession.userId': TRIGGER,
  'TenantMembership.userId': TRIGGER,
  'TenantMembership.invitedById': actor('the club account that sent the invitation'),
  'Invite.invitedById': actor('the club account that sent the invitation'),
  'Notification.userId': TRIGGER,
  'EmailOutbox.userId': TRIGGER,
  'LegalAcceptance.userId': TRIGGER,
  'AccountSecurityEvent.userId': TRIGGER,
  'MfaRecoveryCode.userId': TRIGGER,
  'DeviceToken.userId': TRIGGER,
  'PushSubscription.userId': TRIGGER,
  'FavouriteVenue.userId': TRIGGER,
  'GoogleCalendarConnection.userId': TRIGGER,
  'CalendarOAuthState.userId': TRIGGER,
  'AssistantConversation.userId': TRIGGER,
  'AssistantTurn.userId': TRIGGER,
  'AssistantMemoryFact.userId': TRIGGER,
  'AssistantSpend.userId': TRIGGER,
  'PlayerSportLevel.userId': TRIGGER,

  // ── What a club holds about a player ────────────────────────────────────
  'PlayerVenueRelationship.playerUserId': TRIGGER,
  'PlayerVenueRelationship.noShowBlockClearedByUserId': actor(
    'the staff member who lifted a no-show block',
  ),
  'CreditLedgerEntry.userId': {
    held: 'reason',
    why: 'An append-only money ledger. Staff cannot credit a deleted account (players.ts refuses it by name). What else writes here settles a booking that is kept, such as the refund when a club cancels it, and that must not fail because the payer has since gone. The id names a tombstone.',
  },
  'NoShowCarry.deletedUserId': {
    held: 'reason',
    why: 'Names the tombstone by design: it is written BY the deletion, to carry the no-shows that still count (owner decision, #370 review).',
  },
  'NoShowCarry.inheritedByUserId': TRIGGER,

  // ── Open play (#376) ────────────────────────────────────────────────────
  'OpenGameRequest.userId': TRIGGER,

  // ── Messages (#375) ─────────────────────────────────────────────────────
  'Conversation.createdById': TRIGGER,
  'Conversation.playerUserId': TRIGGER,
  'Conversation.blockedByUserId': actor('the participant who pressed the block'),
  'ConversationParticipant.userId': TRIGGER,
  'ChatMessage.senderId': TRIGGER,
  'UserBlock.blockerId': TRIGGER,
  'UserBlock.blockedId': TRIGGER,
  'CircleLink.requesterId': TRIGGER,
  'CircleLink.addresseeId': TRIGGER,
  'GameInvitation.inviterId': TRIGGER,
  'GameInvitation.inviteeId': TRIGGER,
  'LineupSlot.userId': TRIGGER,
  'Team.ownerUserId': TRIGGER,
  'TeamMember.userId': TRIGGER,

  // ── Reviews and reports ─────────────────────────────────────────────────
  'Review.authorUserId': TRIGGER,
  'ContentReport.reporterUserId': TRIGGER,
  'ModerationCase.reportedByUserId': TRIGGER,
  'ModerationCase.resolvedByUserId': actor('the moderator who decided'),

  // ── The histories ───────────────────────────────────────────────────────
  'AuditEntry.actorUserId': actor('whoever did what a club’s history records'),
  'PlatformAuditEntry.actorUserId': actor('the operator, in the platform’s own history'),

  // ── Coaches (#377, P71) ──────────────────────────────────────────────────
  'CoachProfile.userId': TRIGGER,
  'CoachProfile.decidedByUserId': actor('the platform admin who approved or declined the coach'),
  'CoachProfileSport.userId': TRIGGER,
  'CoachCertificate.userId': TRIGGER,
  'CoachTimeOff.userId': TRIGGER,
  'Coach.userId': TRIGGER,
  'Coach.decidedByUserId': actor('the member of the club who accepted or declined the coach'),
  'Coach.endedByUserId': actor('whoever ended the coach’s link to the venue'),
  'CoachLesson.coachUserId': TRIGGER,
  'CoachReview.authorUserId': TRIGGER,
  'CoachReview.coachUserId': TRIGGER,

  // ── Not written by anything a request can reach ─────────────────────────
  'PlatformAdminGrant.userId': UNWRITTEN,
  'PlatformAdminGrant.grantedByUserId': UNWRITTEN,
  'PlatformAdminGrant.revokedByUserId': UNWRITTEN,
  'PlayerProfile.userId': UNWRITTEN,
  'PasswordResetToken.userId': UNWRITTEN,
  'ApiKey.createdByUserId': UNWRITTEN,
  'CheckIn.userId': UNWRITTEN,
  'Membership.playerUserId': UNWRITTEN,
  'SeasonPass.playerUserId': UNWRITTEN,
  'TournamentEntry.playerUserId': TRIGGER,
  'TournamentEntry.partnerUserId': TRIGGER,
  'TournamentEntry.decidedByUserId': actor(
    'the club staff member who confirmed or declined an entry',
  ),
  'TournamentEntry.withdrawnByUserId': {
    held: 'reason',
    why: 'Written by the person withdrawing, signed in and on the entry: an account being deleted has none left to withdraw, deletion waits until they have (`upcoming`), and the row is their own.',
  },
  'Tournament.createdByUserId': actor('the club staff member who created a tournament'),
  'TournamentMatch.decidedByUserId': actor('the club staff member who recorded a walkover'),
  'MatchParticipant.userId': RATED_ON_A_RESULT,
  'MatchResultRecord.reportedByUserId': actor('who reported or decided a counted result'),
  // A result (#575): who reported it and who answered it have P79's trigger;
  // the club's staff member who decided it is an actor.
  'MatchReport.reportedByUserId': TRIGGER,
  'MatchReport.answeredByUserId': TRIGGER,
  'MatchReport.decidedByUserId': actor('the club staff member who decided or entered a result'),
  'SkillRatingHistory.userId': {
    held: 'reason',
    why: 'Written for the living only: rating a result reads a deleted player as an opponent and writes no row for them (`recordMatch`, #582), so the history deleted with the account stays deleted.',
  },
  'XpEvent.userId': UNWRITTEN,
  'UserAchievement.userId': UNWRITTEN,
  'WearableConnection.userId': UNWRITTEN,
  'Activity.userId': UNWRITTEN,
};
