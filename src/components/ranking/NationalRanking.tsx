'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';

import type { NationalRankingDto, NationalRankingRowDto } from '@/app/api/v1/_lib/ranking-dto';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Caption } from '@/components/ui/typography';
import { cn } from '@/lib/cn';
import { KEYS } from '@/lib/data/keys';
import { useV1SWRInfinite } from '@/lib/data/use-v1-swr';

/**
 * A sport's national ranking (#795), as /rankings/{sport} lists it: each
 * ranked player's place, first name, picture, level and matches, the viewer's
 * own row marked. `GET /rankings/{sport}`, 20 a page, «Още» for the next.
 *
 * The page seeds page one, so the first paint is the list; SWR then holds it
 * under the endpoint's key. A signed-out visitor, and a search engine, gets a
 * sign-in prompt instead (decision 49: the leaderboards' names are for
 * signed-in players).
 */
export function NationalRanking({
  sport,
  seed,
  loginHref,
}: {
  sport: string;
  /** Page one, for a signed-in viewer; null signed out. */
  seed: NationalRankingDto | null;
  loginHref: string;
}) {
  const t = useTranslations('rankings');
  if (!seed) {
    return (
      <Card elevation="flat" className="gap-default flex flex-col" data-testid="ranking-sign-in">
        <p className="text-content-default text-sm">{t('signIn')}</p>
        <Link
          href={loginHref}
          className={buttonVariants({ variant: 'secondary', className: 'self-start' })}
        >
          {t('signInButton')}
        </Link>
      </Card>
    );
  }
  return <Board sport={sport} seed={seed} />;
}

function Board({ sport, seed }: { sport: string; seed: NationalRankingDto }) {
  const t = useTranslations('rankings');
  const { data, error, size, setSize, mutate, isValidating } =
    useV1SWRInfinite<NationalRankingRowDto>(KEYS.nationalRanking(sport), {
      fallbackData: [seed],
    });

  // The pages carry the sport and the total beside `items` and `nextCursor`.
  const pages = (data as NationalRankingDto[] | undefined) ?? [seed];
  const items = pages.flatMap((p) => p.items);
  const total = pages[0]?.total ?? 0;
  const nextCursor = pages[pages.length - 1]?.nextCursor ?? null;
  const loadingMore = size > pages.length;
  const loadMoreFailed = loadingMore && !!error && !isValidating;

  if (!data && error) {
    return <ErrorState title={t('failed')} onRetry={() => void mutate()} />;
  }
  if (items.length === 0) {
    return <EmptyState title={t('empty')} data-testid="ranking-empty" />;
  }

  return (
    <div className="gap-default flex flex-col">
      <Caption data-testid="ranking-total">{t('total', { count: total })}</Caption>
      <Card elevation="flat" density="none">
        <ol className="divide-border-subtle divide-y" data-testid="ranking">
          {items.map((r) => (
            <Row key={r.userId} row={r} total={total} />
          ))}
        </ol>
      </Card>
      {loadMoreFailed ? <InlineNotice variant="error">{t('loadMoreFailed')}</InlineNotice> : null}
      {nextCursor ? (
        <div>
          <Button
            type="button"
            variant="secondary"
            loading={loadingMore && !loadMoreFailed}
            onClick={() => void setSize(pages.length + 1)}
            data-testid="ranking-more"
          >
            {t('loadMore')}
          </Button>
        </div>
      ) : null}
      <Caption>{t('hint')}</Caption>
    </div>
  );
}

/**
 * One place. The list's own numbering is the place, not the row's index: a
 * row left out for a block makes the places skip (1, 2, 4), and a screen
 * reader should read «4 of 120» where the screen shows 4. `value` numbers the
 * item; `aria-posinset`/`aria-setsize` give the position in the whole list,
 * which the browser would otherwise count from the rows on the page.
 */
function Row({ row: r, total }: { row: NationalRankingRowDto; total: number }) {
  const t = useTranslations('rankings');
  const tLevel = useTranslations('profile.sports');
  const format = useFormatter();
  const name = r.isYou ? t('you') : (r.firstName ?? t('unnamed'));
  return (
    <li
      value={r.position}
      aria-posinset={r.position}
      aria-setsize={total}
      className={cn('flex items-center gap-3 px-4 py-2', r.isYou && 'bg-brand-subtle font-bold')}
      aria-current={r.isYou ? 'true' : undefined}
      data-testid="ranking-row"
    >
      <span className="text-content-emphasis w-8 shrink-0 text-right text-sm font-semibold tabular-nums">
        {r.position}
      </span>
      <InitialsAvatar value={r.firstName ?? name} imageUrl={r.avatarUrl} size="sm" />
      <span className="text-content-default min-w-0 flex-1 truncate text-sm">{name}</span>
      <span className="shrink-0 text-right">
        <span className="text-content-emphasis block text-sm font-medium">
          {tLevel('rated', {
            level: format.number(r.level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          })}
        </span>
        <Caption className="block">{t('matches', { count: r.matchesPlayed })}</Caption>
      </span>
    </li>
  );
}
