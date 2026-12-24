'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { MyMatchDto, MyStatsDto, SkillSurveyDto } from '@/app/api/v1/_lib/stats-dto';
import { PROFILE_SETTINGS_HREF } from '@/components/layout/nav-items';
import { CardListSkeleton } from '@/components/loading/shapes';
import { SportBanner } from '@/components/sports/SportBanner';
import { NationalPlace } from '@/components/stats/NationalPlace';
import { SkillSurveySheet } from '@/components/stats/SkillSurveySheet';
import { StatsMatches } from '@/components/stats/StatsMatches';
import { StatsProgress } from '@/components/stats/StatsProgress';
import { useStatsFormat } from '@/components/stats/use-stats-format';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { ArrowRight } from '@/components/ui/icons/glyphs/arrow-right';
import { BadgeCheck } from '@/components/ui/icons/glyphs/badge-check';
import { Gear } from '@/components/ui/icons/glyphs/gear';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { Caption, Heading } from '@/components/ui/typography';
import { KEYS, type V1Page } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { STATS_TABS, statsTabFrom, type StatsTab } from './tabs';

/**
 * /me/profile for a player or a coach (#690; owner 2026-12-22: "same as the
 * phone"): the STATS HOME. The account's name and the gear to its settings
 * on top, then «Прогрес» | «Мачове», the sport, its banner with the level on
 * it, and the tab.
 *
 * ═══ ONE SPORT AT A TIME ═══
 *
 * As on the phone: the sports the player declared or played, then those with
 * a questionnaire, so a newcomer can take one. Picking one asks
 * `GET /me/stats?sport=` for it (the server answers the sport played most
 * when none is asked, and nothing for a sport never played), and «Мачове»
 * follows the same sport. The banner and the questionnaire follow the sport
 * PICKED, so a sport not played yet still shows its photo and its card.
 *
 * ═══ SEEDED, THEN THE PHONE'S ENDPOINTS ═══
 *
 * page.tsx reads the open tab on the server through the routes' own mappers
 * (`toMyStatsDto`, `toMyMatchDto`, `toSkillSurveyDto`), so the first paint is
 * the figures and not a skeleton; SWR then holds them under the endpoints'
 * keys. Tab and sport are client state, written to the address with
 * `history.replaceState` (as /me/bookings does its tabs), so a reload or a
 * shared link opens the same view without a server round trip per tap.
 *
 * ═══ THE NATIONAL RANKING (#795) ═══
 *
 * Under the banner, while the ranking module is on: the player's place in
 * the sport's national ranking («12-и в България · тенис»), or why they are
 * not in it, linking to /rankings/{sport}. From the same `GET /me/stats`
 * answer as the figures, so it follows the sport picked.
 *
 * ═══ OLD LINKS ═══
 *
 * The settings that were on this page live at /me/profile/settings. A link
 * to one of their anchors (`/me/profile#circle`, a notice's) reaches the
 * server without the anchor, so it is this page that forwards it, once, on
 * arrival. This page has no anchors of its own.
 */
export function StatsHome({
  name,
  avatarUrl,
  coachHref,
  ranking,
  initialTab,
  initialSport,
  seed,
  matchesSeed,
  surveySeed,
  surveySports,
}: {
  name: string;
  avatarUrl: string | null;
  /** A coach's own profile (#545), one tap away as on the settings; null for a player. */
  coachHref: string | null;
  /** The ranking module (#378) is on: the national place shows (#795). */
  ranking: boolean;
  initialTab: StatsTab;
  /** `?sport=` as the page was opened with; null for the server's choice. */
  initialSport: string | null;
  /** `GET /me/stats?sport=<initialSport>`. */
  seed: MyStatsDto;
  /** `GET /me/matches?sport=<the sport shown>`, when the page opened on «Мачове». */
  matchesSeed?: V1Page<MyMatchDto>;
  /** The questionnaire for the sport shown, when it has one. */
  surveySeed: SkillSurveyDto | null;
  /** The sports with a questionnaire. */
  surveySports: readonly string[];
}) {
  const t = useTranslations('stats');
  const tSports = useTranslations('sports');
  const tProfile = useTranslations('profile');
  const f = useStatsFormat();
  const router = useRouter();
  const [tab, setTab] = useState<StatsTab>(initialTab);
  const [sport, setSport] = useState<string | null>(initialSport);
  const [surveying, setSurveying] = useState(false);

  // An old link to a settings section: forward it, anchor and all.
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.length > 1) router.replace(`${PROFILE_SETTINGS_HREF}${hash}`);
  }, [router]);

  const statsKey = KEYS.myStats(sport);
  const statsRead = useV1SWR<MyStatsDto>(
    statsKey,
    sport === initialSport ? { fallbackData: seed } : {},
  );
  const stats = statsRead.data;
  const shown = sport ?? stats?.sport ?? null;
  // The figures that answer for the sport on show: its own, or, for a sport
  // the player has not played, the server's answer naming another. While a
  // switch is read, SWR keeps the sport before on screen (keepPreviousData);
  // those name a sport the player HAS played, so they are not this answer,
  // and the page shows a skeleton (or the error, if the read failed) rather
  // than «no matches» for a sport with plenty. A sport never played reads
  // the same either way: its answer is the empty state.
  const mine: readonly string[] = stats?.sports ?? [];
  const settled = stats && shown && (stats.sport === shown || !mine.includes(shown)) ? stats : null;

  const surveyKey = shown && surveySports.includes(shown) ? KEYS.skillSurvey(shown) : null;
  const seededSurvey = surveySeed && surveySeed.sport === shown ? surveySeed : undefined;
  const surveyRead = useV1SWR<SkillSurveyDto>(surveyKey, {
    fallbackData: seededSurvey,
    // The questions do not change while the page is open.
    revalidateOnMount: !seededSurvey,
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  const survey = surveyRead.data && surveyRead.data.sport === shown ? surveyRead.data : null;
  // The rating in the sport on show, when the figures are that sport's.
  const rating = settled && settled.sport === shown ? settled.rating : null;
  // As on the phone: until a counted match has moved the level. Not while
  // the sport's figures are still on their way: they may well have one.
  const offersSurvey = survey !== null && settled !== null && (rating?.matchesRated ?? 0) === 0;

  const offered = [...mine, ...surveySports.filter((s) => !mine.includes(s))];

  function write(next: { tab: StatsTab; sport: string | null }) {
    const url = new URL(window.location.href);
    if (next.tab === 'progress') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next.tab);
    if (next.sport) url.searchParams.set('sport', next.sport);
    else url.searchParams.delete('sport');
    url.hash = '';
    window.history.replaceState(window.history.state, '', url);
  }

  function pickTab(value: string) {
    const next = statsTabFrom(value);
    setTab(next);
    write({ tab: next, sport });
  }

  function pickSport(value: string) {
    setSport(value);
    write({ tab, sport: value });
  }

  return (
    // No <main>: the chrome owns the landmark; inside the shell the frame pads.
    <div className="gap-section in-shell:p-0 mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 md:px-6 md:py-10">
      <div className="flex items-center gap-4">
        <InitialsAvatar value={name} size="lg" imageUrl={avatarUrl} />
        <Heading level={1} className="min-w-0 flex-1 truncate">
          {name}
        </Heading>
        {/* A coach's own profile: its word hidden on a phone, where the row is
            narrow; a screen reader still says it. */}
        {coachHref ? (
          <Link
            href={coachHref}
            className={buttonVariants({ variant: 'secondary', className: 'shrink-0' })}
            data-testid="profile-coach"
          >
            <BadgeCheck className="size-4" aria-hidden="true" />
            <span className="max-sm:sr-only">{tProfile('coach.row')}</span>
          </Link>
        ) : null}
        {/* The account's settings, behind the gear as on the phone. */}
        <Link
          href={PROFILE_SETTINGS_HREF}
          className={buttonVariants({ variant: 'secondary', className: 'shrink-0' })}
          data-testid="profile-settings"
        >
          <Gear className="size-4" aria-hidden="true" />
          <span>{tProfile('settings')}</span>
        </Link>
      </div>

      <div className="gap-compact flex flex-col">
        <ToggleGroup
          ariaLabel={t('tabs.label')}
          options={STATS_TABS.map((value) => ({ value, label: t(`tabs.${value}`) }))}
          selected={tab}
          selectAction={pickTab}
          className="self-start"
          optionClassName="min-h-11 whitespace-nowrap"
        />
        {offered.length > 0 ? (
          // The sport pill: as many sports as the player has, so it may scroll.
          <div className="max-w-full self-start overflow-x-auto" data-testid="stats-sports">
            <ToggleGroup
              ariaLabel={t('sport.label')}
              options={offered.map((s) => ({ value: s, label: tSports(s as never) }))}
              selected={shown}
              selectAction={pickSport}
              size="sm"
              optionClassName="min-h-9 whitespace-nowrap"
            />
          </div>
        ) : null}
      </div>

      {shown ? (
        <SportBanner
          sport={shown}
          title={tSports(shown as never)}
          subtitle={t('sport.hint')}
          trailing={
            rating ? (
              <span className="flex flex-col items-end" data-testid="stats-banner-level">
                <span className="text-xs font-semibold text-[var(--photo-muted)]">
                  {t('level.title')}
                </span>
                <span className="font-display text-[2rem] leading-none font-black tabular-nums">
                  {f.level(rating.level)}
                </span>
              </span>
            ) : null
          }
        />
      ) : null}

      {tab === 'progress' && ranking && settled?.sport === shown && settled.national ? (
        <NationalPlace national={settled.national} settingsHref={PROFILE_SETTINGS_HREF} />
      ) : null}

      {tab === 'progress' && offersSurvey && survey ? (
        <Card
          elevation="flat"
          className="gap-compact bg-brand-subtle flex flex-col"
          data-testid="survey-card"
        >
          <Heading level={2} className="text-lg">
            {rating?.declaredLevel != null ? t('survey.again') : t('survey.title')}
          </Heading>
          <Caption>{t('survey.subtitle', { count: survey.questions.length })}</Caption>
          <Button
            type="button"
            className="self-start"
            icon={<ArrowRight aria-hidden="true" />}
            onClick={() => setSurveying(true)}
            data-testid="survey-start"
          >
            {t('survey.start')}
          </Button>
        </Card>
      ) : null}
      {survey ? (
        <SkillSurveySheet
          key={survey.sport}
          survey={survey}
          statsKey={statsKey}
          open={surveying}
          onOpenChange={setSurveying}
        />
      ) : null}

      {tab === 'progress' ? (
        !stats ? (
          <ErrorState title={t('failed')} onRetry={() => void statsRead.mutate()} />
        ) : !shown ? (
          // No sport declared, none played, and no questionnaire to offer.
          <EmptyState
            title={t('noSport.title')}
            description={t('noSport.hint')}
            data-testid="stats-no-sport"
          />
        ) : !settled ? (
          // The sport just picked, not read yet, or its read failed.
          statsRead.error && !statsRead.isLoading ? (
            <ErrorState title={t('failed')} onRetry={() => void statsRead.mutate()} />
          ) : (
            <div aria-busy="true" data-testid="stats-progress-skeleton">
              <CardListSkeleton rows={3} lines={3} className="gap-compact" />
            </div>
          )
        ) : (
          <StatsProgress stats={settled.sport === shown ? settled : emptyStats(settled)} />
        )
      ) : (
        <StatsMatches
          key={shown ?? ''}
          sport={shown}
          seed={
            initialTab === 'matches' && shown === (initialSport ?? seed.sport)
              ? matchesSeed
              : undefined
          }
        />
      )}
    </div>
  );
}

/**
 * A sport not played yet: nothing to show but the empty state. The server
 * answers such a sport with the player's sports and nothing else; this is
 * that, without trusting the figures of a sport read before it.
 */
function emptyStats(stats: MyStatsDto): MyStatsDto {
  return {
    ...stats,
    rating: null,
    performance: { ...stats.performance, games: 0 },
    form: [],
    sets: null,
    partners: [],
    rivals: [],
    standing: null,
    national: null,
    milestones: [],
  };
}
