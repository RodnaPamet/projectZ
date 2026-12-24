import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';

import RankingPage from '@/app/(public)/rankings/[sport]/page';
import type { NationalRankingDto } from '@/app/api/v1/_lib/ranking-dto';
import { NationalRanking } from '@/components/ranking/NationalRanking';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { enMessages, messages, withIntl } from '../helpers/intl';
import { resolveServerTree } from '../helpers/server-tree';
import { installFakeFetch, ok } from '../unit/data/fake-v1';

/**
 * /rankings/{sport} (#795): a sport's national ranking, against the real
 * catalogues. The page: a 404 while the module is off or for a sport this
 * server does not know, a sign-in prompt signed out, page one seeded signed
 * in. The list: place, first name, level and matches, the viewer's row
 * marked, «Още» for the next page.
 */
let locale: 'bg' | 'en' = 'bg';
jest.mock('next-intl/server', () => {
  const { createTranslator } = jest.requireActual('next-intl');
  return {
    getLocale: async () => locale,
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale,
        messages:
          locale === 'en' ? require('../../messages/en.json') : require('../../messages/bg.json'),
        namespace,
      }),
  };
});

const notFound = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});
jest.mock('next/navigation', () => ({
  notFound: () => notFound(),
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    refresh: jest.fn(),
    prefetch: jest.fn(),
  }),
  usePathname: () => '/rankings/TENNIS',
}));

let modules = { ranking: true };
jest.mock('@/lib/modules', () => ({ readModules: () => modules }));

let identity: { userId: string } | null = null;
jest.mock('@/components/layout/player-chrome-data', () => ({
  chromeIdentity: async () => identity,
}));
jest.mock('@/components/layout/PageBreadcrumbs', () => ({ PageBreadcrumbs: () => null }));

const nationalRanking = jest.fn();
jest.mock('@/app-layer/usecases/national-ranking', () => ({
  NATIONAL_MIN_RESULTS: 5,
  nationalRanking: (...args: unknown[]) => nationalRanking(...args),
}));

const r = messages.rankings;

const row = (position: number, userId: string, firstName: string | null, isYou = false) => ({
  position,
  userId,
  firstName,
  avatarUrl: null,
  level: 6 - position / 10,
  matchesPlayed: 5 + position,
  isYou,
});

const PAGE_ONE: NationalRankingDto = {
  sport: 'TENNIS',
  total: 3,
  items: [row(1, 'u1', 'Ана'), row(2, 'u_me', 'Иво', true)],
  nextCursor: '2',
};

function mountList(seed: NationalRankingDto | null, lang: 'bg' | 'en' = 'bg') {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
          <TooltipProvider>
            <ViewerScope viewerId="u_me">
              <NationalRanking
                sport="TENNIS"
                seed={seed}
                loginHref="/login?next=%2Frankings%2FTENNIS"
              />
            </ViewerScope>
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
      lang,
    ),
  );
}

async function openPage(sport = 'TENNIS') {
  const tree = await RankingPage({ params: Promise.resolve({ sport }) });
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
          <TooltipProvider>{await resolveServerTree(tree)}</TooltipProvider>
        </SWRConfig>
      </DataProvider>,
      locale,
    ),
  );
}

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
  locale = 'bg';
  modules = { ranking: true };
  identity = null;
  notFound.mockClear();
  nationalRanking.mockReset();
});

describe('the ranking page', () => {
  it('is a 404 while the ranking module is off, and for an unknown sport', async () => {
    modules = { ranking: false };
    await expect(RankingPage({ params: Promise.resolve({ sport: 'TENNIS' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    modules = { ranking: true };
    await expect(RankingPage({ params: Promise.resolve({ sport: 'CURLING' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(nationalRanking).not.toHaveBeenCalled();
  });

  it('signed out: the title and a sign-in prompt, and nothing read', async () => {
    installFakeFetch(() => ok({}));
    await openPage();
    expect(screen.getByRole('heading', { level: 1, name: r.title })).toBeInTheDocument();
    expect(screen.getByText(messages.sports.TENNIS)).toBeInTheDocument();
    const prompt = screen.getByTestId('ranking-sign-in');
    expect(within(prompt).getByRole('link', { name: r.signInButton })).toHaveAttribute(
      'href',
      '/login?next=%2Frankings%2FTENNIS',
    );
    expect(nationalRanking).not.toHaveBeenCalled();
  });

  it('signed in: page one from the server, for the viewer', async () => {
    identity = { userId: 'u_me' };
    installFakeFetch(() => ok(PAGE_ONE));
    nationalRanking.mockResolvedValue({
      sport: 'TENNIS',
      total: 3,
      items: PAGE_ONE.items.map(({ isYou: _isYou, ...rest }) => rest),
      nextCursor: '2',
    });
    await openPage();
    expect(nationalRanking).toHaveBeenCalledWith('TENNIS', 'u_me');
    expect(screen.getAllByTestId('ranking-row')).toHaveLength(2);
    expect(screen.getByText(r.subtitle.replace('{count}', '5'))).toBeInTheDocument();
  });
});

describe('the ranking list', () => {
  it('lists place, first name, level and matches; the viewer’s row marked', () => {
    installFakeFetch(() => ok(PAGE_ONE));
    mountList(PAGE_ONE);
    const rows = screen.getAllByTestId('ranking-row');
    expect(rows[0]).toHaveTextContent('1');
    expect(rows[0]).toHaveTextContent('Ана');
    expect(rows[0]).toHaveTextContent('Ниво 5,9');
    expect(rows[0]).toHaveTextContent('6 мача');
    expect(rows[1]).toHaveTextContent(r.you);
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('ranking-total')).toHaveTextContent('3 играчи');
  });

  it('a place left out for a block: the list numbers by place, not by row', () => {
    const page = { ...PAGE_ONE, items: [row(1, 'u1', 'Ана'), row(3, 'u_me', 'Иво', true)] };
    installFakeFetch(() => ok(page));
    mountList(page);
    const rows = screen.getAllByTestId('ranking-row');
    expect(rows[1]).toHaveAttribute('value', '3');
    expect(rows[1]).toHaveAttribute('aria-posinset', '3');
    expect(rows[1]).toHaveAttribute('aria-setsize', '3');
  });

  it('«Още» asks for the page after the last place', async () => {
    const calls = installFakeFetch((c) =>
      c.url.includes('cursor=2')
        ? ok({ sport: 'TENNIS', total: 3, items: [row(3, 'u3', null)], nextCursor: null })
        : ok(PAGE_ONE),
    );
    mountList(PAGE_ONE);
    await userEvent.click(screen.getByTestId('ranking-more'));
    await waitFor(() => expect(screen.getAllByTestId('ranking-row')).toHaveLength(3));
    expect(calls.some((c) => c.url === '/api/v1/rankings/TENNIS?cursor=2')).toBe(true);
    // No first name: «Играч».
    expect(screen.getAllByTestId('ranking-row')[2]).toHaveTextContent(r.unnamed);
    expect(screen.queryByTestId('ranking-more')).not.toBeInTheDocument();
  });

  it('nobody ranked yet: the empty state', () => {
    installFakeFetch(() => ok({ ...PAGE_ONE, total: 0, items: [], nextCursor: null }));
    mountList({ ...PAGE_ONE, total: 0, items: [], nextCursor: null });
    expect(screen.getByTestId('ranking-empty')).toHaveTextContent(r.empty);
  });

  it('in English', () => {
    installFakeFetch(() => ok(PAGE_ONE));
    mountList(PAGE_ONE, 'en');
    expect(screen.getByTestId('ranking-total')).toHaveTextContent('3 players');
    expect(screen.getAllByTestId('ranking-row')[1]).toHaveTextContent(enMessages.rankings.you);
  });
});
