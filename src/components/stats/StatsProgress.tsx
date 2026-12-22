'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import type { MyStatsDto } from '@/app/api/v1/_lib/stats-dto';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { StatusBadge } from '@/components/ui/status-badge';
import { Caption, Heading } from '@/components/ui/typography';
import { cn } from '@/lib/cn';
import { cityLabel } from '@/lib/geo/cities';
import { LEADERBOARD_MAX, PROVISIONAL_MATCHES } from '@/lib/ratings/thresholds';

import { LevelChart } from './LevelChart';
import { busiest, busiestTwoHours, percentOf } from './stats-facts';
import { useStatsFormat, type StatsFormat } from './use-stats-format';

type Stats = MyStatsDto;
type Outcome = Stats['form'][number]['outcome'];

/** The tint of a result: green a win, red a loss, grey a draw. */
export const OUTCOME_TONE: Record<Outcome, string> = {
  WIN: 'bg-bg-success text-content-success',
  LOSS: 'bg-bg-error text-content-error',
  DRAW: 'bg-bg-muted text-content-default',
};

/** A section of «Прогрес»: a title, a line under it, and a card. */
function StatsSection({
  title,
  hint,
  children,
  testId,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <section className="gap-tight flex flex-col" data-testid={testId}>
      <div>
        <Heading level={2} className="text-base">
          {title}
        </Heading>
        {hint ? <Caption>{hint}</Caption> : null}
      </div>
      <Card elevation="flat" className="gap-default flex flex-col">
        {children}
      </Card>
    </section>
  );
}

/**
 * «Профил» → «Прогрес» on the web (#690), as the phone's `StatsProgressView`
 * shows it: the level and its line, form, performance, the club standing,
 * sets and games, partners and rivals, activity, and personal bests. Before
 * a first match with a result, the level (when one was declared) and an
 * empty state that says what fills the page.
 *
 * Everything is `GET /me/stats` as the page seeded it or SWR re-read it; the
 * banner, the sport and the questionnaire's card are `StatsHome`'s.
 */
export function StatsProgress({ stats }: { stats: Stats }) {
  const t = useTranslations('stats');
  const f = useStatsFormat();
  const p = stats.performance;

  return (
    <div className="gap-section flex flex-col" data-testid="stats-progress">
      {stats.rating ? (
        <StatsSection title={t('level.title')} testId="stats-level">
          <LevelCard rating={stats.rating} f={f} />
        </StatsSection>
      ) : null}

      {p.games > 0 ? (
        <>
          <StatsSection title={t('form.title')} testId="stats-form">
            <FormRow form={stats.form} streak={p.currentStreak} />
          </StatsSection>
          <StatsSection title={t('performance.title')} testId="stats-performance">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Figure value={String(p.wins)} label={t('performance.wins')} />
              <Figure value={String(p.losses)} label={t('performance.losses')} />
              <Figure
                value={p.winRate === null ? '–' : f.percent(Math.round(p.winRate * 100))}
                label={t('performance.winRate')}
              />
              <Figure value={String(p.games)} label={t('performance.games')} />
              <Figure value={String(p.bestWinStreak)} label={t('performance.bestStreak')} />
              <Figure
                value={stats.rating?.change30d == null ? '–' : f.change(stats.rating.change30d)}
                label={t('performance.levelChange')}
                tone={changeTone(stats.rating?.change30d ?? 0)}
              />
            </dl>
          </StatsSection>
          {stats.standing ? (
            <StatsSection title={t('standing.title')} testId="stats-standing">
              <Standing
                standing={stats.standing}
                matchesRated={stats.rating?.matchesRated ?? 0}
                f={f}
              />
            </StatsSection>
          ) : null}
          {stats.sets ? (
            <StatsSection title={t('sets.title')} testId="stats-sets">
              <Ratio title={t('sets.sets')} won={stats.sets.setsWon} lost={stats.sets.setsLost} />
              <Ratio
                title={t('sets.games')}
                won={stats.sets.gamesWon}
                lost={stats.sets.gamesLost}
              />
              {stats.sets.closeSetsWon + stats.sets.closeSetsLost > 0 ? (
                <Ratio
                  title={t('sets.close')}
                  won={stats.sets.closeSetsWon}
                  lost={stats.sets.closeSetsLost}
                />
              ) : null}
            </StatsSection>
          ) : null}
          {stats.partners.length > 0 ? (
            <StatsSection
              title={t('partners.title')}
              hint={t('partners.hint')}
              testId="stats-partners"
            >
              <People rows={stats.partners} f={f} caption={t('partners.title')} />
            </StatsSection>
          ) : null}
          {stats.rivals.length > 0 ? (
            <StatsSection title={t('rivals.title')} hint={t('rivals.hint')} testId="stats-rivals">
              <People rows={stats.rivals} f={f} caption={t('rivals.title')} />
            </StatsSection>
          ) : null}
          <StatsSection title={t('activity.title')} testId="stats-activity">
            <Activity activity={stats.activity} f={f} />
          </StatsSection>
          {stats.milestones.some((m) => isKnownMilestone(m.kind)) ? (
            <StatsSection title={t('milestones.title')} testId="stats-milestones">
              <Milestones milestones={stats.milestones} f={f} />
            </StatsSection>
          ) : null}
        </>
      ) : (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.hint')}
          data-testid="stats-empty"
        />
      )}
    </div>
  );
}

const changeTone = (change: number) =>
  change > 0 ? 'text-content-success' : change < 0 ? 'text-content-error' : undefined;

/** The level now, its change over 30 days, the line it took, its peak and start. */
function LevelCard({ rating, f }: { rating: NonNullable<Stats['rating']>; f: StatsFormat }) {
  const t = useTranslations('stats.level');
  const change = rating.change30d;
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-3">
        <span
          className="font-display text-content-emphasis text-5xl leading-none font-black tabular-nums"
          data-testid="stats-level-value"
        >
          {f.level(rating.level)}
        </span>
        {rating.provisional ? <StatusBadge icon={null}>{t('provisional')}</StatusBadge> : null}
        {change !== null && rating.matchesRated > 0 ? (
          <span
            className={cn(
              'bg-bg-muted rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
              changeTone(change) ?? 'text-content-muted',
            )}
            data-testid="stats-level-change"
          >
            {t('change30', { change: f.change(change) })}
          </span>
        ) : null}
      </div>
      {rating.series.length >= 2 ? (
        <LevelChart rating={rating} />
      ) : (
        <p className="text-content-muted text-sm">
          {rating.matchesRated === 0 ? t('none') : t('oneMatch')}
        </p>
      )}
      {rating.peak || rating.declaredLevel !== null ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {rating.peak ? (
            <Caption>{t('peak', { level: f.level(rating.peak.level) })}</Caption>
          ) : null}
          {rating.declaredLevel !== null ? (
            <Caption>{t('start', { level: rating.declaredLevel })}</Caption>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** The last results as letters in circles, newest first, and the streak. */
function FormRow({
  form,
  streak,
}: {
  form: Stats['form'];
  streak: Stats['performance']['currentStreak'];
}) {
  const t = useTranslations('stats');
  return (
    <>
      <ol className="flex flex-wrap gap-1.5" aria-label={t('form.newestFirst')}>
        {form.map((item) => (
          <li
            key={item.matchId}
            className={cn(
              'flex size-7 items-center justify-center rounded-full text-xs font-bold',
              OUTCOME_TONE[item.outcome],
            )}
          >
            <span aria-hidden="true">{t(`outcomeShort.${item.outcome}`)}</span>
            <span className="sr-only">{t(`outcome.${item.outcome}`)}</span>
          </li>
        ))}
      </ol>
      {streak ? (
        <p className="text-content-default text-sm font-semibold">
          {t(`form.streak.${streak.outcome}`, { count: streak.length })}
        </p>
      ) : null}
    </>
  );
}

/** One figure of «Представяне»: a big number over its name. */
function Figure({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-content-muted text-xs font-semibold">{label}</dt>
      <dd
        className={cn('font-display text-content-emphasis text-3xl font-black tabular-nums', tone)}
      >
        {value}
      </dd>
    </div>
  );
}

/** Won against lost as one bar: green for the player's share. */
function Ratio({ title, won, lost }: { title: string; won: number; lost: number }) {
  const t = useTranslations('stats.sets');
  const share = percentOf(won, won + lost) ?? 0;
  return (
    <div className="gap-tight flex flex-col">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-content-default font-semibold">{title}</span>
        <span className="text-content-emphasis font-bold tabular-nums">
          <span aria-hidden="true">{t('ratio', { won, lost })}</span>
          <span className="sr-only">{t('ratioSpoken', { won, lost })}</span>
        </span>
      </div>
      <div className="bg-bg-error flex h-2.5 overflow-hidden rounded-full" aria-hidden="true">
        <div className="bg-content-success h-full rounded-full" style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** Partners or rivals: a name, matches, wins and the share won. */
function People({
  rows,
  f,
  caption,
}: {
  rows: Stats['partners'];
  f: StatsFormat;
  caption: string;
}) {
  const t = useTranslations('stats');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-content-muted text-xs">
            <th scope="col" className="pb-2 text-left font-semibold">
              {t('people.name')}
            </th>
            <th scope="col" className="w-14 pb-2 text-right font-semibold">
              {t('people.games')}
            </th>
            <th scope="col" className="w-14 pb-2 text-right font-semibold">
              {t('people.wins')}
            </th>
            <th scope="col" className="w-14 pb-2 text-right font-semibold">
              {t('people.rate')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const rate = percentOf(r.wins, r.games);
            return (
              <tr key={r.person.userId} className="border-border-subtle border-t">
                <th scope="row" className="text-content-default py-2 text-left font-semibold">
                  {r.person.name ?? t('unnamed')}
                </th>
                <td className="py-2 text-right tabular-nums">{r.games}</td>
                <td className="py-2 text-right tabular-nums">{r.wins}</td>
                <td className="py-2 text-right font-bold tabular-nums">
                  {rate === null ? '–' : f.percent(rate)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The club the player plays most at: their rank, and the rows around them.
 * Off the board, why: a hidden level, a provisional one, or below its last
 * row. A level is provisional for two reasons (`isProvisional`): too few
 * matches yet, or a settled player away too long, whom «after 5 matches»
 * would not describe.
 */
function Standing({
  standing,
  matchesRated,
  f,
}: {
  standing: NonNullable<Stats['standing']>;
  matchesRated: number;
  f: StatsFormat;
}) {
  const t = useTranslations('stats');
  const note =
    standing.rank !== null
      ? null
      : standing.absent === 'HIDDEN'
        ? t('standing.hidden')
        : standing.absent === 'PROVISIONAL'
          ? matchesRated >= PROVISIONAL_MATCHES
            ? t('standing.away')
            : t('standing.provisional', { count: PROVISIONAL_MATCHES })
          : t('standing.below', { max: LEADERBOARD_MAX });
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-content-emphasis font-semibold">{standing.club.name}</span>
        {standing.rank !== null ? (
          <span className="text-content-brand text-lg font-black" data-testid="stats-standing-rank">
            {t('standing.rank', { rank: standing.rank, total: standing.total })}
          </span>
        ) : null}
      </div>
      {note ? <p className="text-content-muted text-sm">{note}</p> : null}
      {standing.rows.length > 0 ? (
        <ol className="flex flex-col gap-1">
          {standing.rows.map((r) => {
            const name = r.isYou ? t('standing.you') : (r.name ?? t('unnamed'));
            return (
              <li
                key={r.userId}
                className={cn(
                  'flex items-center gap-3 rounded-lg py-1',
                  r.isYou && 'bg-brand-subtle px-2 font-bold',
                )}
                aria-current={r.isYou ? 'true' : undefined}
              >
                <span className="text-content-emphasis w-6 shrink-0 text-right text-sm font-semibold tabular-nums">
                  {r.rank}
                </span>
                <InitialsAvatar value={r.name ?? name} imageUrl={r.avatarUrl} size="md" />
                <span className="text-content-default min-w-0 flex-1 truncate text-sm">{name}</span>
                <span className="text-content-emphasis text-sm font-semibold tabular-nums">
                  {f.level(r.level)}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </>
  );
}

/** Matches by month, by weekday, the favourite time, and where they play. */
function Activity({ activity, f }: { activity: Stats['activity']; f: StatsFormat }) {
  const t = useTranslations('stats.activity');
  const tCities = useTranslations('cities');
  const total = activity.months.reduce((sum, m) => sum + m.games, 0);
  const monthTop = Math.max(1, ...activity.months.map((m) => m.games));
  const dayTop = Math.max(1, ...activity.weekdays);
  const day = busiest(activity.weekdays);
  const hour = busiestTwoHours(activity.hours);

  return (
    <>
      <div className="gap-tight flex flex-col">
        <Caption>{t('months')}</Caption>
        <div
          role="img"
          aria-label={t('monthsSummary', { count: total })}
          className="flex h-28 items-end gap-1"
          data-testid="stats-months"
        >
          {activity.months.map((m) => (
            <div key={m.month} className="flex h-full flex-1 flex-col justify-end">
              <div
                className="bg-brand-default min-h-1 rounded-t"
                style={{ height: `${(m.games / monthTop) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div className="text-content-muted flex gap-1 text-xs" aria-hidden="true">
          {activity.months.map((m, i) => (
            <span key={m.month} className="flex-1 text-center">
              {/* Every third month named, the last always. */}
              {(activity.months.length - 1 - i) % 3 === 0 ? f.month(m.month) : ''}
            </span>
          ))}
        </div>
        {/* The bars' words, for a screen reader: each month and its matches.
            The picture's label is the year's total. */}
        <ul className="sr-only" data-testid="stats-months-spoken">
          {activity.months.map((m) => (
            <li key={m.month}>
              {t('monthSpoken', { month: f.monthLong(m.month), count: m.games })}
            </li>
          ))}
        </ul>
      </div>

      <div className="gap-tight flex flex-col">
        <Caption>{t('weekdays')}</Caption>
        <div className="flex h-14 items-end gap-2" aria-hidden="true">
          {activity.weekdays.map((count, i) => (
            <div key={i} className="flex h-full flex-1 flex-col justify-end">
              <div
                className={cn(
                  'min-h-1 rounded',
                  count === dayTop && count > 0 ? 'bg-brand-default' : 'bg-bg-muted',
                )}
                style={{ height: `${(count / dayTop) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div className="text-content-muted flex gap-2 text-xs" aria-hidden="true">
          {activity.weekdays.map((_, i) => (
            <span key={i} className="flex-1 text-center font-semibold">
              {f.weekday(i, 'narrow')}
            </span>
          ))}
        </div>
        {/* The bars' words, for a screen reader: each day and its matches. */}
        <ul className="sr-only">
          {activity.weekdays.map((count, i) => (
            <li key={i}>{t('weekdaySpoken', { day: f.weekday(i), count })}</li>
          ))}
        </ul>
      </div>

      {day !== null && hour !== null ? (
        <p className="text-content-default text-sm font-semibold" data-testid="stats-favourite">
          {t('favourite', { day: f.weekday(day), from: hour, to: (hour + 2) % 24 })}
        </p>
      ) : null}

      {activity.venues.length > 0 ? (
        <div className="gap-tight flex flex-col">
          <Caption>{t('venues')}</Caption>
          <ul className="flex flex-col gap-2">
            {activity.venues.map((v) => (
              <li key={v.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="text-content-default block truncate text-sm font-semibold">
                    {v.name}
                  </span>
                  <Caption className="block">{cityLabel(tCities, v.city)}</Caption>
                </span>
                <span className="text-content-muted shrink-0 text-right text-xs font-semibold">
                  {t('venueRecord', { games: v.games, wins: v.wins })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

const MILESTONE_KINDS = [
  'PEAK_LEVEL',
  'BEST_WIN_STREAK',
  'MATCHES_PLAYED',
  'TOP_PARTNER',
  'CLUBS_WON_AT',
  'FIRST_WIN',
] as const;
type MilestoneKind = (typeof MILESTONE_KINDS)[number];

/** A kind this page knows; a newer one the server adds is not shown. */
const isKnownMilestone = (kind: string): kind is MilestoneKind =>
  (MILESTONE_KINDS as readonly string[]).includes(kind);

/** Personal bests: the figure, its name, and when (or with whom). */
function Milestones({ milestones, f }: { milestones: Stats['milestones']; f: StatsFormat }) {
  const t = useTranslations('stats');
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {milestones.map((m) => {
        if (!isKnownMilestone(m.kind)) return null;
        const value =
          m.kind === 'PEAK_LEVEL'
            ? f.level(m.value)
            : m.kind === 'TOP_PARTNER'
              ? (m.person?.name ?? t('unnamed'))
              : m.kind === 'FIRST_WIN'
                ? m.at
                  ? f.date(m.at)
                  : '–'
                : String(Math.round(m.value));
        const detail =
          m.kind === 'TOP_PARTNER'
            ? t('milestones.partnerGames', { count: Math.round(m.value) })
            : m.kind !== 'FIRST_WIN' && m.at
              ? f.date(m.at)
              : null;
        return (
          <li
            key={m.kind}
            className="bg-bg-muted flex flex-col gap-0.5 rounded-lg p-3"
            data-testid={`stats-milestone-${m.kind}`}
          >
            <span className="font-display text-content-emphasis truncate text-2xl font-black">
              {value}
            </span>
            <span className="text-content-default text-xs font-semibold">
              {t(`milestones.${m.kind}`)}
            </span>
            {detail ? <Caption>{detail}</Caption> : null}
          </li>
        );
      })}
    </ul>
  );
}
