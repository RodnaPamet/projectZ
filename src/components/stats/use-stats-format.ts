'use client';

import { useFormatter } from 'next-intl';
import { useMemo } from 'react';

/** Where a match's day is read, as `GET /me/stats` reads its months. */
const ZONE = 'Europe/Sofia';
/** A Monday, for naming the weekdays Monday first. */
const A_MONDAY = Date.UTC(2024, 0, 1, 12);
const DAY = 86_400_000;

/**
 * The numbers and dates of «Прогрес» and «Мачове» (#690) in the page's
 * language, as the phone's `StatsText` writes them: a level with one
 * decimal («4,2»), a change signed with two («+0,30», «−0,15»), a share as a
 * whole percent, and days on Sofia's clock.
 */
export function useStatsFormat() {
  const format = useFormatter();
  return useMemo(
    () => ({
      level: (level: number) =>
        format.number(level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      change: (change: number) => {
        const magnitude = format.number(Math.abs(change), {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        // A real minus sign, as the phone writes it, not a hyphen.
        return change > 0 ? `+${magnitude}` : change < 0 ? `−${magnitude}` : magnitude;
      },
      percent: (whole: number) => format.number(whole / 100, { style: 'percent' }),
      /** «съб, 14 ное»: the day a match was played. */
      day: (iso: string) =>
        format.dateTime(new Date(iso), {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          timeZone: ZONE,
        }),
      /** «12 окт 2026»: a milestone's date. */
      date: (iso: string) =>
        format.dateTime(new Date(iso), {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: ZONE,
        }),
      /** A `YYYY-MM` month's short name. */
      month: (yearMonth: string) => {
        const [y, m] = yearMonth.split('-').map(Number);
        return format.dateTime(new Date(Date.UTC(y!, m! - 1, 15)), {
          month: 'short',
          timeZone: ZONE,
        });
      },
      /** «декември 2026 г.»: a `YYYY-MM` month in full, for a screen reader. */
      monthLong: (yearMonth: string) => {
        const [y, m] = yearMonth.split('-').map(Number);
        return format.dateTime(new Date(Date.UTC(y!, m! - 1, 15)), {
          month: 'long',
          year: 'numeric',
          timeZone: ZONE,
        });
      },
      /** A weekday, Monday 0: its name, or its first letter for an axis. */
      weekday: (mondayFirst: number, width: 'long' | 'narrow' = 'long') =>
        format.dateTime(new Date(A_MONDAY + mondayFirst * DAY), {
          weekday: width,
          timeZone: 'UTC',
        }),
    }),
    [format],
  );
}

export type StatsFormat = ReturnType<typeof useStatsFormat>;
