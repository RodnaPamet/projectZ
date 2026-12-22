import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';

import { VenueBooking, type Viewer } from '@/app/(public)/venues/[slug]/VenueBooking';
import type { InitialPick } from '@/app/(public)/venues/[slug]/booking-days';
import type { AvailabilityDto } from '@/app/api/v1/_lib/dto';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { messages, withIntl } from '../helpers/intl';
import { labelInNameViolations } from '../helpers/label-in-name';
import {
  fail,
  installFakeFetch,
  ok,
  tick,
  type FakeAnswer,
  type FakeCall,
} from '../unit/data/fake-v1';

/**
 * The venue page's slot picker and confirmation sheet (#355), against the REAL
 * Bulgarian catalogue and a fake v1: what a player sees for each answer the
 * booking route can give.
 */

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
}));

const v = messages.venue;
const s = messages.venue.sheet;

// 2036-07-16, Sofia is UTC+3: 09:00 local = 06:00Z.
const AT = (h: number) => `2036-07-16T${String(h - 3).padStart(2, '0')}:00:00Z`;
const DAYS = Array.from({ length: 14 }, (_, i) =>
  new Date(Date.UTC(2036, 6, 16 + i)).toISOString().slice(0, 10),
);

const slot = (h: number, durations: number[]) => ({
  startTs: AT(h),
  endTs: AT(h + 1),
  priceCents: 2400,
  available: true,
  durations: durations.map((m) => ({
    minutes: m,
    endTs: AT(h + m / 60),
    priceCents: 2400 * (m / 60),
  })),
});

const availability = (overrides: Partial<AvailabilityDto> = {}): AvailabilityDto => ({
  venueId: 'v1',
  venueName: 'Алфа Кортове',
  timezone: 'Europe/Sofia',
  from: '2036-07-15T21:00:00Z',
  to: '2036-07-16T21:00:00Z',
  resources: [
    {
      resourceId: 'c1',
      name: 'Корт 1',
      sport: 'PADEL',
      resourceType: 'COURT',
      currency: 'EUR',
      minBookingMinutes: 60,
      maxBookingMinutes: 120,
      slotStepMinutes: 60,
      slots: [
        slot(9, [60, 120]),
        { ...slot(10, []), available: false, blockedReason: 'booked', durations: undefined },
        slot(18, [60, 120]),
      ],
    },
  ],
  ...overrides,
});

const NO_PICK: InitialPick = {
  day: DAYS[0]!,
  court: null,
  start: null,
  minutes: null,
  confirm: false,
};

function mount({
  viewer = 'player',
  pick = NO_PICK,
  renderedAt = '2036-07-15T12:00:00Z',
  cutoffHours = 24,
  seedAvailability = availability(),
}: {
  viewer?: Viewer;
  pick?: InitialPick;
  renderedAt?: string;
  cutoffHours?: number;
  seedAvailability?: AvailabilityDto;
} = {}) {
  const ui = (
    <VenueBooking
      venue={{
        id: 'v1',
        name: 'Алфа Кортове',
        publicSlug: 'alfa',
        clubSlug: 'alpha-club',
        timezone: 'Europe/Sofia',
        cancellationCutoffHours: cutoffHours,
      }}
      days={DAYS}
      seed={{ day: DAYS[0]!, availability: seedAvailability }}
      initialPick={pick}
      renderedAt={renderedAt}
      viewer={viewer}
    />
  );
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <TooltipProvider>
            {viewer === 'signed-out' ? ui : <ViewerScope viewerId="u1">{ui}</ViewerScope>}
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
    ),
  );
}

/** A fake v1: availability always answers; the booking POST answers `booking()`. */
function api(
  booking: () => FakeAnswer | Promise<FakeAnswer>,
  answer: AvailabilityDto = availability(),
) {
  return installFakeFetch((call) => {
    // The funnel beacon (#371) answers 204 and is never the booking.
    if (isBeacon(call)) return { status: 204 };
    if (call.method === 'POST') return booking();
    return ok(answer);
  });
}

const isBeacon = (c: FakeCall) => c.url.endsWith('/usage-events');
const posts = (calls: FakeCall[]) => calls.filter((c) => c.method === 'POST' && !isBeacon(c));
const beacons = (calls: FakeCall[]) => calls.filter(isBeacon);

const pickNine = () => fireEvent.click(screen.getByRole('button', { name: /^09:00/ }));
const openSheet = async () => {
  pickNine();
  fireEvent.click(screen.getByRole('button', { name: v.book }));
  return screen.findByRole('dialog');
};
const confirmIn = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: s.confirm }));

beforeEach(() => {
  push.mockReset();
  __resetSessionExpiryForTests();
  __resetViewerForTests();
  window.history.replaceState(null, '', '/venues/alfa');
});

describe('the slot picker', () => {
  it('offers the 14 club days, and each court’s free times with the server’s price', () => {
    api(() => ok({}));
    mount();

    const days = screen.getByRole('radiogroup', { name: v.day.label });
    expect(within(days).getAllByRole('radio')).toHaveLength(14);
    expect(within(days).getByRole('radio', { name: v.day.today })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(days).getByRole('radio', { name: v.day.tomorrow })).toBeInTheDocument();

    const times = screen.getByRole('group', { name: 'Часове, Корт 1' });
    // 10:00 is taken, so it is not offered as a button (the grid labels it
    // «Заето»). The cell's name is its time and price, read as one.
    expect(
      within(times)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([expect.stringMatching(/^09:00 · 24\s€$/), expect.stringMatching(/^18:00 · 24\s€$/)]);
  });

  it('names each time by what it shows, in the order it shows it (WCAG 2.5.3, #727)', async () => {
    api(() => ok({}));
    mount();

    const times = screen.getByRole('group', { name: 'Часове, Корт 1' });
    for (const button of within(times).getAllByRole('button')) {
      // "09:00 24 €" on screen: two words, not the one run "09:0024 €" that
      // two bare spans make and that no label contains.
      const shown = button.textContent!;
      expect(shown).toMatch(/^\d\d:\d\d \d+\s€$/);
      expect(button.getAttribute('aria-label')!.replace(' · ', ' ')).toBe(shown);
    }
    expect(await labelInNameViolations(times)).toEqual([]);
  });

  it('offers the court’s lengths, each start priced for the length chosen', () => {
    api(() => ok({}));
    mount();

    fireEvent.click(screen.getByRole('radio', { name: '120 мин' }));
    expect(screen.getByRole('button', { name: /^09:00/ }).textContent).toMatch(/48\s€$/);
  });

  it('does not offer a time that has already started', () => {
    api(() => ok({}));
    mount({ renderedAt: '2036-07-16T06:30:00Z' }); // 09:30 at the club
    expect(screen.queryByRole('button', { name: /^09:00/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^18:00/ })).toBeInTheDocument();
  });

  it('keeps the pick in the URL, so a reload keeps it', () => {
    api(() => ok({}));
    mount();
    pickNine();
    expect(window.location.search).toBe(
      `?day=${DAYS[0]}&court=c1&start=${encodeURIComponent(AT(9))}&min=60`,
    );
  });
});

describe('signed out', () => {
  it('Резервирай goes to sign-in, and back to this slot with the sheet open', () => {
    api(() => ok({}));
    mount({ viewer: 'signed-out' });
    pickNine();
    expect(screen.getByText(v.signInHint)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: v.book }));

    const next = `/venues/alfa?day=${DAYS[0]}&court=c1&start=${encodeURIComponent(AT(9))}&min=60&confirm=1`;
    expect(push).toHaveBeenCalledWith(`/login?next=${encodeURIComponent(next)}`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('coming back from sign-in opens the sheet on the slot picked', async () => {
    api(() => ok({}));
    mount({ pick: { day: DAYS[0]!, court: 'c1', start: AT(18), minutes: 120, confirm: true } });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('18:00–20:00')).toBeInTheDocument();
    expect(within(dialog).getByText('48,00 €')).toBeInTheDocument();
  });
});

describe('an account that has not chosen player or coach yet (#416)', () => {
  it('Резервирай goes to that question, and back to this slot with the sheet open', () => {
    api(() => ok({}));
    mount({ viewer: 'undecided' });
    pickNine();
    // Signed in: no "sign in to book" hint, and no sheet that could only refuse.
    expect(screen.queryByText(v.signInHint)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: v.book }));

    const next = `/venues/alfa?day=${DAYS[0]}&court=c1&start=${encodeURIComponent(AT(9))}&min=60&confirm=1`;
    expect(push).toHaveBeenCalledWith(`/start/kind?next=${encodeURIComponent(next)}`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('a player with no confirmed phone number, once the rule is on (#500)', () => {
  it('Резервирай goes to the phone step, and back to this slot with the sheet open', () => {
    api(() => ok({}));
    mount({ viewer: 'no-phone' });
    pickNine();
    fireEvent.click(screen.getByRole('button', { name: v.book }));

    const next = `/venues/alfa?day=${DAYS[0]}&court=c1&start=${encodeURIComponent(AT(9))}&min=60&confirm=1`;
    expect(push).toHaveBeenCalledWith(`/start/phone?next=${encodeURIComponent(next)}`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('a club account', () => {
  it('sees why it cannot book, and the button is off', () => {
    api(() => ok({}));
    mount({ viewer: 'club' });
    pickNine();
    expect(screen.getByText(v.clubAccount)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: v.book })).toBeDisabled();
  });
});

describe('the confirmation sheet', () => {
  it('shows court, date, time, length, price, paid at the club, and the cancel deadline', async () => {
    api(() => ok({}));
    mount({ renderedAt: '2036-07-14T12:00:00Z' }); // two days ahead: well before the cutoff
    const dialog = await openSheet();

    expect(within(dialog).getByText('Корт 1')).toBeInTheDocument();
    expect(within(dialog).getByText('09:00–10:00')).toBeInTheDocument();
    expect(within(dialog).getByText('60 мин')).toBeInTheDocument();
    expect(within(dialog).getByText('24,00 €')).toBeInTheDocument();
    expect(within(dialog).getByText(s.payAtClub)).toBeInTheDocument();
    expect(within(dialog).getByText(s.cancelUntilTitle)).toBeInTheDocument();
    // 24 h before 09:00 on the 16th, at the club.
    expect(within(dialog).getByText(/до вторник, 15 юли.*09:00/)).toBeInTheDocument();
  });

  it('names a karting track a "Писта", not a "Корт" (P51)', async () => {
    const court = availability().resources[0]!;
    const track = availability({
      resources: [
        { ...court, resourceId: 'k1', name: 'Писта 1', sport: 'KARTING', resourceType: 'TRACK' },
      ],
    });
    api(() => ok({}), track);
    mount({ renderedAt: '2036-07-14T12:00:00Z', seedAvailability: track });
    const dialog = await openSheet();

    expect(s.track.court).toBe('Писта');
    expect(within(dialog).getByText(s.track.court)).toBeInTheDocument();
    expect(within(dialog).getByText('Писта 1')).toBeInTheDocument();
    expect(within(dialog).queryByText(s.court)).toBeNull();
  });

  it('says plainly when the slot is inside the club’s cutoff', async () => {
    api(() => ok({}));
    mount({ renderedAt: '2036-07-16T03:00:00Z' }); // 06:00 at the club, 3 h before
    const dialog = await openSheet();
    expect(within(dialog).getByText(s.noOnlineCancelTitle)).toBeInTheDocument();
    expect(within(dialog).getByText(/до 24 часа преди началото/)).toBeInTheDocument();
  });

  it('confirms with one POST carrying an Idempotency-Key, then lands in Резервации', async () => {
    const calls = api(() => ok({ id: 'b1', status: 'CONFIRMED' }, 201));
    mount();
    const dialog = await openSheet();

    confirmIn(dialog);
    // A second tap while the first is in flight sends nothing.
    confirmIn(dialog);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/me/bookings'));
    const sent = posts(calls);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('/api/v1/t/alpha-club/bookings');
    expect(sent[0]!.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent[0]!.headers['x-playerz-viewer']).toBe('u1');
    expect(sent[0]!.body).toEqual({ resourceId: 'c1', startTs: AT(9), endTs: AT(10) });
  });

  it('counts "time picked" and "confirmation opened" (#371) with a beacon that carries nobody', async () => {
    const calls = api(() => ok({ id: 'b1', status: 'CONFIRMED' }, 201));
    mount();
    await openSheet();
    await waitFor(() => expect(beacons(calls)).toHaveLength(2));

    expect(beacons(calls).map((c) => [c.method, c.url, c.body])).toEqual([
      ['POST', '/api/v1/venues/v1/usage-events', { event: 'SLOT_PICKED' }],
      ['POST', '/api/v1/venues/v1/usage-events', { event: 'SHEET_OPENED' }],
    ]);
    for (const c of beacons(calls)) {
      // Not the data layer's request: no viewer, no idempotency key, no session.
      expect(Object.keys(c.headers)).toEqual(['content-type']);
    }
    const init = (globalThis.fetch as jest.Mock).mock.calls.find(([u]) =>
      String(u).endsWith('/usage-events'),
    )![1] as RequestInit;
    expect(init.credentials).toBe('omit');
    expect(init.keepalive).toBe(true);
  });

  it('after a dropped connection, confirming again re-sends the SAME key', async () => {
    let n = 0;
    const calls = api(() => {
      n += 1;
      if (n === 1) throw new TypeError('Failed to fetch');
      return ok({ id: 'b1', status: 'CONFIRMED' }, 200);
    });
    mount();
    const dialog = await openSheet();

    confirmIn(dialog);
    expect(await within(dialog).findByText(s.error.failedTitle)).toBeInTheDocument();
    confirmIn(dialog);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/me/bookings'));
    const [first, second] = posts(calls);
    expect(second!.headers['idempotency-key']).toBe(first!.headers['idempotency-key']);
  });

  it('409 SLOT_TAKEN: says so, refreshes the day, and offers another pick', async () => {
    const calls = api(() => fail(409, 'SLOT_TAKEN'));
    mount();
    const dialog = await openSheet();
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(0));
    const readsBefore = calls.filter((c) => c.method === 'GET').length;

    confirmIn(dialog);
    expect(await within(dialog).findByText(s.error.slotTakenTitle)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: s.confirm })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(readsBefore),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: s.pickAnother }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: v.book })).toBeDisabled();
  });

  it('403 NO_SHOW_BLOCKED: the server’s own words, and no confirm', async () => {
    const said = 'Не можете да резервирате онлайн в този клуб: имате 3 неявявания.';
    api(() => fail(403, 'NO_SHOW_BLOCKED', said));
    mount();
    const dialog = await openSheet();

    confirmIn(dialog);
    expect(await within(dialog).findByText(said)).toBeInTheDocument();
    expect(within(dialog).getByText(s.error.noShowBlockedTitle)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: s.confirm })).not.toBeInTheDocument();
  });

  it('409 BOOKING_LIMIT_REACHED (#380): how many, and the cap, in Bulgarian', async () => {
    api(() => ({
      status: 409,
      body: {
        error: {
          code: 'BOOKING_LIMIT_REACHED',
          message: 'limit',
          details: { limit: 3, upcoming: 3 },
        },
      },
    }));
    mount();
    const dialog = await openSheet();

    confirmIn(dialog);
    expect(
      await within(dialog).findByText(
        'Имате 3 предстоящи резервации в този клуб (максимум 3). Отменете някоя, за да резервирате нова.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: s.confirm })).not.toBeInTheDocument();
  });

  it('401: the session ended — sign in and come back to this slot', async () => {
    api(() => fail(401, 'UNAUTHORIZED', 'Authentication required'));
    mount();
    const dialog = await openSheet();

    confirmIn(dialog);
    const link = await within(dialog).findByRole('link', { name: s.signIn });
    expect(link.getAttribute('href')).toBe(
      `/login?next=${encodeURIComponent(
        `/venues/alfa?day=${DAYS[0]}&court=c1&start=${encodeURIComponent(AT(9))}&min=60&confirm=1`,
      )}`,
    );
  });
});

describe('another day', () => {
  it('reads it from the v1 availability endpoint, by the club’s calendar date', async () => {
    const calls = api(() => ok({}));
    mount();
    await act(tick);

    fireEvent.click(screen.getByRole('radio', { name: v.day.tomorrow }));
    await waitFor(() =>
      expect(calls.map((c) => c.url)).toContain(`/api/v1/venues/v1/availability?date=${DAYS[1]}`),
    );
  });
});
