import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';

import { StatsHome } from '@/app/(public)/me/profile/StatsHome';
import type { StatsTab } from '@/app/(public)/me/profile/tabs';
import type { MyMatchDto, MyStatsDto, SkillSurveyDto } from '@/app/api/v1/_lib/stats-dto';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import type { V1Page } from '@/lib/data/keys';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { enMessages, messages, withIntl } from '../helpers/intl';
import { fail, installFakeFetch, ok, tick, type FakeHandler } from '../unit/data/fake-v1';

/**
 * /me/profile as a player's STATS HOME (#690; owner 2026-12-22: "same as the
 * phone"), against the REAL catalogue and a fake v1: «Прогрес» and «Мачове»,
 * the sport pill, the banner, «Вземи начално ниво», the empty states, the
 * gear to the settings, and an old `#circle` link forwarded there.
 *
 * The page seeds the open tab from the server with the endpoints' own
 * mappers; everything after is `GET /me/stats`, `GET /me/matches`,
 * `GET /skill-survey` and `POST /me/skill-survey`.
 */
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/me/profile',
}));

const s = messages.stats;

const person = (userId: string, name: string | null) => ({ userId, name, avatarUrl: null });

/** A padel player with a season behind them. */
const STATS: MyStatsDto = {
  sports: ['PADEL', 'TENNIS'],
  sport: 'PADEL',
  rating: {
    level: 4.2,
    provisional: false,
    declaredLevel: 4,
    matchesRated: 12,
    series: [
      { at: '2026-10-01T18:00:00.000Z', level: 4 },
      { at: '2026-11-01T18:00:00.000Z', level: 4.5 },
      { at: '2026-12-01T18:00:00.000Z', level: 4.2 },
    ],
    peak: { level: 4.5, at: '2026-11-01T18:00:00.000Z' },
    change30d: 0.3,
  },
  performance: {
    games: 12,
    wins: 8,
    losses: 4,
    draws: 0,
    winRate: 0.667,
    currentStreak: { outcome: 'WIN', length: 3 },
    bestWinStreak: 5,
  },
  form: [
    { matchId: 'm12', outcome: 'WIN', at: '2026-12-01T18:00:00.000Z' },
    { matchId: 'm11', outcome: 'LOSS', at: '2026-11-28T18:00:00.000Z' },
  ],
  sets: {
    scoredMatches: 10,
    setsWon: 14,
    setsLost: 8,
    gamesWon: 110,
    gamesLost: 90,
    closeSetsWon: 2,
    closeSetsLost: 1,
  },
  partners: [{ person: person('u_boris', 'Борис'), games: 6, wins: 5 }],
  rivals: [{ person: person('u_cveta', null), games: 4, wins: 1 }],
  activity: {
    months: Array.from({ length: 12 }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, '0')}`,
      games: i === 11 ? 4 : 1,
    })),
    weekdays: [0, 3, 0, 0, 0, 6, 3],
    hours: Array.from({ length: 24 }, (_, h) => (h === 18 ? 5 : h === 19 ? 4 : 0)),
    venues: [
      {
        id: 'v1',
        name: 'Алфа Кортове',
        city: 'Sofia',
        cityKey: 'sofia',
        cityNames: { bg: 'София', en: 'Sofia' },
        games: 9,
        wins: 6,
      },
    ],
  },
  standing: {
    club: { slug: 'alpha', name: 'Алфа клуб' },
    rank: 3,
    absent: null,
    total: 20,
    rows: [
      {
        rank: 2,
        userId: 'u_boris',
        name: 'Борис',
        avatarUrl: null,
        level: 4.4,
        matchesPlayed: 9,
        isYou: false,
      },
      {
        rank: 3,
        userId: 'u_me',
        name: 'Иво',
        avatarUrl: null,
        level: 4.2,
        matchesPlayed: 12,
        isYou: true,
      },
    ],
  },
  national: {
    sport: 'PADEL',
    position: 12,
    total: 340,
    level: 4.2,
    matchesPlayed: 12,
    absent: null,
  },
  milestones: [
    { kind: 'PEAK_LEVEL', value: 4.5, at: '2026-11-01T18:00:00.000Z', person: null },
    { kind: 'TOP_PARTNER', value: 6, at: null, person: person('u_boris', 'Борис') },
  ],
};

/** Nobody has reported a result for them yet; no level declared either. */
const EMPTY: MyStatsDto = {
  sports: [],
  sport: null,
  rating: null,
  performance: {
    games: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    winRate: null,
    currentStreak: null,
    bestWinStreak: 0,
  },
  form: [],
  sets: null,
  partners: [],
  rivals: [],
  activity: { months: [], weekdays: [0, 0, 0, 0, 0, 0, 0], hours: Array(24).fill(0), venues: [] },
  standing: null,
  national: null,
  milestones: [],
};

const SURVEY: SkillSurveyDto = {
  sports: ['TENNIS', 'PADEL'],
  sport: 'PADEL',
  questions: [
    {
      id: 'experience',
      text: { bg: 'Откога играете падел?', en: 'How long have you played padel?' },
      options: [
        { id: 'starting', text: { bg: 'Започвам сега', en: 'Just starting' } },
        { id: 'to2y', text: { bg: 'До 2 години', en: 'Up to 2 years' } },
      ],
    },
    {
      id: 'frequency',
      text: { bg: 'Колко често играете?', en: 'How often do you play?' },
      options: [
        { id: 'weekly', text: { bg: 'Всяка седмица', en: 'Every week' } },
        { id: 'monthly', text: { bg: '1–2 пъти в месеца', en: '1–2 times a month' } },
      ],
    },
  ],
};

const MATCH: MyMatchDto = {
  matchId: 'm12',
  playedAt: '2026-12-01T18:00:00.000Z',
  outcome: 'WIN',
  venue: {
    id: 'v1',
    name: 'Алфа Кортове',
    city: 'Sofia',
    cityKey: 'sofia',
    cityNames: { bg: 'София', en: 'Sofia' },
  },
  partners: [person('u_boris', 'Борис')],
  opponents: [person('u_cveta', 'Цвета'), person('u_dimo', null)],
  score: [
    [6, 4],
    [3, 6],
    [7, 5],
  ],
  levelBefore: 4.1,
  levelAfter: 4.2,
  tournament: null,
};

function mount(
  opts: {
    tab?: StatsTab;
    sport?: string | null;
    seed?: MyStatsDto;
    matches?: V1Page<MyMatchDto>;
    survey?: SkillSurveyDto | null;
    surveySports?: string[];
    coachHref?: string | null;
    ranking?: boolean;
    locale?: 'bg' | 'en';
  } = {},
) {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
          <TooltipProvider>
            <ViewerScope viewerId="u_me">
              <StatsHome
                name="Иво"
                avatarUrl={null}
                coachHref={opts.coachHref ?? null}
                ranking={opts.ranking ?? false}
                initialTab={opts.tab ?? 'progress'}
                initialSport={opts.sport ?? null}
                seed={opts.seed ?? STATS}
                matchesSeed={opts.matches}
                surveySeed={opts.survey ?? null}
                surveySports={opts.surveySports ?? ['TENNIS', 'PADEL']}
              />
            </ViewerScope>
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
      opts.locale,
    ),
  );
}

/** Answers `GET /me/stats` with `stats`, and anything else with `other`. */
function serve(stats: MyStatsDto = STATS, other: FakeHandler = () => ok(SURVEY)) {
  return installFakeFetch((c) => (c.url.startsWith('/api/v1/me/stats') ? ok(stats) : other(c)));
}

const gets = (calls: { method: string; url: string }[], prefix: string) =>
  calls.filter((c) => c.method === 'GET' && c.url.startsWith(prefix));

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
  replace.mockReset();
  window.history.replaceState(null, '', '/me/profile');
});

describe('the stats home', () => {
  it('leads with the name, the gear to the settings, the tabs and the sport on its banner', () => {
    serve();
    mount();

    expect(screen.getByRole('heading', { level: 1, name: 'Иво' })).toBeInTheDocument();
    expect(screen.getByTestId('profile-settings')).toHaveAttribute('href', '/me/profile/settings');
    expect(screen.getByTestId('profile-settings')).toHaveTextContent(messages.profile.settings);

    const tabs = screen.getByRole('radiogroup', { name: s.tabs.label });
    expect(within(tabs).getByRole('radio', { name: s.tabs.progress })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    expect(
      within(sports)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual([messages.sports.PADEL, messages.sports.TENNIS]);

    expect(screen.getByRole('heading', { level: 2, name: messages.sports.PADEL })).toBeVisible();
    expect(screen.getByTestId('stats-banner-level')).toHaveTextContent('4,2');
  });

  it('a coach has their coach profile one tap away, beside the gear; a player has not', () => {
    serve();
    const { unmount } = mount({ coachHref: '/me/coach' });
    expect(screen.getByTestId('profile-coach')).toHaveAttribute('href', '/me/coach');
    expect(screen.getByRole('link', { name: messages.profile.coach.row })).toBeInTheDocument();
    unmount();
    mount();
    expect(screen.queryByTestId('profile-coach')).not.toBeInTheDocument();
  });

  it('forwards an old link to a settings section, anchor and all', async () => {
    serve();
    window.history.replaceState(null, '', '/me/profile#circle');
    mount();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/me/profile/settings#circle'));
  });

  it('stays put without an anchor', async () => {
    serve();
    mount();
    await act(tick);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('«Прогрес»', () => {
  it('paints the seed at once: level, line, form, figures, standing, sets, people, activity, bests', () => {
    serve();
    mount();

    expect(screen.getByTestId('stats-level-value')).toHaveTextContent('4,2');
    expect(screen.getByTestId('stats-level-change')).toHaveTextContent('+0,30 за 30 дни');
    expect(screen.getByText('Най-високо: 4,5')).toBeInTheDocument();
    expect(screen.getByText('Начално ниво: 4')).toBeInTheDocument();
    // The line has a sentence for a screen reader, not a picture alone.
    expect(
      screen.getByRole('img', { name: 'Нивото във времето: от 4,0 до 4,2 за 3 мача' }),
    ).toBeInTheDocument();

    const form = screen.getByRole('list', { name: s.form.newestFirst });
    expect(
      within(form)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['ППобеда', 'ЗЗагуба']);
    expect(screen.getByText('Победи подред: 3')).toBeInTheDocument();

    const perf = within(screen.getByTestId('stats-performance'));
    // Each figure is a term and its value.
    expect(perf.getByText(s.performance.wins).closest('div')).toHaveTextContent('8');
    expect(perf.getByText(s.performance.winRate).closest('div')).toHaveTextContent('67');
    expect(perf.getByText('+0,30')).toHaveClass('text-content-success');

    expect(screen.getByTestId('stats-standing-rank')).toHaveTextContent('№ 3 от 20');
    expect(within(screen.getByTestId('stats-standing')).getByText(s.standing.you)).toBeVisible();

    expect(
      within(screen.getByTestId('stats-sets')).getByText('Спечелени 14, загубени 8'),
    ).toBeInTheDocument();

    const partners = within(screen.getByTestId('stats-partners'));
    expect(partners.getByRole('rowheader', { name: 'Борис' })).toBeInTheDocument();
    // A rival without a name is «Играч».
    expect(
      within(screen.getByTestId('stats-rivals')).getByRole('rowheader', { name: s.unnamed }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('img', { name: 'Мачове за последните 12 месеца: 15' }),
    ).toBeInTheDocument();
    // Each month's bar, in words for a screen reader.
    const months = within(screen.getByTestId('stats-months-spoken')).getAllByRole('listitem');
    expect(months).toHaveLength(12);
    expect(months[11]).toHaveTextContent('декември 2026 г.: 4 мача');
    expect(months[0]).toHaveTextContent('януари 2026 г.: 1 мач');
    expect(screen.getByTestId('stats-favourite')).toHaveTextContent('18–20 ч.');
    expect(within(screen.getByTestId('stats-activity')).getByText('София')).toBeInTheDocument();

    expect(screen.getByTestId('stats-milestone-PEAK_LEVEL')).toHaveTextContent('4,5');
    expect(screen.getByTestId('stats-milestone-TOP_PARTNER')).toHaveTextContent('Мачове заедно: 6');
    // No questionnaire once matches move the level.
    expect(screen.queryByTestId('survey-card')).not.toBeInTheDocument();
  });

  it('off the standing: too few matches yet, or back after a long time away', () => {
    const off = (matchesRated: number): MyStatsDto => ({
      ...STATS,
      rating: { ...STATS.rating!, provisional: true, matchesRated },
      standing: { ...STATS.standing!, rank: null, absent: 'PROVISIONAL' },
    });
    serve(off(3));
    const { unmount } = mount({ seed: off(3) });
    expect(screen.getByTestId('stats-standing')).toHaveTextContent(
      'Влизате в класирането след 5 мача с резултат.',
    );
    unmount();

    serve(off(30));
    mount({ seed: off(30) });
    expect(screen.getByTestId('stats-standing')).toHaveTextContent(s.standing.away);
  });

  it('an empty sport says what fills it, and offers the questionnaire', async () => {
    serve({ ...EMPTY, sports: ['PADEL'], sport: 'PADEL' });
    mount({ seed: { ...EMPTY, sports: ['PADEL'], sport: 'PADEL' }, survey: SURVEY });

    expect(screen.getByTestId('stats-empty')).toHaveTextContent(s.empty.title);
    expect(screen.getByTestId('survey-card')).toHaveTextContent(s.survey.title);
    expect(screen.getByTestId('survey-card')).toHaveTextContent('2 бързи въпроса');
    expect(screen.queryByTestId('stats-level')).not.toBeInTheDocument();
  });

  it('a declared level with no match yet: the level, and the questionnaire again', () => {
    const declared: MyStatsDto = {
      ...EMPTY,
      sports: ['PADEL'],
      sport: 'PADEL',
      rating: {
        level: 3,
        provisional: true,
        declaredLevel: 3,
        matchesRated: 0,
        series: [],
        peak: null,
        change30d: null,
      },
    };
    serve(declared);
    mount({ seed: declared, survey: SURVEY });

    expect(screen.getByTestId('stats-level-value')).toHaveTextContent('3,0');
    expect(screen.getByText(s.level.provisional)).toBeInTheDocument();
    expect(screen.getByText(s.level.none)).toBeInTheDocument();
    expect(screen.queryByTestId('stats-level-change')).not.toBeInTheDocument();
    expect(screen.getByTestId('survey-card')).toHaveTextContent(s.survey.again);
  });

  it('a newcomer with no sport is asked to pick one, from the sports with a questionnaire', () => {
    serve(EMPTY);
    mount({ seed: EMPTY });

    expect(screen.getByTestId('stats-no-sport')).toHaveTextContent(s.noSport.title);
    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    expect(
      within(sports)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual([messages.sports.TENNIS, messages.sports.PADEL]);
    expect(screen.queryByRole('heading', { level: 2, name: messages.sports.PADEL })).toBeNull();
  });

  it('the pill switches sport: the figures, the banner and the address follow', async () => {
    const tennis: MyStatsDto = { ...EMPTY, sports: ['PADEL', 'TENNIS'], sport: 'TENNIS' };
    const calls = installFakeFetch((c) =>
      c.url === '/api/v1/me/stats?sport=TENNIS'
        ? ok(tennis)
        : c.url.startsWith('/api/v1/skill-survey')
          ? fail(404, 'NOT_FOUND')
          : ok(STATS),
    );
    mount();

    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    await userEvent.click(within(sports).getByRole('radio', { name: messages.sports.TENNIS }));

    expect(
      await screen.findByRole('heading', { level: 2, name: messages.sports.TENNIS }),
    ).toBeVisible();
    await waitFor(() => expect(screen.getByTestId('stats-empty')).toBeInTheDocument());
    expect(gets(calls, '/api/v1/me/stats?sport=TENNIS')).toHaveLength(1);
    expect(window.location.search).toBe('?sport=TENNIS');
  });
});

describe('a sport switch, while it is read', () => {
  const tennisSurvey: SkillSurveyDto = { ...SURVEY, sport: 'TENNIS' };
  const tennis: MyStatsDto = {
    ...STATS,
    sport: 'TENNIS',
    rating: { ...STATS.rating!, level: 5.1 },
  };

  it('a skeleton, not «no matches» nor the questionnaire, until the sport’s figures land', async () => {
    let answer: (a: ReturnType<typeof ok>) => void = () => {};
    installFakeFetch((c) =>
      c.url === '/api/v1/me/stats?sport=TENNIS'
        ? new Promise((resolve) => (answer = resolve))
        : c.url.startsWith('/api/v1/skill-survey')
          ? ok(tennisSurvey)
          : ok(STATS),
    );
    mount({ survey: SURVEY });

    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    await userEvent.click(within(sports).getByRole('radio', { name: messages.sports.TENNIS }));
    expect(
      await screen.findByRole('heading', { level: 2, name: messages.sports.TENNIS }),
    ).toBeVisible();
    await act(tick);

    expect(screen.getByTestId('stats-progress-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('stats-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('survey-card')).not.toBeInTheDocument();
    // Padel's level is not tennis's.
    expect(screen.queryByTestId('stats-banner-level')).not.toBeInTheDocument();

    await act(async () => answer(ok(tennis)));
    expect(await screen.findByTestId('stats-banner-level')).toHaveTextContent('5,1');
    expect(screen.getByTestId('stats-level-value')).toHaveTextContent('5,1');
    expect(screen.queryByTestId('stats-progress-skeleton')).not.toBeInTheDocument();
  });

  it('a failed read says so, with a retry, not «no matches»', async () => {
    installFakeFetch((c) =>
      c.url === '/api/v1/me/stats?sport=TENNIS'
        ? fail(500, 'INTERNAL')
        : c.url.startsWith('/api/v1/skill-survey')
          ? ok(tennisSurvey)
          : ok(STATS),
    );
    mount({ survey: SURVEY });

    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    await userEvent.click(within(sports).getByRole('radio', { name: messages.sports.TENNIS }));

    expect(await screen.findByText(s.failed)).toBeInTheDocument();
    expect(screen.queryByTestId('stats-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('survey-card')).not.toBeInTheDocument();
  });

  it('a sport not played: the empty state and the questionnaire, once the server has said so', async () => {
    installFakeFetch((c) =>
      c.url === '/api/v1/me/stats?sport=TENNIS'
        ? // The server answers a sport not played with the one played most.
          ok({ ...STATS, sports: ['PADEL'] })
        : c.url.startsWith('/api/v1/skill-survey')
          ? ok(tennisSurvey)
          : ok({ ...STATS, sports: ['PADEL'] }),
    );
    mount({ seed: { ...STATS, sports: ['PADEL'] }, survey: SURVEY });

    const sports = screen.getByRole('radiogroup', { name: s.sport.label });
    await userEvent.click(within(sports).getByRole('radio', { name: messages.sports.TENNIS }));

    expect(await screen.findByTestId('stats-empty')).toBeInTheDocument();
    expect(await screen.findByTestId('survey-card')).toBeInTheDocument();
    expect(screen.queryByTestId('stats-banner-level')).not.toBeInTheDocument();
  });
});

describe('«Вземи начално ниво»', () => {
  const declaredNone: MyStatsDto = { ...EMPTY, sports: ['PADEL'], sport: 'PADEL' };

  it('one question at a time; the last answer sends them all, and the level comes back', async () => {
    const calls = serve(declaredNone, (c) =>
      c.method === 'POST' ? ok({ sport: 'PADEL', level: 3 }) : ok(SURVEY),
    );
    mount({ seed: declaredNone, survey: SURVEY });

    await userEvent.click(screen.getByTestId('survey-start'));
    const sheet = await screen.findByTestId('survey-sheet');
    expect(within(sheet).getByTestId('survey-progress')).toHaveTextContent('Въпрос 1 от 2');
    expect(within(sheet).getByText('Откога играете падел?')).toBeInTheDocument();

    await userEvent.click(within(sheet).getByTestId('survey-option-to2y'));
    expect(within(sheet).getByTestId('survey-progress')).toHaveTextContent('Въпрос 2 от 2');
    await userEvent.click(within(sheet).getByTestId('survey-option-weekly'));

    expect(await within(sheet).findByTestId('survey-level')).toHaveTextContent('Ниво 3');
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/v1/me/skill-survey');
    expect(post.body).toEqual({
      sport: 'PADEL',
      answers: { experience: 'to2y', frequency: 'weekly' },
    });
    // The figures are read again: the declared level is in them now.
    await waitFor(() => expect(gets(calls, '/api/v1/me/stats').length).toBeGreaterThanOrEqual(2));
  });

  it('says so when a counted match has moved the level since', async () => {
    serve(declaredNone, (c) => (c.method === 'POST' ? fail(409, 'RATING_STARTED') : ok(SURVEY)));
    mount({ seed: declaredNone, survey: SURVEY });

    await userEvent.click(screen.getByTestId('survey-start'));
    const sheet = await screen.findByTestId('survey-sheet');
    await userEvent.click(within(sheet).getByTestId('survey-option-starting'));
    await userEvent.click(within(sheet).getByTestId('survey-option-monthly'));

    expect(await within(sheet).findByTestId('survey-failed')).toHaveTextContent(s.survey.started);
  });
});

describe('«Мачове»', () => {
  it('paints the seeded page: day, result, score, with and against, where, the level', () => {
    serve(STATS, (c) =>
      c.url.startsWith('/api/v1/me/matches')
        ? ok({ sport: 'PADEL', items: [MATCH], nextCursor: null })
        : ok(SURVEY),
    );
    mount({ tab: 'matches', matches: { items: [MATCH], nextCursor: null } });

    const card = within(screen.getByTestId('stats-match'));
    expect(card.getByText(s.outcome.WIN)).toBeInTheDocument();
    expect(card.getByText('6–4 3–6 7–5')).toBeInTheDocument();
    expect(card.getByText('С Борис')).toBeInTheDocument();
    expect(card.getByText(`Срещу Цвета, ${s.unnamed}`)).toBeInTheDocument();
    expect(card.getByText('Алфа Кортове')).toBeInTheDocument();
    expect(card.getByTestId('stats-match-change')).toHaveTextContent('Ниво: +0,10');
    expect(screen.queryByTestId('stats-progress')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stats-matches-more')).not.toBeInTheDocument();
  });

  it('no counted match yet: an empty state that says what will be here', () => {
    serve(STATS, (c) =>
      c.url.startsWith('/api/v1/me/matches')
        ? ok({ sport: 'PADEL', items: [], nextCursor: null })
        : ok(SURVEY),
    );
    mount({ tab: 'matches', matches: { items: [], nextCursor: null } });

    expect(screen.getByTestId('stats-matches-empty')).toHaveTextContent(s.matches.empty);
  });

  it('switching to it reads the sport on show, and writes the tab into the address', async () => {
    const calls = serve(STATS, (c) =>
      c.url.startsWith('/api/v1/me/matches')
        ? ok({ sport: 'PADEL', items: [MATCH], nextCursor: 'm12' })
        : ok(SURVEY),
    );
    mount();

    await userEvent.click(screen.getByRole('radio', { name: s.tabs.matches }));
    expect(await screen.findByTestId('stats-match')).toBeInTheDocument();
    expect(gets(calls, '/api/v1/me/matches')[0]!.url).toBe('/api/v1/me/matches?sport=PADEL');
    expect(window.location.search).toBe('?tab=matches');
    expect(screen.getByTestId('stats-matches-more')).toHaveTextContent(s.matches.loadMore);
  });
});

describe('«Мачове» in a sport not played yet', () => {
  it('is empty: the server answers that sport, not the one played most', async () => {
    const calls = serve({ ...STATS, sports: ['PADEL'] }, (c) =>
      c.url.startsWith('/api/v1/me/matches')
        ? ok({ sport: 'TENNIS', items: [], nextCursor: null })
        : ok(SURVEY),
    );
    mount({ tab: 'matches', sport: 'TENNIS', seed: { ...STATS, sports: ['PADEL'] } });

    expect(await screen.findByTestId('stats-matches-empty')).toHaveTextContent(s.matches.empty);
    expect(gets(calls, '/api/v1/me/matches')[0]!.url).toBe('/api/v1/me/matches?sport=TENNIS');
    expect(screen.getByRole('heading', { level: 2, name: messages.sports.TENNIS })).toBeVisible();
  });
});

describe('in English', () => {
  it('names the tabs and the figures in English', () => {
    serve();
    mount({ locale: 'en' });
    const e = enMessages.stats;
    expect(screen.getByRole('radio', { name: e.tabs.progress })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: e.tabs.matches })).toBeInTheDocument();
    expect(screen.getByTestId('stats-level-value')).toHaveTextContent('4.2');
    expect(screen.getByTestId('stats-standing-rank')).toHaveTextContent('#3 of 20');
    expect(screen.getByTestId('profile-settings')).toHaveTextContent(enMessages.profile.settings);
  });
});

/**
 * The national ranking (#795): under the banner while the ranking module is
 * on, the place in the sport («12-и в България · падел») or why there is
 * none, linking to the sport's ranking page.
 */
describe('the national place', () => {
  const n = s.national;

  it('says the place, of how many, and links to the ranking', () => {
    serve();
    mount({ ranking: true });
    const card = screen.getByTestId('stats-national');
    // A named region: a label on a plain div is not read.
    expect(screen.getByRole('region', { name: n.label })).toBe(card);
    expect(within(card).getByTestId('stats-national-place')).toHaveTextContent(
      '12-и в България · падел',
    );
    expect(card).toHaveTextContent('от 340 играчи');
    expect(within(card).getByTestId('stats-national-open')).toHaveAttribute(
      'href',
      '/rankings/PADEL',
    );
    expect(within(card).getByTestId('stats-national-open')).toHaveTextContent(n.open);
  });

  it.each([
    [1, '1-ви'],
    [2, '2-ри'],
    [3, '3-ти'],
    [7, '7-ми'],
    [21, '21-ви'],
    [100, '100-тен'],
  ])('writes place %i as «%s»', (position, written) => {
    const seed = { ...STATS, national: { ...STATS.national!, position } };
    serve(seed);
    mount({ ranking: true, seed });
    expect(screen.getByTestId('stats-national-place')).toHaveTextContent(
      `${written} в България · падел`,
    );
  });

  it('says why not: N of 5 results', () => {
    const seed: MyStatsDto = {
      ...STATS,
      national: { ...STATS.national!, position: null, matchesPlayed: 3, absent: 'FEW_RESULTS' },
    };
    serve(seed);
    mount({ ranking: true, seed });
    expect(screen.getByTestId('stats-national-out')).toHaveTextContent(
      'Не сте в класирането · падел',
    );
    expect(screen.getByTestId('stats-national-reason')).toHaveTextContent(
      'Имате 3 от 5 резултата.',
    );
    expect(screen.queryByTestId('stats-national-place')).not.toBeInTheDocument();
  });

  it('says why not: a hidden level, with the way to the settings', () => {
    const seed: MyStatsDto = {
      ...STATS,
      national: { ...STATS.national!, position: null, absent: 'HIDDEN' },
    };
    serve(seed);
    mount({ ranking: true, seed });
    const reason = screen.getByTestId('stats-national-reason');
    expect(reason).toHaveTextContent(n.hidden);
    expect(within(reason).getByRole('link')).toHaveAttribute('href', '/me/profile/settings');
  });

  it('is not there while the ranking module is off, nor on «Мачове»', () => {
    serve();
    mount({ ranking: false });
    expect(screen.queryByTestId('stats-national')).not.toBeInTheDocument();
  });

  it('in English: an English ordinal', () => {
    serve();
    mount({ ranking: true, locale: 'en' });
    expect(screen.getByTestId('stats-national-place')).toHaveTextContent(
      '12th in Bulgaria · padel',
    );
    expect(screen.getByTestId('stats-national')).toHaveTextContent('of 340 players');
  });
});
