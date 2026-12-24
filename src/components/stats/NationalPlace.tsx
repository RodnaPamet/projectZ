'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import type { MyStatsDto } from '@/app/api/v1/_lib/stats-dto';
import { Card } from '@/components/ui/card';
import { textLinkVariants } from '@/components/ui/typography';
import { bgOrdinalSuffix } from '@/lib/i18n/bg-ordinal';
import { NATIONAL_MIN_RESULTS } from '@/lib/ratings/thresholds';

/** Where the ranking page lives: one a sport (#795). */
export const rankingHref = (sport: string) => `/rankings/${encodeURIComponent(sport)}`;

/**
 * The player's place in the sport's national ranking (#795), under the
 * banner of «Прогрес»: «12-и в България · тенис» and of how many, or
 * «Не сте в класирането · тенис» and why: a hidden level, or N of 5 results.
 * The owner's words; the sport in lower case, as in them.
 *
 * The place is an ordinal in each language: English's `selectordinal`
 * (12th), and for Bulgarian, whose CLDR rules have one ordinal category, the
 * ending `bgOrdinalSuffix` picks (12-и). Both strings take `suffix`, so the
 * catalogues name the same variables; English's ignores it.
 *
 * `GET /me/stats`'s `national`, for the sport on show. The ranking itself is
 * one tap away, at /rankings/{sport}.
 */
export function NationalPlace({
  national,
  settingsHref,
}: {
  national: NonNullable<MyStatsDto['national']>;
  settingsHref: string;
}) {
  const t = useTranslations('stats.national');
  const tSports = useTranslations('sports');
  const locale = useLocale();
  const sport = tSports(national.sport as never).toLocaleLowerCase(locale);
  const ranked = national.position !== null;

  return (
    // A section, so `aria-label` names a region: on a plain div it is ignored.
    <Card
      as="section"
      elevation="flat"
      className="gap-tight flex flex-col"
      data-testid="stats-national"
      aria-label={t('label')}
    >
      {ranked ? (
        <>
          <p className="text-content-brand text-lg font-black" data-testid="stats-national-place">
            {t('place', {
              position: national.position!,
              suffix: bgOrdinalSuffix(national.position!),
              sport,
            })}
          </p>
          <p className="text-content-muted text-sm">{t('of', { total: national.total })}</p>
        </>
      ) : (
        <>
          <p className="text-content-emphasis font-semibold" data-testid="stats-national-out">
            {t('out', { sport })}
          </p>
          <p className="text-content-muted text-sm" data-testid="stats-national-reason">
            {national.absent === 'HIDDEN' ? (
              <Link href={settingsHref} className={textLinkVariants({ tone: 'link' })}>
                {t('hidden')}
              </Link>
            ) : national.absent === 'NOT_PLAYING' ? (
              t('notPlaying')
            ) : (
              t('few', { count: national.matchesPlayed, needed: NATIONAL_MIN_RESULTS })
            )}
          </p>
        </>
      )}
      {national.absent !== 'NOT_PLAYING' ? (
        <Link
          href={rankingHref(national.sport)}
          className={textLinkVariants({ tone: 'link', className: 'self-start text-sm' })}
          data-testid="stats-national-open"
        >
          {t('open')}
        </Link>
      ) : null}
    </Card>
  );
}
