import { globSync, readFileSync } from 'node:fs';

/**
 * WHO IS ALLOWED TO BYPASS TENANT ISOLATION, PINNED BY NAME.
 *
 * `runAsSuperuser` binds `app_superuser`, which holds BYPASSRLS. Inside it,
 * every policy in the database stops applying: a query sees every club's rows,
 * and nothing raises. It is the one binding with no safety net underneath it.
 *
 * ═══ WHY A PIN, AND NOT A RULE ═══
 *
 * There is no test that can decide whether a given cross-tenant read is
 * legitimate — that is a judgement about the feature. So this does not try. It
 * records the set of files that hold the privilege TODAY, and fails when the
 * set changes, which turns "I reached for the superuser binding" from an
 * invisible edit into a deliberate one somebody has to defend in review.
 *
 * ═══ WHY THIS IS THE GUARDRAIL THAT WAS MISSING ═══
 *
 * `route-db-binding` requires every route to NAME a binding, and it accepts
 * `runAsSuperuser` as a valid answer (BINDINGS, that file). So "this route
 * bypasses RLS entirely" already satisfied the only structural check there was.
 *
 * That matters most right now. P31 added `asPlatformAdmin`, which cannot run
 * without writing an append-only audit row naming who, which grant and why.
 * Without this pin, that door stands beside an open wall: the next feature that
 * needs something `asPlatformAdmin` does not expose just calls
 * `runAsSuperuser`, gets the same reach with none of the accountability, and
 * ships green.
 *
 * And the stakes are not theoretical: `DATABASE_URL` connects as a role that is
 * `rolsuper=true, rolbypassrls=true`, so RLS is a property of the binding
 * rather than of the connection until P24 is adopted.
 *
 * ═══ ADDING A FILE HERE ═══
 *
 * Adding a line to this list is allowed. It is meant to be the moment somebody
 * asks whether the answer is `asPlatformAdmin` — which keeps the same reach and
 * makes it answerable afterwards — and, if it genuinely is not, says in the PR
 * why an unaudited cross-tenant read is right.
 */

/** Every file that may reach for BYPASSRLS, and why the privilege is there. */
const ALLOWED: Record<string, string> = {
  // ── The mechanism itself ────────────────────────────────────────────
  'src/lib/db/rls-middleware.ts': 'defines runAsSuperuser',
  'src/app/api/v1/_lib/bind.ts': 'exposes it to routes as asSuperuser, and now asPlatformAdmin',
  'src/lib/db/platform-admin-context.ts': 'wraps it with the mandatory audit row',

  // ── Sign-in, which must read a User before any tenant exists ────────
  'src/auth.ts': 'the jwt/session callbacks: no tenant is bound during sign-in',
  'src/app-layer/usecases/club-tournaments.ts':
    'a club’s tournament (#579): the public list across clubs (decision 53), one tournament by id before its club is known, the names on the club’s own entries, and the person’s own entries at every club',
  'src/app-layer/usecases/tournament-draw.ts':
    'a club tournament’s draw (#580): the seeds read each player’s own rating and declared level; a booking’s result moves the draw on inside the counting transaction; the draw is read by id for a signed-in viewer, with the names on it; every tournament row by the club’s tenantId',
  'src/app-layer/usecases/tournament-payments.ts':
    'a tournament entry fee paid online (#581): the caller’s own entry with its club’s connected account, the webhook (which has no club), and the sweep and refunds across every club; every write states the entry’s tenantId',
  'src/app-layer/usecases/league-proposals.ts':
    'a league match placed by its players (#591): the match found by id for a player who is not a member of the club, its two entries and its booking; every write states the club’s tenantId',
  'src/app-layer/usecases/tournament-notifications.ts':
    'a tournament’s notices (#579): one entry by id with its tournament, club and the two names on it, and the club’s desk to tell',
  'src/app-layer/usecases/leaderboards.ts':
    'a club’s leaderboard (#578): one public club by slug, and the ratings of the players with results there, each player’s own rows; signed-in callers only',
  'src/app-layer/usecases/national-ranking.ts':
    'the national ranking per sport (#795): every public, settled rating in one sport, ranked; the list shows first name, picture and level of players whose rating is public, without anyone in a block with the viewer; the caller’s own place otherwise',
  'src/app-layer/usecases/my-stats.ts':
    'a player’s own statistics (#688): their own counted matches across clubs, the reports and bookings behind them, and the names of the people in them; the caller only',
  'src/app-layer/usecases/match-results.ts':
    'a result (#575): finds a result by id before matching the caller to its sides, sweeps every club for results past 48 h, reads the names on one booking, and rates every player (their own rows)',
  'src/app-layer/usecases/apple-sign-in.ts':
    'Sign in with Apple (#442): finds a User by its Apple subject and links it, before any tenant is known',
  'src/app-layer/usecases/provider-account.ts':
    'a provider sign-in (web or app, #444) finds or creates the User by email: no tenant is bound yet',
  'src/lib/auth/sessions.ts': 'session rows are keyed on the user, not a tenant',
  'src/lib/auth/verify-credentials.ts': 'reads a User by email before any tenant is known',
  'src/app/api/v1/auth/refresh/route.ts': 'rotates a refresh token with no tenant context',
  'src/lib/auth/platform-admin.ts': 'reads platform_admin_grant, which denies app_user outright',
  'src/lib/auth/mfa.ts':
    'the second factor (#262): the caller’s own app_user MFA columns, their own user_session ' +
    'step-up, and mfa_recovery_code / account_security_event — both of which deny app_user ' +
    'outright, like platform_admin_grant. Keyed on the userId and userSessionId of a session ' +
    '`checkSession` vouched for, never on the request, so it can only ever touch the caller. ' +
    'NOT asPlatformAdmin: enrolling a phone exercises no capability and reaches into no club.',
  'src/lib/auth/page-context.ts':
    'resolves which tenant a PAGE is about, so there is no app.tenant_id to bind yet — ' +
    'tenant_membership carries FORCE RLS and returns zero rows unbound, which every caller ' +
    'would read as "not a member". One row, by (userId, slug), both from the caller\'s own ' +
    'session; it cannot enumerate. Same shape as auth.ts and /t/[slug]/me.',

  // ── Accepting an invite, which is how a tenant is DISCOVERED ────────
  'src/app/(public)/invite/[token]/page.tsx':
    'resolves which club a token belongs to, so there is no app.tenant_id to bind yet — the ' +
    'same chicken-and-egg as page-context. The lookup is by hashForLookup(token), a keyed ' +
    'hash of a secret the visitor supplied; it cannot enumerate, and it is filtered to ' +
    'invites that are unaccepted, unrevoked and unexpired. Since #263 it also asks whether ' +
    "the signed-in account's KIND fits the invitation — what that account holds at every " +
    'club, by its own session userId — so a player is told to use a separate account before ' +
    'the button, not after it.',
  'src/app/(public)/invite/[token]/actions.ts':
    'consumes that token and creates the membership. Same reason: the membership being ' +
    'created is what would have supplied the binding, and the account-kind check (#263) ' +
    "needs the invitee's memberships at every club.",

  // ── Public discovery, which spans every club by design ──────────────
  'src/app/(public)/venues/page.tsx': 'the public venue index spans every club',
  'src/app/(public)/games/new/page.tsx':
    "«Създай игра»'s sports: the public venue facets, as /venues reads them (#697)",
  'src/app/sitemap.ts':
    "sitemap.xml lists every club's public venue pages; it selects only slug and date (#396)",
  'src/app/(public)/venues/[slug]/page.tsx':
    'the public venue page (#355): one venue by its public slug, from any club',
  'src/app/(public)/venues/[slug]/VenueSlots.tsx':
    "the public venue page's second stage (#403): the first day of slots, as the public " +
    'availability route reads them',
  'src/app/(public)/clubs/[slug]/page.tsx':
    'the public club page (#356): one ACTIVE club by its unique slug, its ACTIVE venues, ' +
    'and each venue’s free times today as the public availability route reads them',
  'src/app/api/v1/venues/route.ts': 'public venue list',
  'src/app/api/v1/venues/near/route.ts': 'public geo search',
  'src/app/api/v1/venues/map/route.ts': 'public clubs map: every bookable venue card (#697)',
  'src/app-layer/usecases/google-calendar.ts':
    'Google Calendar connect (owner 2026-11-14): the callback claims a consent state by the hash ' +
    'of its 32-byte secret, the only way it learns who started the consent (the phone’s sheet ' +
    'carries no session); and the person’s own language for the event titles. Every write to ' +
    'the connection runs as the person (runAsUserOnly).',
  'src/app-layer/usecases/google-calendar-sync.ts':
    'Google Calendar sync (owner 2026-11-14): the person’s own schedule spans every club and ' +
    '`booking` is tenant-scoped, so it is read as listMyBookings reads it, keyed on their id; ' +
    'the five-minute loop (a timer, behind CRON_SECRET) reads the connections due by state alone; ' +
    'and freeBusyFor reads the connections of the people it is handed, token and calendar id only.',
  'src/app-layer/usecases/assistant-find-places.ts':
    '«Асистент» find_free_places (#704): the public venue search and availability, read exactly as ' +
    'GET /venues/near and GET /venues/{id}/availability read them, through publicVenueFilter.',
  'src/app-layer/usecases/assistant-best-time.ts':
    '«Асистент» best_time_for_game (#704): the asker’s own booking by their session id (as getMyBooking), ' +
    'the names of its confirmed players, its public venue’s availability, and those players’ other bookings ' +
    'as start and end only — busy or free, never what or where.',
  'src/app-layer/usecases/assistant-memory-sweep.ts':
    '«Асистент» memory sweep (#704): a timer behind CRON_SECRET finds the conversations due by ids and ' +
    'times alone; everything after runs as each person (runAsUserOnly).',
  'src/app-layer/usecases/close-circle.ts':
    '«Близък кръг» (P96): whether the other person is a playing account and not in a block, and the ' +
    'name and picture of the people the caller is connected to; every circle row is read and written ' +
    'as the person (runAsUserOnly).',
  'src/app-layer/usecases/game-invitations.ts':
    'invitations to games (#742): who may be invited (account kind, blocks), the invitee’s own ' +
    'invitations across clubs by their id, one invitation’s club before binding it, and the lapse ' +
    'sweep over every club; every write runs in the booking’s club (runInTenantContext).',
  'src/app-layer/usecases/lineup.ts':
    'the football lineup (#750): which club a public game id is at and whether a block stands ' +
    'between viewer and booker, and the public names and pictures of the people on the booking ' +
    '(shown only to them); every lineup row is read and written in the booking’s club.',
  'src/app-layer/usecases/teams.ts':
    'saved teams (#751): the teams the caller made or plays in, by their id; one team shown only to ' +
    'its owner and its players; and the team chat\u2019s roster, kept equal to the team\u2019s by the ' +
    'server as the game chat\u2019s is. Every team write runs as its owner (runAsUserOnly, RLS).',
  'src/app-layer/usecases/favourites.ts':
    'favourite clubs (#672): public venue cards for the ids the person chose, through publicVenueFilter',
  'src/app/api/v1/venues/facets/route.ts':
    'public venue filters (#667): distinct cities and sports, through publicVenueFilter like /venues',
  'src/app/api/v1/venues/[id]/route.ts': 'public venue detail',
  'src/app/api/v1/venues/[id]/plan/route.ts':
    'public venue plan (#623): the courts’ outlines, through publicVenueFilter',
  'src/app/api/v1/venues/[id]/availability/route.ts': 'public availability for a venue',
  'src/app/api/v1/clubs/[slug]/route.ts':
    'public club page (#411): public fields of one ACTIVE club, by slug',
  'src/app/api/venues/route.ts': 'legacy public venue list',
  'src/app/api/venues/near/route.ts': 'legacy public geo search',
  'src/app-layer/usecases/pilot-clubs.ts':
    "the landing page's pilot clubs (#369): the clubs of the public venues, through " +
    'publicVenueFilter like /venues, and only their name, slug, cities, sports and cover. ' +
    'A visitor has no club to bind, and venue / venue_org are FORCE row security.',

  // ── Machine work with no human actor ────────────────────────────────
  'src/app/api/webhooks/stripe/route.ts': 'Stripe posts with no session and no tenant slug',
  'src/app-layer/usecases/release-expired-bookings.ts': 'the sweeper spans every club',
  'src/app/api/cron/complete-ended-bookings/route.ts':
    'the completion sweep marks every club’s ended CONFIRMED bookings COMPLETED. A timer, ' +
    'not a person, so there is no grant for asPlatformAdmin to audit against; every row it ' +
    'changes gets its own SYSTEM audit entry instead. Behind CRON_SECRET, like the expiry sweep.',
  'src/app/api/cron/warn-expiring-platform-grants/route.ts':
    'reads grant expiry dates; platform_admin_grant denies app_user, and a cron job is not a person',
  'src/app/api/cron/sweep-orphan-media/route.ts':
    'the media sweep (#366) deletes stored photo objects no venue_photo row names, across every ' +
    'club. It reads only venue_photo.objectKey and writes no row. A timer, not a person, behind ' +
    'CRON_SECRET like the other sweeps.',
  'src/lib/usage/record.ts':
    'the usage counters (#371): one INSERT … ON CONFLICT into usage_daily after a public page ' +
    'or route has answered. The table denies app_user outright (P49) and the events come from ' +
    'public pages with no tenant to bind. It writes a daily aggregate and reads only the ' +
    "venue's own club id and status, in the same statement. NOT asPlatformAdmin: no person " +
    'reaches into a club; it is machine work on behalf of an anonymous visit.',
  'src/app-layer/usecases/notifications.ts': 'writes a user-bound row after the tenant tx commits',
  'src/app/api/v1/realtime/subscribe/route.ts': 'resolves channel membership before binding',
  'src/app/api/v1/t/[slug]/me/route.ts': 'resolves the membership that the binding needs',
  'src/app-layer/usecases/club-membership.ts':
    "resolves — and on a booking, creates — the caller's PLAYER membership at a slug, which " +
    'is the value the binding would need, so there is no app.tenant_id yet. The same ' +
    'chicken-and-egg as page-context and /t/[slug]/me, and tenant_membership carries FORCE ' +
    'RLS, so an unbound read returns zero rows and every caller would read that as "not a ' +
    'member". NOT asPlatformAdmin: there is no human reaching into a club that is not ' +
    'theirs — the userId comes from a verified session and never from the request, so it can ' +
    "only ever resolve the caller's own standing, and it cannot enumerate. One club by slug, " +
    'one membership by (userId, tenantId).',
  'src/app-layer/usecases/landing.ts':
    "landing (#227, by account kind since #263) reads a person's OWN kind and club roles — " +
    'which club UI to land on, and which club the header links back to — and ' +
    '`tenant_membership` carries FORCE RLS keyed on app.tenant_id alone, so an unbound read ' +
    'returns ZERO ROWS and an owner would silently land on the home page as though they ' +
    'held no club. The same read auth.ts makes at sign-in. Scoped to userId from a verified ' +
    'session, never the request, and it writes nothing: the switcher and its lastContext ' +
    'column are gone. NOT asPlatformAdmin: nobody is reaching into a club that is not theirs.',
  'src/app-layer/usecases/me.ts':
    '`GET /api/v1/me` reports the account kind and the landing reason (#252, #263) from ' +
    'the same rows landing.ts reads — the account and its club-role memberships — in ONE ' +
    'transaction, so the kind and the reason cannot come from two snapshots. Superuser for ' +
    "landing.ts's reason: `tenant_membership` is FORCE RLS keyed on app.tenant_id alone, and " +
    'an unbound read returns ZERO ROWS, which would report an owner as having no club. ' +
    'Scoped to userId from a verified session, never the request; it writes nothing. NOT ' +
    'asPlatformAdmin: nobody is reaching into a club that is not theirs.',
  'src/app-layer/usecases/my-bookings.ts':
    "a person's own bookings span every club, and `booking` carries a tenant-scoped RLS " +
    'policy naming only app.tenant_id — so `asUser` returns ZERO ROWS, which reads as "you ' +
    'have no bookings" rather than as a wrong binding. Scoped to bookedByUserId, taken from ' +
    'a verified session and never from the request, on an indexed column. The alternative — ' +
    'one bound query per membership — is N transactions per page AND would be driven by the ' +
    "token's TRUNCATED membership list, so a player with many clubs would silently lose the " +
    'tail of their own bookings. In the same transaction, bounded by that page: the slugs of ' +
    'those bookings’ clubs, and the reviews the caller AUTHORED at those venues — again by ' +
    'the session-derived id, so it can only ever return their own. Reached from the page and, ' +
    'since T16, from `GET /api/v1/me/bookings`: the same read, the same session-derived id, ' +
    'with only a cursor and a clamped limit taken from the request.',
  'src/app-layer/usecases/open-play-chat.ts':
    "the game chat (#376): its members are the game's roster (the booker and every accepted " +
    'request), written by the server after the tenant-bound change committed, never named by ' +
    'a request. The chat belongs to no club (tenantId NULL, as a DM), P54 lets app_user make ' +
    'only DM and CLUB conversations and seed only their own kind of member, and P63 stops a ' +
    "member changing their own membership, so this is the one writer. Reads are by the game's " +
    'own ids.',
  'src/app-layer/usecases/open-play.ts':
    "open play (#376), on booking-players.ts's two phases. The cross-club READS: the public " +
    "Игри listing and one game by id (venue, court, time, spots, level wish, note, the booker's " +
    'first name; never a user id, booking id, email or phone), "which club is this game at?" ' +
    "before asking or moving a side (#796), the caller's own requests by their user id, the public cards (#375) of the " +
    "people who asked to join the caller's own game, and the lapse sweep, which runs for every " +
    'club at once as the reminder sweep does and touches PENDING requests only. Every other ' +
    "write runs in runInTenantContext under the booking's row lock.",
  'src/app-layer/usecases/booking-players.ts':
    'players on a booking (#358). Two questions start before any club is known: "which club ' +
    'is this booking at?" for a booking the caller booked OR was added to (any club; the token ' +
    'does not list them), and "which booking is this invite link for?" from a token. Each is ' +
    'ONE read scoped by the session user id, or by hashForLookup(token) — a secret the ' +
    'visitor holds, which cannot enumerate — and answers a tenant id; every write and every ' +
    're-check then runs in runInTenantContext under a row lock, so RLS holds the writes. The ' +
    'two reads that stay superuser are reads only: the invite preview (venue, time, booker ' +
    "first name; for a live token only) and the caller's recent co-players (their own bookings, " +
    'by session id, bounded to 50, names and avatars). NOT asPlatformAdmin: nobody reaches into ' +
    'a club that is not theirs.',
  'src/app-layer/usecases/booking-notifications.ts':
    'who hears about a booking (#367). Runs AFTER the booking, cancel or join committed, with ' +
    'no request to bind: reads the booking by the id the committed write produced (tenant-' +
    "filtered whenever the caller knows it) and its players' locale, address and email " +
    'settings on app_user. The reminder cron CLAIMS due bookings across every club in one ' +
    'UPDATE … FOR UPDATE SKIP LOCKED: machine work with no human actor, the shape of the ' +
    'completion sweep. Every write it makes goes through `deliver`, bound to the recipient ' +
    '(runAsUserOnly). NOT asPlatformAdmin: no person reaches into a club.',
  'src/app-layer/usecases/sport-facts.ts':
    '«Факт на деня» (owner 2026-11-13): the daily push picks, across every club, the players ' +
    'owed today’s fact, with their main sport from their own profile sports (owner-only) or ' +
    'the bookings they made (each club’s), and whether they have a device (owner-only). One ' +
    'read of ids, a locale and a sport per batch, cron work with no session, as the booking ' +
    'reminders are; every write goes through `deliver`, bound to the recipient (runAsUserOnly). ' +
    'NOT asPlatformAdmin: no person reaches into a club.',
  'src/app-layer/usecases/contact-requests.ts':
    "the landing page's club enquiry form (#369): an ANONYMOUS visitor's row, which belongs " +
    'to no user and no club; contact_request denies app_user outright (P50). It writes one new ' +
    "row and, in the same transaction, the operator's outbox email by the id just created " +
    '(email_outbox rows with no user are invisible to app_user too). It reads nothing back. ' +
    'Reading the enquiries is NOT here: that is asPlatformAdmin under CONTACT_READ, audited.',
  'src/app-layer/usecases/illegal-content-notices.ts':
    'notices of illegal content (#715, DSA Art. 16): ANYONE may send one, account or not, so the ' +
    'row belongs to no user and no club; illegal_content_notice denies app_user outright (P100). ' +
    'The form writes the notice, its moderation case and the receipt in the outbox, each by the ' +
    'id just created, and reads nothing back. Reading notices and deciding them is NOT here: ' +
    'the queue and the resolve route call these functions with the asPlatformAdmin handle ' +
    '(REVIEW_MODERATE, audited).',
  'src/app-layer/usecases/account-deletion.ts':
    'deleting an account (#370): the person’s rows sit at every club they played at under ' +
    'tenant-scoped RLS, and on owner-only tables keyed on app.user_id, so no binding means ' +
    '"this person, everywhere". One transaction, every statement keyed on the one user id ' +
    '(from a verified session, or the address an operator typed into scripts/delete-account.ts), ' +
    'and it starts by locking that row. Not asPlatformAdmin: the person deletes their own ' +
    'account, which exercises no platform capability.',
  'src/app-layer/usecases/data-export.ts':
    'the personal-data export (#370): the person’s own bookings, places, memberships and ' +
    'reviews at every club, by their session-derived id, as listMyBookings reads them. ' +
    'Read-only, named columns only.',
  'src/app-layer/usecases/no-show-carry.ts':
    'a deleted account’s no-show standing taken over at sign-in (#370 review, P53): the carried ' +
    'rows wait under no club binding, found by the keyed fingerprint of the address just ' +
    'signed in with, and they land at every club the deleted account missed bookings at.',
  'src/app-layer/usecases/dead-email-report.ts':
    'the daily dead-email count for the operator (#425): kinds and errors only, never a recipient',
  'src/app-layer/usecases/notification-outbox.ts':
    'the email outbox drain (#367): claims due rows across every user with FOR UPDATE SKIP ' +
    "LOCKED, re-reads each recipient's address and settings and the booking's status by the " +
    'ids on the claimed rows, and records the outcome per row by id. Cron work with no ' +
    'session, like the sweeps. The rows themselves are WRITTEN bound to the recipient ' +
    '(runAsUserOnly, owner-only RLS); only the drain bypasses, and `queueOperatorEmail` ' +
    '(#545): one insert of a row for the operator\u2019s inbox, which belongs to no user.',
  'src/app-layer/usecases/coach-certificate-retention.ts':
    'coaches (#557, owner decision 28): the daily sweep that deletes a certificate on a ' +
    'profile left DRAFT or DECLINED for 30 days. Certificates are a person and owner-only ' +
    'under RLS, and the sweep is the platform, bound to no person; it reads no content, ' +
    'deletes by the profile state alone, and counts what is left for the operator.',
  'src/app-layer/usecases/retention-sweep.ts':
    'the retention sweep (#717): the privacy policy’s periods, across every club and person. ' +
    'Anonymises bookings 5 years after they ended and deletes what section 13 says not to ' +
    'keep (the club history, moderation records, the second-factor log, accepted texts of ' +
    'deleted accounts, old enquiries, ended sessions). It reads ages and ids only, and the ' +
    'append-only triggers on audit_entry and account_security_event (P92) admit its deletes ' +
    'only as app_superuser and only past the period by the database clock. A timer, not a ' +
    'person, behind CRON_SECRET like the other sweeps; NOT asPlatformAdmin, no grant to audit.',
  'src/app-layer/usecases/coach-directory.ts':
    'coaches (#546): the public card of a coach (the name, and for a coach the platform ' +
    'approved, the text, qualifications and sports). A coach\u2019s profile belongs to a person ' +
    'and is owner-only under RLS, so a club or a player looking at a coach cannot read it ' +
    'bound as themselves. Never a draft, never the certificate or that one exists.',
  'src/app-layer/usecases/coach-reviews.ts':
    'coaches (#551): reviews of a coach. A coach teaches at several clubs and their page ' +
    'shows the published reviews from all of them, with the rating over all of them; the ' +
    'rule of one review per coach per player is about the person, at any club. So the ' +
    'public reads (published only, the author as first name and initial), the check that ' +
    'the caller has not reviewed this coach yet, finding the club of the caller OWN review ' +
    'to delete it, and filing a report about a published one, cross clubs. Writes of the ' +
    'review itself run bound to the lesson club.',
  'src/app-layer/usecases/coach-lessons.ts':
    'coaches (#548): whether a lesson can start at a time. That depends on the lessons a ' +
    'coach has at EVERY club (a coach is in one place at a time) and on their days off, ' +
    'which belong to the person and are owner-only under RLS; a handle bound to one club ' +
    'sees neither. Read through publicVenueFilter for a link the public can book, and ' +
    'answered as times only: never where the other lesson is, nor that a day is a day off. ' +
    'The booking itself is then written bound to that one club.',
  'src/app-layer/usecases/coach-links.ts':
    'coaches (#546): three reads keyed on the caller. Which club a venue belongs to, when ' +
    'a coach who is nothing at that club yet asks to teach there (through publicVenueFilter); ' +
    'which club one of the coach\u2019s OWN links belongs to (by the link\u2019s id and the ' +
    'coach\u2019s account); and the coach\u2019s own links across the clubs they teach at. ' +
    'Every write then runs bound to that one club, under its row security.',
  'src/app-layer/usecases/messaging-directory.ts':
    'messaging (#375): the reads that span people and clubs by their nature — whether two ' +
    'players shared a booking at ANY club, a player\u2019s public card (sports and levels are ' +
    'owner-only under RLS), the names of the clubs and people on a page the caller already ' +
    'saw under RLS, a club by its public slug, and who to notify after a message committed ' +
    '(the club\u2019s staff memberships). Keyed on ids the caller holds, or a name search that ' +
    'returns only the public card. Read-only. messaging.ts itself never bypasses RLS.',
};

describe('the BYPASSRLS surface is pinned', () => {
  const sources = globSync('src/**/*.{ts,tsx}').map((f) => f.toString());

  // `runAsPlatformAdmin` is in here beside the untraced pair, and the reason is
  // worth stating: it is the function that actually opens the BYPASSRLS
  // transaction, and it does NOT check the grant. `asPlatformAdmin` in bind.ts
  // is the only place a live grant and its capability are verified; the layer
  // underneath takes `actorUserId`, `grantId` and `capability` as arguments and
  // believes them. The attribution trigger cannot help — it compares the row's
  // actor to a GUC that the same call sets from the same argument — and
  // `platform_audit_entry` has no foreign key on `grantId`, so a caller with no
  // grant at all gets every club's rows and a well-formed audit row citing a
  // grant that does not exist.
  //
  // So reaching the inner function directly is a BYPASSRLS call site in exactly
  // the sense this file pins, and the three files below that legitimately name
  // it are already listed.
  const reaches = (src: string) =>
    /\b(?:runAsSuperuser|asSuperuser|runAsPlatformAdmin)\b/.test(
      // Comments mentioning the name are documentation, not privilege.
      src
        .split('\n')
        .filter((l) => {
          const t = l.trim();
          return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*');
        })
        .join('\n'),
    );

  it('the scan found the source tree', () => {
    // Without this, a broken glob makes every assertion below vacuous.
    expect(sources.length).toBeGreaterThan(100);
  });

  it('exactly the pinned files reach for it', () => {
    const actual = sources.filter((f) => reaches(readFileSync(f, 'utf8'))).sort();
    const expected = Object.keys(ALLOWED).sort();

    const added = actual.filter((f) => !expected.includes(f));
    const removed = expected.filter((f) => !actual.includes(f));

    if (added.length > 0) {
      throw new Error(
        `These files newly bypass tenant isolation:\n\n` +
          added.map((f) => `  ${f}`).join('\n') +
          `\n\nInside runAsSuperuser every RLS policy stops applying: the query sees every\n` +
          `club's rows and nothing raises.\n\n` +
          `Before adding it to ALLOWED in this file, check whether the answer is\n` +
          `asPlatformAdmin() — same reach, but it cannot run without writing an\n` +
          `append-only row naming who, which grant, which capability and why. If an\n` +
          `UNAUDITED cross-tenant read really is right here, add the file with a reason\n` +
          `and say so in the PR.`,
      );
    }

    // A file dropping off is good news, but the list must follow it or the pin
    // rots into a list of files that no longer exist.
    expect(removed).toEqual([]);
  });

  it('every pinned file still exists and still reaches for it', () => {
    // Otherwise a rename leaves an entry that permits nothing and hides the
    // fact that the privilege moved somewhere unpinned.
    const stale = Object.keys(ALLOWED).filter((f) => !sources.includes(f));
    expect(stale).toEqual([]);
  });

  it('every entry states a reason', () => {
    const unexplained = Object.entries(ALLOWED)
      .filter(([, why]) => why.trim().length < 10)
      .map(([f]) => f);
    expect(unexplained).toEqual([]);
  });

  // ── Negative control ───────────────────────────────────────────────
  it('the detector fires on real usage and not on prose', () => {
    // This whole suite passes by finding a SET, which is indistinguishable from
    // a detector that matches nothing — the state a ratchet reaches the day
    // after somebody simplifies it.
    expect(reaches('const x = await runAsSuperuser((db) => db.user.findMany());')).toBe(true);
    expect(reaches('return asSuperuser(ctx, (db) => db.venue.findMany());')).toBe(true);
    // The inner, grant-unchecked one. `asPlatformAdmin` does not match this —
    // different identifier — which is how a direct call slipped past every
    // guardrail until it was listed here.
    expect(reaches('return runAsPlatformAdmin(act, (db) => db.venueOrg.findMany());')).toBe(true);
    expect(reaches('return asPlatformAdmin(ctx, act, (db) => db.venueOrg.findMany());')).toBe(
      false,
    );

    // …and not on a comment that merely names it.
    expect(reaches(' * See runAsSuperuser for the cross-tenant case.')).toBe(false);
    expect(reaches('// runAsSuperuser would also work here, but does not audit.')).toBe(false);

    // …nor on an unrelated identifier that contains the word.
    expect(reaches('const notRunAsSuperuserish = 1;')).toBe(false);
  });
});
