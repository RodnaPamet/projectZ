/**
 * The player's cancellation cutoff (#354), as pure arithmetic.
 *
 * Kept free of Prisma and of the server so the DTO mapper and the admin form
 * can import it without dragging a database client into their bundles.
 */

/** The venue column's default, and the owner's. */
export const DEFAULT_CANCELLATION_CUTOFF_HOURS = 24;
/** The database CHECK's ceiling (`venue_cancellation_cutoff_range`): one week. */
export const MAX_CANCELLATION_CUTOFF_HOURS = 168;

const HOUR_MS = 3_600_000;

/**
 * The last instant a PLAYER may cancel in the app.
 *
 * ═══ ELAPSED HOURS, NOT WALL-CLOCK ═══
 *
 * "24 hours before" is measured on the absolute timeline: `startTs` is an
 * instant, and so is the result, so neither the server's zone nor UTC-vs-Sofia
 * enters into it. The one place a zone shows is the night a clock changes: a
 * 10:00 booking the morning after Sofia springs forward has a deadline of 09:00
 * the previous morning on the wall clock, not 10:00. Twice a year, for an hour;
 * the alternative ("same wall-clock time N days back") cannot express a cutoff
 * that is not a whole number of days. Clients show this instant in the venue's
 * timezone, so the player sees the real deadline either way.
 */
export function playerCancellableUntil(startTs: Date, cutoffHours: number): Date {
  return new Date(startTs.getTime() - cutoffHours * HOUR_MS);
}

/**
 * May a player cancel this booking themselves, now?
 *
 * Until the cutoff INCLUSIVE — someone who reads "until 24 h before" and taps at
 * exactly 24.0 h is inside it, as `computeRefundAmount` decided for its own
 * bands — and never at or after the start, which matters for a cutoff of 0.
 */
/**
 * The cutoff a booking is held to. A plain court booking: the club's. A
 * LESSON (#377, owner decision 7): the stricter of the club's and the coach's,
 * which is the one further from the start, because either of them may need
 * the notice. `lessonHours` is the coach's cutoff as it stood when the lesson
 * was booked (`coach_lesson.cancelCutoffHours`); null or absent for a booking
 * with no lesson on it.
 */
export function bookingCutoffHours(
  venueHours: number,
  lessonHours: number | null | undefined,
): number {
  return Math.max(venueHours, lessonHours ?? 0);
}

export function playerMayCancel(startTs: Date, cutoffHours: number, now: Date): boolean {
  return (
    now.getTime() <= playerCancellableUntil(startTs, cutoffHours).getTime() &&
    now.getTime() < startTs.getTime()
  );
}

/**
 * LOOKING FOR PLAYERS closes an hour before the start (owner 2026-12-09):
 * listing a game in Игри, asking to join, accepting, inviting by name and the
 * places invitations hold. Not the club's cancellation cutoff, which with its
 * default 24 hours shut most games for today or tomorrow before anybody could
 * join. Leaving keeps the club's cutoff (`playerMayCancel`): somebody who joins
 * after it is told they cannot cancel freely.
 */
export const PLAYERS_CLOSE_BEFORE_MINUTES = 60;

/** When looking for players closes for a booking starting at `startTs`. */
export function playersUntil(startTs: Date): Date {
  return new Date(startTs.getTime() - PLAYERS_CLOSE_BEFORE_MINUTES * 60_000);
}

/** Whether a booking may still look for players at `now`. */
export function playersOpen(startTs: Date, now: Date): boolean {
  return now.getTime() < playersUntil(startTs).getTime();
}
