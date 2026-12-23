import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';

import type { BookingGameDto, OpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { BookingGame } from '@/app/(public)/me/bookings/[id]/BookingGame';
import { GameCard } from '@/components/games/GameCard';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { messages, withIntl } from '../helpers/intl';
import { fail, installFakeFetch, ok } from '../unit/data/fake-v1';

/**
 * Open play's screens (#376): a game's card — ask, withdraw, sign in — and the
 * booker's requests on their booking, with accept and decline.
 */

const g = messages.games;
const mg = messages.myBookings.game;

const GAME: OpenGameDto = {
  id: 'g1',
  sport: 'PADEL',
  resourceType: 'COURT',
  courtName: 'Корт 1',
  isIndoor: false,
  venue: {
    id: 'v1',
    slug: 'alfa',
    name: 'Алфа Кортове',
    city: 'Sofia',
    cityKey: 'sofia',
    cityNames: { bg: 'София', en: 'Sofia' },
    logoUrl: null,
  },
  courtPrice: { totalCents: 4000, currency: 'EUR' },
  players: null,
  sides: null,
  startTs: '2026-10-20T16:00:00.000Z',
  endTs: '2026-10-20T17:30:00.000Z',
  timezone: 'Europe/Sofia',
  cutoffAt: '2026-10-19T16:00:00.000Z',
  playersUntil: '2026-10-20T17:00:00.000Z',
  capacity: 4,
  playersCount: 2,
  spotsLeft: 2,
  open: true,
  levelMin: 3,
  levelMax: 4,
  note: 'Търсим двама за двойки',
  booker: { firstName: 'Иван', avatarUrl: null },
  viewer: { isBooker: false, isPlaying: false, bookingId: null, request: null, levelFits: null },
};

function mount(ui: React.ReactNode) {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
          <TooltipProvider>
            <ViewerScope viewerId="usr_player">{ui}</ViewerScope>
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
    ),
  );
}

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
});

describe('a game card', () => {
  it('says «За вашето ниво» to the viewer whose level fits, and nothing otherwise (#576)', () => {
    installFakeFetch(() => ({ status: 200, body: { data: {} } }));
    const { unmount } = mount(
      <GameCard
        game={{ ...GAME, viewer: { ...GAME.viewer!, levelFits: true } }}
        signInHref="/login"
      />,
    );
    expect(screen.getByTestId('game-level-fits')).toHaveTextContent(g.card.levelFits);
    unmount();
    mount(
      <GameCard
        game={{ ...GAME, viewer: { ...GAME.viewer!, levelFits: false } }}
        signInHref="/login"
      />,
    );
    expect(screen.queryByTestId('game-level-fits')).toBeNull();
  });

  it('shows the game, the wish and the note, and asks with a note', async () => {
    const calls = installFakeFetch(() =>
      ok({ ...GAME, viewer: { ...GAME.viewer!, request: { id: 'r1', status: 'PENDING' } } }),
    );
    const changed = jest.fn();
    mount(<GameCard game={GAME} signInHref="/login" onChanged={changed} />);

    expect(screen.getByText('Търсим двама за двойки')).toBeInTheDocument();
    expect(
      screen.getByText(g.card.levelRange.replace('{min}', '3').replace('{max}', '4')),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: g.card.ask }));
    expect(await screen.findByTestId('ask-dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('ask-note'), { target: { value: 'Ниво 3, двойки' } });
    fireEvent.click(screen.getByRole('button', { name: g.ask.submit }));

    await waitFor(() => expect(changed).toHaveBeenCalled());
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/v1/games/g1/requests');
    expect(post.body).toEqual({ note: 'Ниво 3, двойки' });
  });

  it('says why an ask was refused', async () => {
    installFakeFetch(() => fail(409, 'ASK_DECLINED'));
    mount(<GameCard game={GAME} signInHref="/login" />);
    fireEvent.click(screen.getByRole('button', { name: g.card.ask }));
    fireEvent.click(await screen.findByRole('button', { name: g.ask.submit }));
    expect(await screen.findByText(g.error.ASK_DECLINED)).toBeInTheDocument();
  });

  it('a visitor is sent to sign in; a waiting request can be withdrawn', async () => {
    const { unmount } = mount(
      <GameCard game={{ ...GAME, viewer: null }} signInHref="/login?next=%2Fgames" />,
    );
    expect(screen.getByRole('link', { name: g.card.signIn })).toHaveAttribute(
      'href',
      '/login?next=%2Fgames',
    );
    unmount();

    const calls = installFakeFetch(() => ok(null));
    const changed = jest.fn();
    mount(
      <GameCard
        game={{ ...GAME, viewer: { ...GAME.viewer!, request: { id: 'r1', status: 'PENDING' } } }}
        signInHref="/login"
        onChanged={changed}
      />,
    );
    expect(screen.getByTestId('game-request-status')).toHaveTextContent(g.status.PENDING);
    expect(screen.queryByRole('button', { name: g.card.ask })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: g.card.withdraw }));
    await waitFor(() => expect(changed).toHaveBeenCalledWith(null));
    expect(calls.find((c) => c.method === 'DELETE')!.url).toBe('/api/v1/me/game-requests/r1');
  });
});

describe('a game with sides (#796)', () => {
  const sd = g.sides;
  type P = NonNullable<OpenGameDto['players']>[number];
  const seat = (over: Partial<P>): P => ({
    firstName: 'Иван',
    avatarUrl: null,
    level: null,
    isBooker: false,
    isYou: false,
    side: 'A',
    participantId: null,
    ...over,
  });
  const SIDED: OpenGameDto = {
    ...GAME,
    sides: { A: { taken: 1, free: 1, open: 1 }, B: { taken: 1, free: 1, open: 1 } },
    players: [
      seat({ isBooker: true, side: 'A' }),
      seat({ firstName: 'Мария', side: 'B', participantId: 'p_maria', isYou: true }),
    ],
    viewer: { ...GAME.viewer!, isPlaying: true, bookingId: 'b1' },
  };
  const halfOf = (side: 'A' | 'B') =>
    screen.getAllByTestId('game-side').find((el) => el.dataset.side === side)!;

  it('draws each player on their half; a player switches theirs', async () => {
    const calls = installFakeFetch(() => ok({ ...SIDED }));
    const changed = jest.fn();
    mount(<GameCard game={SIDED} signInHref="/login" onChanged={changed} />);

    expect(within(halfOf('A')).getByText('Иван')).toBeInTheDocument();
    expect(within(halfOf('B')).getByText(sd.you)).toBeInTheDocument();
    expect(halfOf('A')).toHaveTextContent(sd.name.replace('{letter}', sd.letterA));
    // A player is not offered the booker's menu.
    expect(screen.queryByTestId('game-side-menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: sd.switch }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe('/api/v1/games/g1/side');
    expect(put.body).toEqual({ side: 'A', participantId: 'p_maria' });
  });

  it('says so when the other half is full, and shows a refusal', async () => {
    const full: OpenGameDto = {
      ...SIDED,
      sides: { A: { taken: 2, free: 0, open: 0 }, B: SIDED.sides!.B },
    };
    const { unmount } = mount(<GameCard game={full} signInHref="/login" />);
    expect(screen.queryByRole('button', { name: sd.switch })).toBeNull();
    expect(screen.getByText(sd.switchFull)).toBeInTheDocument();
    unmount();

    installFakeFetch(() => fail(409, 'SIDE_FULL'));
    mount(<GameCard game={SIDED} signInHref="/login" />);
    fireEvent.click(screen.getByRole('button', { name: sd.switch }));
    expect(await screen.findByText(g.error.SIDE_FULL)).toBeInTheDocument();
  });

  it('the booker moves a player from a small menu', async () => {
    const booker: OpenGameDto = {
      ...SIDED,
      players: [
        seat({ isBooker: true, isYou: true, side: 'A' }),
        seat({ firstName: 'Мария', side: 'B', participantId: 'p_maria' }),
      ],
      viewer: { ...SIDED.viewer!, isBooker: true },
    };
    const calls = installFakeFetch(() => ok(booker));
    mount(<GameCard game={booker} signInHref="/login" />);

    fireEvent.click(screen.getByRole('button', { name: sd.menu.replace('{name}', 'Мария') }));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: sd.moveTo.replace('{letter}', sd.letterA) }),
    );
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
      side: 'A',
      participantId: 'p_maria',
    });
  });

  it('the booker swaps two players once the other half is full', async () => {
    const full: OpenGameDto = {
      ...SIDED,
      spotsLeft: 0,
      sides: { A: { taken: 2, free: 0, open: 0 }, B: { taken: 2, free: 0, open: 0 } },
      players: [
        seat({ isBooker: true, isYou: true, side: 'A' }),
        seat({ firstName: 'Петър', side: 'A', participantId: 'p_petar' }),
        seat({ firstName: 'Мария', side: 'B', participantId: 'p_maria' }),
        seat({ firstName: 'Елена', side: 'B', participantId: 'p_elena' }),
      ],
      viewer: { ...SIDED.viewer!, isBooker: true },
    };
    const calls = installFakeFetch(() => ok(full));
    mount(<GameCard game={full} signInHref="/login" />);

    fireEvent.click(screen.getByRole('button', { name: sd.menu.replace('{name}', 'Мария') }));
    // No «Премести»: a full half takes nobody; a swap with each player there.
    expect(screen.queryByTestId('game-side-move')).toBeNull();
    expect(
      await screen.findByRole('menuitem', { name: sd.swapWith.replace('{name}', 'Петър') }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: sd.swapWithMe }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
      side: 'A',
      participantId: 'p_maria',
      swapWith: null,
    });
  });

  it('an odd game says the last place goes to either half', () => {
    installFakeFetch(() => ok(SIDED));
    // A game of 5 with 2 on each half: one place, on either.
    mount(
      <GameCard
        game={{
          ...SIDED,
          spotsLeft: 1,
          sides: { A: { taken: 2, free: 1, open: 1 }, B: { taken: 2, free: 1, open: 1 } },
        }}
        signInHref="/login"
      />,
    );
    expect(screen.getByTestId('game-sides-either')).toHaveTextContent('1');
    expect(within(halfOf('A')).queryByText(/свободн/)).toBeNull();
  });

  it('the ask offers the halves with room, a full one not at all', async () => {
    const calls = installFakeFetch(() => ok(GAME));
    const asking: OpenGameDto = {
      ...GAME,
      sides: { A: { taken: 2, free: 0, open: 0 }, B: { taken: 0, free: 2, open: 2 } },
    };
    mount(<GameCard game={asking} signInHref="/login" onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: g.card.ask }));
    const sides = await screen.findByTestId('ask-sides');
    const a = within(sides).getByRole('radio', { name: /А/ });
    const b = within(sides).getByRole('radio', { name: /Б/ });
    expect(a).toBeDisabled();
    // The one with more room is picked first.
    expect(b).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: g.ask.submit }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ side: 'B' });
  });

  it('nothing about sides on a game without them', () => {
    installFakeFetch(() => ok(GAME));
    mount(
      <GameCard
        game={{ ...GAME, players: [seat({ isBooker: true, side: null })] }}
        signInHref="/login"
      />,
    );
    expect(screen.queryByTestId('game-sides')).toBeNull();
  });
});

describe('reporting a game’s note (#526)', () => {
  const r = messages.messaging.report;

  it('a signed-in player reports the note: a reason, their words, to the game’s own route', async () => {
    const calls = installFakeFetch(() => ok({ reported: true }));
    mount(<GameCard game={GAME} signInHref="/login" />);

    fireEvent.click(screen.getByTestId('game-report-note'));
    const dialog = await screen.findByRole('dialog', { name: r.titleNote });
    fireEvent.click(within(dialog).getByLabelText(r.reason.abuse));
    fireEvent.change(within(dialog).getByLabelText(r.detailsLabel), {
      target: { value: 'обижда начинаещите' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: r.submit }));

    expect(await screen.findByText(r.sent)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/v1/games/g1/report');
    expect(post.body).toEqual({ reason: 'abuse', details: 'обижда начинаещите' });
  });

  it('without words, only the reason is sent', async () => {
    const calls = installFakeFetch(() => ok({ reported: true }));
    mount(<GameCard game={GAME} signInHref="/login" />);
    fireEvent.click(screen.getByTestId('game-report-note'));
    const dialog = await screen.findByRole('dialog', { name: r.titleNote });
    fireEvent.click(within(dialog).getByLabelText(r.reason.spam));
    fireEvent.click(within(dialog).getByRole('button', { name: r.submit }));
    await screen.findByText(r.sent);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ reason: 'spam' });
  });

  it('a refusal says the report was not sent', async () => {
    installFakeFetch(() => fail(429, 'RATE_LIMITED'));
    mount(<GameCard game={GAME} signInHref="/login" />);
    fireEvent.click(screen.getByTestId('game-report-note'));
    const dialog = await screen.findByRole('dialog', { name: r.titleNote });
    fireEvent.click(within(dialog).getByLabelText(r.reason.other));
    fireEvent.click(within(dialog).getByRole('button', { name: r.submit }));
    expect(await screen.findByText(r.failed)).toBeInTheDocument();
  });

  it('is not offered to a visitor, to the booker, or on a game with no note', () => {
    const offered = () => screen.queryByTestId('game-report-note');

    const visitor = mount(<GameCard game={{ ...GAME, viewer: null }} signInHref="/login" />);
    expect(offered()).toBeNull();
    visitor.unmount();

    const booker = mount(
      <GameCard
        game={{ ...GAME, viewer: { ...GAME.viewer!, isBooker: true, isPlaying: true } }}
        signInHref="/login"
      />,
    );
    expect(offered()).toBeNull();
    booker.unmount();

    mount(<GameCard game={{ ...GAME, note: null }} signInHref="/login" />);
    expect(offered()).toBeNull();
  });
});

describe('the booker’s requests', () => {
  const VIEW: BookingGameDto = {
    viewerRole: 'BOOKER',
    bookingId: 'b1',
    sport: 'PADEL',
    cutoffAt: '2099-01-01T00:00:00.000Z',
    playersUntil: '2099-01-02T00:00:00.000Z',
    closedReason: null,
    canAddPlayers: true,
    canOpen: true,
    maxSpots: 2,
    game: {
      id: 'g1',
      open: true,
      closedAt: null,
      spotsLeft: 2,
      accepted: 0,
      levelMin: null,
      levelMax: null,
      note: null,
      hasSides: false,
    },
    requests: [
      {
        id: 'r1',
        status: 'PENDING',
        note: 'Играя от 5 години',
        askedAt: '2026-10-13T10:00:00.000Z',
        decidedAt: null,
        participantId: null,
        player: {
          userId: 'u2',
          name: 'Мария Георгиева',
          avatarUrl: null,
          sports: [{ sport: 'PADEL', level: 4, rating: null }],
          deleted: false,
        },
      },
    ],
    myRequest: null,
    chatId: null,
  };

  it('shows each request with the asker’s card, and accepts one', async () => {
    const accepted: BookingGameDto = {
      ...VIEW,
      game: { ...VIEW.game!, accepted: 1, spotsLeft: 1 },
      requests: [{ ...VIEW.requests[0]!, status: 'ACCEPTED', participantId: 'p1' }],
      chatId: 'c1',
    };
    const calls = installFakeFetch(() => ok(accepted));
    mount(<BookingGame bookingId="b1" seed={VIEW} />);

    expect(screen.getByText('Мария Георгиева')).toBeInTheDocument();
    expect(screen.getByText('„Играя от 5 години“')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: mg.acceptLabel.replace('{name}', 'Мария Георгиева') }),
    );

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.url).toBe(
        '/api/v1/me/bookings/b1/game/requests/r1/accept',
      ),
    );
    expect(await screen.findByTestId('booking-game-chat')).toHaveAttribute('href', '/messages/c1');
  });

  it('offers «Търся играчи» on a booking that has no game yet', () => {
    installFakeFetch(() => ok({ ...VIEW, game: null, requests: [] }));
    mount(<BookingGame bookingId="b1" seed={{ ...VIEW, game: null, requests: [] }} />);
    expect(screen.getByRole('button', { name: mg.open })).toBeInTheDocument();
  });
});
