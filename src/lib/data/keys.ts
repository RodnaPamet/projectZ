/**
 * Every `/api/v1/…` URL the browser uses, and the SWR keys built from them.
 *
 * ═══ THE ONLY PLACE A v1 URL IS SPELLED ═══
 *
 * `tests/guardrails/data-layer-discipline.test.ts` refuses a `/api/v1/` string
 * in client code anywhere else. Two reasons, both learned elsewhere:
 *
 *   - A key IS the cache identity. Two components that spell the same read
 *     differently (`?q=a&city=b` vs `?city=b&q=a`) hold two copies of one
 *     answer, and a mutation that refreshes one leaves the other stale. So
 *     params are SORTED and empty ones dropped, here, once.
 *   - Everything the server filters on is IN the key. A param that changes the
 *     answer but not the key serves one query's result for another.
 *
 * ═══ NO DIRECTIVE, ON PURPOSE ═══
 *
 * A server component may build a key (to pass a `fallback`, or a href), and a
 * `'use client'` module's plain functions cannot be called from the server —
 * see tests/guardrails/client-boundary.test.ts and the 500 it records.
 *
 * ═══ KEYS ARE URLS ═══
 *
 * A key is the exact URL `v1Fetch` requests, so the fetcher needs no lookup
 * table, a matcher can select by prefix, and the network panel shows the cache.
 * A cursor list is a `getKey(index, previousPage)` for `useSWRInfinite`; its
 * first page is the list's identity (`unstable_serialize(getKey)`).
 *
 * The user is NOT in the key, deliberately: `/t/{slug}/bookings` means "mine".
 * What stops one account's answer landing under another's page is the
 * `x-playerz-viewer` check (src/app/api/v1/_lib/request-guard.ts), and the
 * cache never outlives the tab — there is no persistent provider.
 */

const BASE = '/api/v1';

/** The `data` of a v1 cursor page. Mirrors `Page<T>` in src/app/api/v1/_lib/envelope.ts. */
export interface V1Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** A `useSWRInfinite` key function over a v1 cursor list. */
export type InfiniteKey<T = unknown> = (index: number, previous: V1Page<T> | null) => string | null;

type Param = string | number | boolean | null | undefined;
type Params = Readonly<Record<string, Param>>;

const seg = (s: string) => encodeURIComponent(s);

/** `?a=1&b=2`, sorted by name, with null, undefined and '' left out. */
function query(params: Params = {}): string {
  const entries = Object.entries(params)
    .filter((e): e is [string, string | number | boolean] => e[1] != null && e[1] !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => [k, String(v)]);
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries).toString()}`;
}

/**
 * A cursor list. Page 0 is the base query; page n follows page n-1's
 * `nextCursor`, and a null cursor ends the list.
 */
function paged<T>(path: string, params: Params = {}): InfiniteKey<T> {
  return (index, previous) => {
    if (index === 0) return `${path}${query(params)}`;
    if (!previous?.nextCursor) return null;
    return `${path}${query({ ...params, cursor: previous.nextCursor })}`;
  };
}

/** What `GET /venues` filters on — see src/app/api/v1/venues/route.ts. */
export interface VenueSearchParams {
  q?: string;
  city?: string;
  sport?: string;
  indoor?: boolean;
  maxPrice?: number;
  limit?: number;
}

/** Reads: SWR keys. */
export interface GameSearchParams {
  sport?: string;
  date?: string;
  city?: string;
  venue?: string;
  limit?: number;
}

export const KEYS = {
  /** The caller's standing at a club. */
  me: (slug: string) => `${BASE}/t/${seg(slug)}/me`,
  /**
   * The caller's account, at no club (T16): name, avatar, kind, and the sports
   * played with a level for each (#359). `PATCH` of the same URL writes it.
   */
  account: () => `${BASE}/me`,
  /**
   * The bell (#367): the caller's newest notifications and their unread
   * count, in one read. The header polls it.
   */
  notifications: () => `${BASE}/me/notifications${query({ limit: 20 })}`,
  /** Which emails the caller gets (#367). `PATCH` of the same URL writes it. */
  notificationSettings: () => `${BASE}/me/notification-settings`,
  /** The caller's favourite clubs (#672): ids for the hearts, cards for «Любими». */
  myFavouriteVenues: () => `${BASE}/me/favourites/venues`,
  /** The caller's Google Calendar sync (owner 2026-11-14): connected, as whom, last sync. */
  myCalendar: () => `${BASE}/me/calendar`,
  /** The caller's own bookings at a club, newest first, by cursor. */
  myBookings: (slug: string, params: { limit?: number } = {}) =>
    paged(`${BASE}/t/${seg(slug)}/bookings`, params),
  /**
   * The caller's own bookings at EVERY club, newest first, by cursor:
   * `GET /me/bookings` (T16), the list /me/bookings renders (T22). The
   * per-club `myBookings(slug)` above cannot be it — a person's list spans
   * clubs, and a native token does not carry the list of them.
   */
  meBookings: (params: { limit?: number; when?: 'upcoming' | 'past' | 'cancelled' } = {}) =>
    paged(`${BASE}/me/bookings`, params),
  /** One of the caller's own bookings in full (#359): the booking detail page. */
  meBooking: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}`,
  /** Who plays a booking the caller is on (#358): names, avatars, places left. */
  meBookingParticipants: (bookingId: string) =>
    `${BASE}/me/bookings/${seg(bookingId)}/participants`,
  /** People the booker has played with who are not on this booking yet (#358). */
  meBookingCoPlayers: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/co-players`,
  /** The public venue index, by cursor. */
  venues: (params: VenueSearchParams = {}) => paged(`${BASE}/venues`, { ...params }),
  /**
   * «Близо до мен» (#697): the venues within `radiusKm` (1–100) of a point,
   * nearest first, one capped page. The list's filters apply here too.
   */
  venuesNear: (params: {
    lat: number;
    lng: number;
    radiusKm: number;
    q?: string;
    city?: string;
    sport?: string;
  }) => `${BASE}/venues/near${query(params)}`,
  /** Every bookable venue under the list's filters, for the clubs map (#697). */
  venuesMap: (params: { q?: string; city?: string; sport?: string } = {}) =>
    `${BASE}/venues/map${query(params)}`,
  /** One venue in full (its zone, its cancellation cutoff): «Създай игра» (#697). */
  venue: (venueId: string) => `${BASE}/venues/${seg(venueId)}`,
  /**
   * One venue's slots for one calendar day AT THE CLUB (`date=YYYY-MM-DD`,
   * resolved in the venue's zone by the server, never the device's): the venue
   * page's day picker (#355), and what the native app reads.
   */
  venueAvailability: (venueId: string, params: { date: string }) =>
    `${BASE}/venues/${seg(venueId)}/availability${query(params)}`,
  /**
   * The review moderation queue. `reason` is part of the key because the server
   * records it with every page it serves (PLATFORM_MODERATION_QUEUE_READ): a
   * different reason is a different, separately audited read.
   */
  moderationCases: (params: { reason: string }) =>
    paged(`${BASE}/platform/moderation/cases`, params),
  /** The landing page's club enquiries (#369); audited per page, like the queue. */
  contactRequests: (params: { reason: string }) =>
    paged(`${BASE}/platform/contact-requests`, params),
  /**
   * The coaches' profiles sent for approval (#545); audited per page, like
   * the moderation queue, so the reason and the status are part of the key.
   */
  coachApplications: (params: { reason: string; status: string }) =>
    paged(`${BASE}/platform/coaches`, params),
  /** The caller's second factor, and THIS session's step-up (#262). */
  mfaStatus: () => `${BASE}/me/mfa`,
  /**
   * The pilot's numbers (#371): online share per club and the booking funnel.
   * `reason` is in the key for the moderation queue's reason: every read is
   * audited with it (PLATFORM_USAGE_READ).
   */
  platformUsage: (params: { reason: string; days: number }) =>
    `${BASE}/platform/usage${query(params)}`,
  /** The club's players matching a phone, name or email — the desk's "link to a player" (#364). */
  deskCustomers: (slug: string, q: string) =>
    `${BASE}/t/${seg(slug)}/admin/customers${query({ q })}`,
  /** A desk booking or series' quote and clashes (#364). */
  deskPreview: (
    slug: string,
    params: {
      resourceId: string;
      date: string;
      startTime: string;
      durationMinutes: number;
      weeks?: number;
      until?: string;
    },
  ) => `${BASE}/t/${seg(slug)}/admin/desk-bookings/preview${query({ ...params })}`,
  deskBooking: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/admin/desk-bookings/${seg(bookingId)}`,
  /**
   * Every club's fee for a month (#372), for the owner to invoice from. The
   * reason is in the key for the same reason as the moderation queue's: the
   * server audits each read with it.
   */
  /** A club's weekly series with a live week left (#415). */
  clubSeries: (slug: string) => `${BASE}/t/${seg(slug)}/admin/booking-series`,
  platformFees: (params: { month: string; reason: string }) =>
    `${BASE}/platform/fees${query(params)}`,
  /** Every club, with its status (#254): the first page, for /platform/clubs. */
  platformClubs: (params: { reason: string }) => `${BASE}/platform/tenants${query(params)}`,
  /** One club's statement, from the platform (#372). */
  platformClubStatement: (clubId: string, params: { month: string; reason: string }) =>
    `${BASE}/platform/fees/${seg(clubId)}/statement${query(params)}`,
  /**
   * An inbox, newest first, by cursor (#375): the player's own
   * (`tab=requests` is «Заявки»), or a club's shared one.
   */
  conversations: (side: InboxSide, params: { tab?: 'conversations' | 'requests' } = {}) =>
    paged(`${inboxBase(side)}/conversations`, params),
  /**
   * One conversation and its newest page of messages, which an open screen
   * re-reads every 5 seconds; `before` is a page of older ones.
   */
  conversation: (side: InboxSide, id: string, params: { before?: string } = {}) =>
    `${inboxBase(side)}/conversations/${seg(id)}${query(params)}`,
  /** How much is waiting: the header's messages icon. */
  conversationsUnread: (side: InboxSide) => `${inboxBase(side)}/conversations/unread`,
  /** Players by name, for a new conversation (#375): public cards. */
  players: (q: string) => `${BASE}/players${query({ q })}`,
  /** Игри (#376): open games, soonest first, by cursor. */
  games: (params: GameSearchParams = {}) => paged(`${BASE}/games`, { ...params }),
  /** One open game: its card and the ask dialog. */
  game: (id: string) => `${BASE}/games/${seg(id)}`,
  /** «Моите заявки»: the caller's requests to join games. */
  myGameRequests: () => `${BASE}/me/game-requests`,
  /** The lessons the caller teaches, at every club (#548): a coach's «Уроци». */
  myCoachLessons: (params: { when: 'upcoming' | 'past'; limit?: number }) =>
    paged(`${BASE}/me/coach-lessons`, params),
  /**
   * The times a lesson can start with a coach at one venue on one calendar
   * day there (#548): the time picker on the coach's page.
   */
  lessonTimes: (
    coachSlug: string,
    params: { linkId: string; date: string; minutes: number; sport?: string },
  ) => `${BASE}/coaches/${seg(coachSlug)}/lesson-times${query(params)}`,
  /** A coach's published reviews and rating (#551), newest first, by cursor. */
  coachReviews: (coachSlug: string) => paged(`${BASE}/coaches/${seg(coachSlug)}/reviews`),
  /** Open play on one of the caller's bookings: the booker's requests, or their own. */
  meBookingGame: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/game`,
  /** A football booking's lineup (#750): `football`, the sizes, the lineup or null. */
  meBookingLineup: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/lineup`,
  /** A game's lineup in Игри (#750): positions taken and free, names only to its players. */
  gameLineup: (gameId: string) => `${BASE}/games/${seg(gameId)}/lineup`,
  /** A club's leaderboard in one sport (#578); no sport, its first. Signed-in only. */
  clubLeaderboard: (slug: string, sport: string | null) =>
    `${BASE}/clubs/${seg(slug)}/leaderboard${query({ sport: sport ?? undefined })}`,
  /** A sport's national ranking (#795), from the top, by cursor. Signed-in only. */
  nationalRanking: (sport: string) => paged(`${BASE}/rankings/${seg(sport)}`),
  /** Tournaments open for sign-up at every club (#579, decision 53). */
  openTournaments: (filter: { sport?: string | null; city?: string | null }) =>
    `${BASE}/tournaments${query({ sport: filter.sport ?? undefined, city: filter.city ?? undefined })}`,
  /** One tournament, with the caller's own entry (#579). */
  tournament: (id: string) => `${BASE}/tournaments/${seg(id)}`,
  /** The tournaments the caller is entered in (#579). */
  myTournamentEntries: () => `${BASE}/me/tournament-entries`,
  /** The club's tournaments, for its admin (#579). */
  clubTournaments: (slug: string) => `${BASE}/t/${seg(slug)}/admin/tournaments`,
  /** One of the club's tournaments with every entry (#579). */
  clubTournament: (slug: string, id: string) =>
    `${BASE}/t/${seg(slug)}/admin/tournaments/${seg(id)}`,
  /** A tournament's draw (#580): signed-in, or the club's own. */
  tournamentDraw: (id: string) => `${BASE}/tournaments/${seg(id)}/draw`,
  clubTournamentDraw: (slug: string, id: string) =>
    `${BASE}/t/${seg(slug)}/admin/tournaments/${seg(id)}/draw`,
  /** The caller's own ratings, points and all (#576). */
  myRatings: () => `${BASE}/me/ratings`,
  /** «Прогрес» (#688, #690): the caller's statistics in one sport; no sport, the one played most. */
  myStats: (sport: string | null) => `${BASE}/me/stats${query({ sport: sport ?? undefined })}`,
  /** «Мачове» (#688, #690): the caller's counted matches in one sport, newest first. */
  myMatches: (sport: string | null) => paged(`${BASE}/me/matches`, { sport: sport ?? undefined }),
  /** «Вземи начално ниво» (#689): the questions for one sport; 404 where there are none. */
  skillSurvey: (sport: string) => `${BASE}/skill-survey${query({ sport })}`,
  /** «Близък кръг» (P96): members, requests to the caller, the caller's requests. */
  myCircle: () => `${BASE}/me/circle`,
  /** Saved teams (#751): the caller's, then the ones they play in. */
  myTeams: () => `${BASE}/me/teams`,
  /** One saved team, for its owner or a player in it. */
  team: (id: string) => `${BASE}/me/teams/${seg(id)}`,
  /** Invitations to games waiting for the caller's answer (#742). */
  myInvitations: () => `${BASE}/me/invitations`,
  /** A booking's result for the caller (#575): it, and whether they may report or answer it. */
  meBookingResult: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/result`,
  /** The club's results (#575); `REJECTED` is the ones that wait for it. */
  clubResults: (slug: string, status?: 'REJECTED') =>
    `${BASE}/t/${seg(slug)}/admin/results${query({ status })}`,
  /** One booking's result for the desk (#575), and whether the club may enter it. */
  clubBookingResult: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/admin/bookings/${seg(bookingId)}/result`,
  /** One player's public card. */
  player: (id: string) => `${BASE}/players/${seg(id)}`,
} as const;

/** Writes: the URLs `useV1Mutation` posts to. */
export const V1 = {
  createBooking: (slug: string) => `${BASE}/t/${seg(slug)}/bookings`,
  /** `POST { reason? }`: the coach cancels one of their own lessons (#549). */
  cancelMyLesson: (lessonId: string) => `${BASE}/me/coach-lessons/${seg(lessonId)}/cancel`,
  /** `POST`: the coach records that the player did not come (#549). */
  lessonNoShow: (lessonId: string) => `${BASE}/me/coach-lessons/${seg(lessonId)}/no-show`,
  /** `POST { linkId, startTs, minutes, sport?, expectedTotalCents }`: book a lesson (#548). */
  bookLesson: (coachSlug: string) => `${BASE}/coaches/${seg(coachSlug)}/lessons`,
  cancelBooking: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/bookings/${seg(bookingId)}/cancel`,
  review: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/bookings/${seg(bookingId)}/review`,
  /** `POST { rating, body? }`: review the coach of a lesson the caller was on (#551). */
  coachReview: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/coach-review`,
  /** `DELETE`: one's own review of a coach (#551). */
  myCoachReview: (reviewId: string) => `${BASE}/me/coach-reviews/${seg(reviewId)}`,
  /** `POST { reason, details? }`: report a review on a coach's page (#551). */
  reportCoachReview: (reviewId: string) => `${BASE}/coach-reviews/${seg(reviewId)}/report`,
  resolveCase: (caseId: string) => `${BASE}/platform/moderation/cases/${seg(caseId)}/resolve`,
  /** `POST { event }`: a funnel step only the browser sees (#371). See usage-beacon.ts. */
  usageEvents: (venueId: string) => `${BASE}/venues/${seg(venueId)}/usage-events`,
  /** `PATCH`: the display name and the sports with their levels (#359). */
  updateAccount: () => `${BASE}/me`,
  /** `POST { sport, answers }`: the questionnaire's answers, scored into a starting level (#689). */
  submitSkillSurvey: () => `${BASE}/me/skill-survey`,
  /** `DELETE`: delete the account, at once and for good (#370). */
  deleteAccount: () => `${BASE}/me`,
  /**
   * Everything playerz holds about the caller, as a JSON file (#370): an
   * `<a download>` href, not an SWR key, because the browser saves it.
   */
  exportMyData: () => `${BASE}/me/export`,
  /** `PUT` multipart `file`, or `DELETE`: the caller's own profile picture (#668). */
  myAvatar: () => `${BASE}/me/avatar`,
  /** `PUT { bio, qualifications, sports }`: a coach's own profile (#545). */
  coachProfile: () => `${BASE}/me/coach-profile`,
  /** `PUT` multipart `file`, or `DELETE`: the coach's uploaded certificate. */
  coachCertificate: () => `${BASE}/me/coach-profile/certificate`,
  /** `POST`: send the profile to the platform owner, or take it back. */
  submitCoachProfile: () => `${BASE}/me/coach-profile/submit`,
  withdrawCoachProfile: () => `${BASE}/me/coach-profile/withdraw`,
  /** `POST { venueId }`: ask to teach at a venue; the coach's links (#546). */
  coachLinks: () => `${BASE}/me/coach-links`,
  /** `PUT` the terms at one venue, or `DELETE` to end it or take a request back. */
  coachLink: (id: string) => `${BASE}/me/coach-links/${seg(id)}`,
  /** `PUT { hours }`: the weekly hours at one venue. */
  coachLinkHours: (id: string) => `${BASE}/me/coach-links/${seg(id)}/hours`,
  /** `POST { startDate, endDate?, note? }`: a coach's days off. */
  coachTimeOff: () => `${BASE}/me/coach-time-off`,
  removeCoachTimeOff: (id: string) => `${BASE}/me/coach-time-off/${seg(id)}`,
  /** `POST { decision, note }`: the owner's decision on a coach (#545). */
  decideCoach: (userId: string) => `${BASE}/platform/coaches/${seg(userId)}/decision`,
  /**
   * A coach's certificate, opened: an `<a download>` href, not an SWR key,
   * because the browser saves it. Every opening is audited under `reason`.
   */
  coachCertificateFile: (userId: string, reason: string) =>
    `${BASE}/platform/coaches/${seg(userId)}/certificate${query({ reason })}`,
  /** `POST { ids }`: the bell's rows the caller has now seen (#367). */
  markNotificationsRead: () => `${BASE}/me/notifications/read`,
  /** `PUT` / `DELETE`: the heart on a venue (#672). */
  favouriteVenue: (venueId: string) => `${BASE}/me/favourites/venues/${seg(venueId)}`,
  /** `POST { name, format, formation?, kit? }`: a new saved team (#751). */
  teams: () => `${BASE}/me/teams`,
  /** `PATCH { name?, format?, formation?, kit? }` / `DELETE`: the owner's team. */
  team: (id: string) => `${BASE}/me/teams/${seg(id)}`,
  /** `POST { userId? | name?, index? }`: add a player to a team. */
  teamPlayers: (id: string) => `${BASE}/me/teams/${seg(id)}/players`,
  /** `PATCH { index?, bench?, number?, captain? }` / `DELETE`: one player. */
  teamPlayer: (id: string, memberId: string) =>
    `${BASE}/me/teams/${seg(id)}/players/${seg(memberId)}`,
  /** `POST`: a player leaves a team, and its chat. */
  leaveTeam: (id: string) => `${BASE}/me/teams/${seg(id)}/leave`,
  /** `POST { userId }`: ask a player into the caller's close circle (P96). */
  circleRequests: () => `${BASE}/me/circle/requests`,
  /** `DELETE`: decline a request to the caller, or cancel theirs. */
  circleRequest: (id: string) => `${BASE}/me/circle/requests/${seg(id)}`,
  /** `POST`: accept a request to the caller. */
  circleAccept: (id: string) => `${BASE}/me/circle/requests/${seg(id)}/accept`,
  /** `DELETE`: take a player out of the circle, both ways. */
  circleMember: (userId: string) => `${BASE}/me/circle/members/${seg(userId)}`,
  /** `POST { client }` → `{ authorizeUrl }`: the Google Calendar switch on (owner 2026-11-14). */
  connectGoogleCalendar: () => `${BASE}/me/calendar/google/connect`,
  /** `POST`: «Синхронизирай сега». */
  syncGoogleCalendar: () => `${BASE}/me/calendar/google/sync`,
  /** `DELETE`: the switch off — revoke and forget the grant. */
  disconnectGoogleCalendar: () => `${BASE}/me/calendar/google`,
  /** `PATCH { email: { … } }`: switch an email category (#367). */
  updateNotificationSettings: () => `${BASE}/me/notification-settings`,
  /** `POST` a new invite link; `DELETE` stops every live one (#358). */
  bookingInviteLinks: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/invite-links`,
  /** `PUT { format, formationA?, formationB?, kitA?, kitB? }`: the booker's lineup (#750). */
  bookingLineup: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/lineup`,
  /** `POST`: the booker posts the lineup into the game chat (#750). */
  shareLineup: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/lineup/share`,
  /** `POST { teamId }`: side A from a saved team (#757). */
  lineupFromTeam: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/lineup/from-team`,
  /** `PATCH { userId?, free?, number?, captain? }`: one position (#750). */
  bookingLineupSlot: (bookingId: string, slotId: string) =>
    `${BASE}/me/bookings/${seg(bookingId)}/lineup/slots/${seg(slotId)}`,
  /** `POST { note? }`: ask to join an open game (#376). */
  askToJoinGame: (gameId: string) => `${BASE}/games/${seg(gameId)}/requests`,
  /** `PUT { side, participantId? }`: switch one's half, or the booker moves a player (#796). */
  gameSide: (gameId: string) => `${BASE}/games/${seg(gameId)}/side`,
  /** `DELETE`: withdraw one's request, or leave the game it put one in (#376). */
  withdrawGameRequest: (requestId: string) => `${BASE}/me/game-requests/${seg(requestId)}`,
  /** Report the public note on a game to the moderators (#526). */
  reportGameNote: (id: string) => `${BASE}/games/${seg(id)}/report`,
  /**
   * `GET` the booking's game (`canOpen`, `maxSpots`); `PUT { spots, levelMin?,
   * levelMax?, note? }` opens it; `DELETE` closes (#376).
   */
  bookingGame: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/game`,
  /** `POST`: the booker accepts or declines one request (#376). */
  answerGameRequest: (bookingId: string, requestId: string, verb: 'accept' | 'decline') =>
    `${BASE}/me/bookings/${seg(bookingId)}/game/requests/${seg(requestId)}/${verb}`,
  /** `POST { partnerUserId? }`: enter a tournament (#579). */
  enterTournament: (id: string) => `${BASE}/tournaments/${seg(id)}/entries`,
  /** `DELETE`: the entrant or the partner withdraws (#579). */
  withdrawTournamentEntry: (entryId: string) => `${BASE}/me/tournament-entries/${seg(entryId)}`,
  /** `POST` a new tournament, `PUT` one (#579). */
  createTournament: (slug: string) => `${BASE}/t/${seg(slug)}/admin/tournaments`,
  updateTournament: (slug: string, id: string) =>
    `${BASE}/t/${seg(slug)}/admin/tournaments/${seg(id)}`,
  /** `POST`: open sign-up, or cancel (#579). */
  tournamentAction: (slug: string, id: string, action: 'open' | 'cancel') =>
    `${BASE}/t/${seg(slug)}/admin/tournaments/${seg(id)}/${action}`,
  /** `POST { groupCount?, qualifiersPerGroup?, thirdPlace? }`: make the draw (#580). */
  drawTournament: (slug: string, id: string) =>
    `${BASE}/t/${seg(slug)}/admin/tournaments/${seg(id)}/draw`,
  /** `POST`: put a match on a court, or give it as a walkover (#580). */
  tournamentMatchAction: (slug: string, matchId: string, action: 'schedule' | 'walkover') =>
    `${BASE}/t/${seg(slug)}/admin/tournament-matches/${seg(matchId)}/${action}`,
  /**
   * A league match's time (#591, 63): `POST { resourceId, startTs,
   * durationMinutes }` proposes one, `DELETE` declines or takes it back.
   */
  matchProposal: (matchId: string) => `${BASE}/me/tournament-matches/${seg(matchId)}/proposal`,
  /** `POST`: the other side accepts the proposed time (#591, 63). */
  acceptMatchProposal: (matchId: string) =>
    `${BASE}/me/tournament-matches/${seg(matchId)}/proposal/accept`,
  /** `POST`: start or resume the club's Stripe onboarding (#581): `{ onboardingUrl, … }`. */
  connectOnboarding: (slug: string) => `${BASE}/t/${seg(slug)}/connect/onboarding`,
  /** `POST`: a hosted checkout page for an entry's online fee (#581): `{ checkoutUrl, dueBy }`. */
  tournamentEntryCheckout: (entryId: string) =>
    `${BASE}/me/tournament-entries/${seg(entryId)}/checkout`,
  /** `POST`: the club withdraws an entry from a tournament under way (#580). */
  withdrawTournamentEntryAsClub: (slug: string, entryId: string) =>
    `${BASE}/t/${seg(slug)}/admin/tournament-entries/${seg(entryId)}/withdraw`,
  /** `POST`: the club confirms or declines an entry (#579). */
  decideTournamentEntry: (slug: string, entryId: string, verb: 'confirm' | 'decline') =>
    `${BASE}/t/${seg(slug)}/admin/tournament-entries/${seg(entryId)}/${verb}`,
  /** `POST { sides, score }`: a player reports their booking's result (#575). */
  reportBookingResult: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/result`,
  /** `POST`: the other side confirms, or rejects with `{ note? }` (#575). */
  answerResult: (reportId: string, verb: 'confirm' | 'reject') =>
    `${BASE}/me/results/${seg(reportId)}/${verb}`,
  /** `POST { action, sides?, score? }`: the club decides a result (#575). */
  decideResult: (slug: string, reportId: string) =>
    `${BASE}/t/${seg(slug)}/admin/results/${seg(reportId)}/decide`,
  /** `POST { sides, score }`: the club enters a booking's result itself (#575). */
  enterClubResult: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/admin/bookings/${seg(bookingId)}/result`,
  /** `POST { userId }`: the booker adds a co-player (#358). */
  addBookingPlayer: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/participants`,
  /** `POST { userId }`: the booker invites a player found by name; the place is held (#742). */
  bookingInvitations: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/invitations`,
  /** `DELETE`: the booker takes an invitation back. */
  bookingInvitation: (bookingId: string, invitationId: string) =>
    `${BASE}/me/bookings/${seg(bookingId)}/invitations/${seg(invitationId)}`,
  /** `POST`: the invited player says yes. */
  invitationAccept: (id: string) => `${BASE}/me/invitations/${seg(id)}/accept`,
  /** `POST`: the invited player says no. */
  invitationDecline: (id: string) => `${BASE}/me/invitations/${seg(id)}/decline`,
  /** `DELETE`: the booker removes a player (#358). */
  removeBookingPlayer: (bookingId: string, participantId: string) =>
    `${BASE}/me/bookings/${seg(bookingId)}/participants/${seg(participantId)}`,
  /** `DELETE`: an added player leaves (#358). */
  leaveBooking: (bookingId: string) => `${BASE}/me/bookings/${seg(bookingId)}/participation`,
  /** `POST { token }`: join the booking behind an invite link (#358). */
  acceptBookingInvite: () => `${BASE}/booking-invites/accept`,
  /** `POST { kind }`: "Играч или треньор?", once (#360). */
  chooseAccountKind: () => `${BASE}/me/account-kind`,
  /** The phone step (#500): send a code, then confirm it. */
  startPhone: () => `${BASE}/me/phone/start`,
  confirmPhone: () => `${BASE}/me/phone/confirm`,
  /** The terms and privacy versions the account has accepted; POST accepts those in force (#462). */
  legalAcceptance: () => `${BASE}/me/legal-acceptance`,
  mfaEnrol: () => `${BASE}/me/mfa/enrolment`,
  mfaConfirm: () => `${BASE}/me/mfa/enrolment/confirm`,
  mfaStepUp: () => `${BASE}/me/mfa/step-up`,
  mfaRecoveryCodes: () => `${BASE}/me/mfa/recovery-codes`,
  createDeskBooking: (slug: string) => `${BASE}/t/${seg(slug)}/admin/desk-bookings`,
  updateDeskBooking: (slug: string, bookingId: string) =>
    `${BASE}/t/${seg(slug)}/admin/desk-bookings/${seg(bookingId)}`,
  createSeries: (slug: string) => `${BASE}/t/${seg(slug)}/admin/booking-series`,
  /** Move a series from a date on (#415). */
  moveSeries: (slug: string, seriesId: string) =>
    `${BASE}/t/${seg(slug)}/admin/booking-series/${seg(seriesId)}`,
  cancelSeries: (slug: string, seriesId: string) =>
    `${BASE}/t/${seg(slug)}/admin/booking-series/${seg(seriesId)}/cancel`,
  /**
   * A club's statement as a CSV file (#372): an `<a download>` href, not an
   * SWR key, because the browser saves it rather than this app reading it.
   */
  clubStatementCsv: (slug: string, month: string) =>
    `${BASE}/t/${seg(slug)}/admin/statements/csv${query({ month })}`,
  /** The same file from the platform, which audits the download with `reason` (#372). */
  platformClubStatementCsv: (clubId: string, params: { month: string; reason: string }) =>
    `${BASE}/platform/fees/${seg(clubId)}/statement/csv${query(params)}`,
  /** `PUT { feePercent, feeStartsOn, reason }`: a club's fee terms (#372). */
  clubFeeTerms: (clubId: string) => `${BASE}/platform/fees/${seg(clubId)}/terms`,
  /** Suspend, close or reopen a club (#254). */
  clubStatus: (clubId: string) => `${BASE}/platform/clubs/${seg(clubId)}/status`,
  /** Open a conversation (#375): `{ playerId }` or `{ club }` for a player; `{ playerId }` for a club. */
  openConversation: (side: InboxSide) => `${inboxBase(side)}/conversations`,
  sendMessage: (side: InboxSide, id: string) =>
    `${inboxBase(side)}/conversations/${seg(id)}/messages`,
  markConversationRead: (side: InboxSide, id: string) =>
    `${inboxBase(side)}/conversations/${seg(id)}/read`,
  /** Block (POST) or lift the caller's side's block (DELETE). */
  blockConversation: (side: InboxSide, id: string) =>
    `${inboxBase(side)}/conversations/${seg(id)}/block`,
  retractMessage: (side: InboxSide, messageId: string) =>
    `${inboxBase(side)}/messages/${seg(messageId)}`,
  /** Report to the platform's moderators (#375): `{ reason, details? }`. */
  reportMessage: (side: InboxSide, messageId: string) =>
    `${inboxBase(side)}/messages/${seg(messageId)}/report`,
  reportConversation: (side: InboxSide, id: string) =>
    `${inboxBase(side)}/conversations/${seg(id)}/report`,
  /** Report a player's profile picture (#668): `{ reason, details? }`. */
  reportPlayerAvatar: (playerId: string) => `${BASE}/players/${seg(playerId)}/avatar/report`,
  /** A moderator decides a reported message or conversation. */
  resolveMessageCase: (caseId: string) =>
    `${BASE}/platform/moderation/message-cases/${seg(caseId)}/resolve`,
  /** A moderator decides a notice of illegal content (#715). */
  resolveNoticeCase: (caseId: string) =>
    `${BASE}/platform/moderation/notice-cases/${seg(caseId)}/resolve`,
  /** A request in «Заявки» (a player's only). */
  acceptRequest: (id: string) => `${BASE}/me/conversations/${seg(id)}/accept`,
  declineRequest: (id: string) => `${BASE}/me/conversations/${seg(id)}/decline`,
} as const;

/**
 * Whose inbox a messaging screen is (#375): the signed-in player's own, under
 * `/me`, or a club's shared one, under the club's admin.
 */
export type InboxSide = { kind: 'me' } | { kind: 'club'; slug: string };

function inboxBase(side: InboxSide): string {
  return side.kind === 'me' ? `${BASE}/me` : `${BASE}/t/${seg(side.slug)}/admin`;
}

/**
 * A matcher for `mutate(matcher)`: every PLAIN key under a prefix.
 *
 * SWR 2.4.2's matcher skips `$inf$` keys (config-context: `/^\$(inf|sub)\$/`),
 * so it never reaches a cursor list; those are refreshed through
 * `unstable_serialize(getKey)` — see use-v1-mutation.ts.
 */
export function keysUnder(prefix: string): (key: unknown) => boolean {
  return (key) => typeof key === 'string' && key.startsWith(prefix);
}

/**
 * Every read of one game (its card, its lineup, `KEYS.game`,
 * `KEYS.gameLineup`), not the listing: what a change of who plays, or of the
 * game, refreshes on a booking's page (#796: the game's halves).
 */
export const isGameRead = keysUnder(`${BASE}/games/`);

/** Every plain key that reads one club's data. */
export const clubKeys = (slug: string) => keysUnder(`${BASE}/t/${seg(slug)}/`);
