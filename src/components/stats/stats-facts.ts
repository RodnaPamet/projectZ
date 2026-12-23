/**
 * The arithmetic behind «Прогрес» and «Мачове» on the web (#690), out of the
 * components so it is tested: the same rules as the phone's `StatsFacts`
 * (playerz-ios), so both draw a player's figures alike.
 *
 * No directive: pure functions, for a client component and a test alike.
 */

/** A whole percent of `whole`; null with nothing to divide. */
export function percentOf(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part * 100) / whole);
}

/** The index of the largest count, the first on a tie; null when all are 0. */
export function busiest(counts: readonly number[]): number | null {
  const top = Math.max(0, ...counts);
  return top > 0 ? counts.indexOf(top) : null;
}

/**
 * The first hour of the two hours played most (23 runs into 0); null
 * without 24 counts or with nothing played.
 */
export function busiestTwoHours(hours: readonly number[]): number | null {
  if (hours.length !== 24) return null;
  return busiest(hours.map((h, i) => h + hours[(i + 1) % 24]!));
}

/** The change from `before` to `after`, to two decimals; null without both. */
export function levelChange(before: number | null, after: number | null): number | null {
  if (before === null || after === null) return null;
  return Math.round((after - before) * 100) / 100;
}

/**
 * The levels a chart's axis shows: theirs, half a level either side, on
 * whole levels inside 1–7, and at least one level wide, so a flat line is not
 * drawn as a cliff.
 */
export function levelDomain(levels: readonly number[]): [number, number] {
  if (levels.length === 0) return [1, 7];
  let from = Math.max(1, Math.floor(Math.min(...levels) - 0.5));
  let to = Math.min(7, Math.ceil(Math.max(...levels) + 0.5));
  if (to - from < 1) {
    if (to < 7) to += 1;
    else from -= 1;
  }
  return [from, to];
}

/**
 * The level line's points in a `width` × `height` box: time across (oldest
 * left), the level up. Points at one instant share the middle.
 */
export function linePoints(
  series: readonly { at: string; level: number }[],
  [from, to]: [number, number],
  width: number,
  height: number,
): { x: number; y: number }[] {
  const times = series.map((p) => Date.parse(p.at));
  const first = Math.min(...times);
  const span = Math.max(...times) - first;
  return series.map((p, i) => ({
    x: span === 0 ? width / 2 : ((times[i]! - first) / span) * width,
    y: height - ((p.level - from) / (to - from)) * height,
  }));
}
