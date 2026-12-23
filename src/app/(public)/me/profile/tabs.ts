/**
 * The «Прогрес» and «Мачове» tabs of /me/profile (#690), as the phone's
 * Профил names its first two chips.
 *
 * No directive: the page reads the tab on the server and the toggle on the
 * client, and a `'use client'` module's functions cannot be called from the
 * server (tests/guardrails/client-boundary.test.ts).
 */
export type StatsTab = 'progress' | 'matches';

export const STATS_TABS: readonly StatsTab[] = ['progress', 'matches'];

/** `?tab=matches` opens «Мачове»; anything else, or nothing, «Прогрес». */
export function statsTabFrom(raw: string | string[] | undefined): StatsTab {
  return raw === 'matches' ? 'matches' : 'progress';
}
