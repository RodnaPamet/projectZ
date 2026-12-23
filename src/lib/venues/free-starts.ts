/**
 * The free-time chips on a venue card (#667), as the card shows them. Plain
 * functions, no directive: the list calls them, and the unit tests pin them.
 */

/** `YYYY-MM-DD` of an instant at the venue. Intl, not the device's own day. */
function dayAt(at: Date, timeZone: string): string {
  // en-CA writes a date as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export interface FreeStartChip {
  /** The start, RFC 3339, as the API sent it. */
  startTs: string;
  /** Not today at the venue: the chip says «утре». */
  tomorrow: boolean;
}

/**
 * Each start, and whether it is on a later day than `now` at the venue. The
 * server only ever sends today's and tomorrow's, so "later" is tomorrow; a
 * start that is no longer ahead (the page stayed open) is left out.
 */
export function freeStartChips(
  starts: readonly string[],
  timeZone: string,
  now: Date,
): FreeStartChip[] {
  const today = dayAt(now, timeZone);
  return starts
    .filter((s) => Date.parse(s) > now.getTime())
    .map((s) => ({ startTs: s, tomorrow: dayAt(new Date(s), timeZone) !== today }));
}
