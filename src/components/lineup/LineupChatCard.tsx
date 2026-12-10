'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import type { LineupView } from '@/app-layer/usecases/lineup';
import { Skeleton } from '@/components/ui/skeleton';
import { Caption } from '@/components/ui/typography';
import { KEYS } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { LineupPitch } from './LineupPitch';
import { markersOf } from './pitch-marker';

interface LineupState {
  football: boolean;
  formats: number[];
  lineup: LineupView | null;
}

/**
 * A lineup the host posted into the game chat (#750): the pitch as it is NOW,
 * read from the booking every member is on, so a place filled since the post
 * shows filled. It opens the booking.
 */
export function LineupChatCard({ bookingId }: { bookingId: string }) {
  const t = useTranslations('lineup');
  const { data, error } = useV1SWR<LineupState>(KEYS.meBookingLineup(bookingId));
  const lineup = data?.lineup ?? null;

  return (
    <Link
      href={`/me/bookings/${encodeURIComponent(bookingId)}`}
      className="border-border-subtle hover:bg-bg-muted flex w-64 max-w-full flex-col gap-2 rounded-lg border p-2"
      data-testid="lineup-chat-card"
    >
      {lineup ? (
        <>
          <span className="text-content-emphasis text-sm font-semibold">
            {lineup.open === 0
              ? t('card.full', { size: lineup.format })
              : t('card.open', { size: lineup.format, count: lineup.open })}
          </span>
          <LineupPitch markers={markersOf(lineup)} size={lineup.format} />
        </>
      ) : error || (data && !lineup) ? (
        <Caption>{t('card.unavailable')}</Caption>
      ) : (
        <Skeleton className="aspect-[68/100] w-full rounded-xl" />
      )}
    </Link>
  );
}
