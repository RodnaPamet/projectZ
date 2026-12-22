'use client';

import { useTranslations } from 'next-intl';

import type { MyMatchDto } from '@/app/api/v1/_lib/stats-dto';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Caption } from '@/components/ui/typography';
import { CardListSkeleton } from '@/components/loading/shapes';
import { cn } from '@/lib/cn';
import { KEYS, type V1Page } from '@/lib/data/keys';
import { needsSkeleton, useV1SWRInfinite } from '@/lib/data/use-v1-swr';

import { OUTCOME_TONE } from './StatsProgress';
import { levelChange } from './stats-facts';
import { useStatsFormat } from './use-stats-format';

/**
 * «Профил» → «Мачове» on the web (#690), as the phone's `StatsMatchesView`:
 * the player's counted matches in the sport on show, newest first, each with
 * its day, result, score from the player's side, who with and against, where,
 * and what it did to the level.
 *
 * `GET /me/matches?sport=`, 20 a page, «Още мачове» for the next. The page
 * seeds page one when it was opened on this tab, as /me/bookings seeds its
 * list; otherwise it is read on the first switch here, behind a skeleton, and
 * SWR holds it for the visit.
 */
export function StatsMatches({ sport, seed }: { sport: string | null; seed?: V1Page<MyMatchDto> }) {
  const t = useTranslations('stats.matches');
  const { data, error, size, setSize, mutate, isValidating, isLoading } =
    useV1SWRInfinite<MyMatchDto>(KEYS.myMatches(sport), seed ? { fallbackData: [seed] } : {});

  if (needsSkeleton({ isLoading, data }) && !seed) {
    return (
      <div data-testid="stats-matches-skeleton">
        <CardListSkeleton rows={3} lines={3} className="gap-compact" />
      </div>
    );
  }
  if (!data && !seed && error) {
    return <ErrorState title={t('failed')} onRetry={() => void mutate()} />;
  }

  const pages = data ?? [seed ?? { items: [], nextCursor: null }];
  const items = pages.flatMap((p) => p.items);
  const nextCursor = pages[pages.length - 1]?.nextCursor ?? null;
  const loadingMore = size > pages.length;
  const loadMoreFailed = loadingMore && !!error && !isValidating;

  if (items.length === 0) {
    return (
      <EmptyState
        title={t('empty')}
        description={t('emptyHint')}
        data-testid="stats-matches-empty"
      />
    );
  }

  return (
    <div className="gap-default flex flex-col">
      <ul className="gap-compact flex flex-col" data-testid="stats-matches">
        {items.map((m) => (
          <MatchCard key={m.matchId} match={m} />
        ))}
      </ul>
      {loadMoreFailed ? <InlineNotice variant="error">{t('loadMoreFailed')}</InlineNotice> : null}
      {nextCursor ? (
        <div>
          <Button
            type="button"
            variant="secondary"
            loading={loadingMore && !loadMoreFailed}
            onClick={() => void setSize(pages.length + 1)}
            data-testid="stats-matches-more"
          >
            {t('loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** One match: when and the result, the score, who with and against, where, the level's move. */
function MatchCard({ match: m }: { match: MyMatchDto }) {
  const t = useTranslations('stats');
  const f = useStatsFormat();
  const names = (people: MyMatchDto['partners']) =>
    people.map((p) => p.name ?? t('unnamed')).join(', ');
  const change = levelChange(m.levelBefore, m.levelAfter);
  const score = m.score?.map(([mine, theirs]) => `${mine}–${theirs}`).join(' ');

  return (
    <li data-testid="stats-match">
      <Card elevation="flat" className="gap-tight flex flex-col">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-content-brand text-sm font-semibold">{f.day(m.playedAt)}</span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs font-bold uppercase',
              OUTCOME_TONE[m.outcome],
            )}
          >
            {t(`outcome.${m.outcome}`)}
          </span>
        </div>
        <span className="font-display text-content-emphasis text-3xl font-black tabular-nums">
          {score ?? t('matches.noScore')}
        </span>
        {m.partners.length > 0 ? (
          <p className="text-content-default text-sm">
            {t('matches.with', { names: names(m.partners) })}
          </p>
        ) : null}
        {m.opponents.length > 0 ? (
          <p className="text-content-default text-sm">
            {t('matches.against', { names: names(m.opponents) })}
          </p>
        ) : null}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {m.venue ? <Caption>{m.venue.name}</Caption> : null}
          {m.tournament ? <Caption>{m.tournament.name}</Caption> : null}
          {change !== null ? (
            <span
              className={cn(
                'ml-auto text-xs font-bold tabular-nums',
                change > 0
                  ? 'text-content-success'
                  : change < 0
                    ? 'text-content-error'
                    : 'text-content-muted',
              )}
              data-testid="stats-match-change"
            >
              {t('matches.levelChange', { change: f.change(change) })}
            </span>
          ) : null}
        </div>
      </Card>
    </li>
  );
}
