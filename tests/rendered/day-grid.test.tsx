import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { DayGrid, type DayBooking } from '@/app/(app)/t/[slug]/admin/calendar/DayGrid';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { DiaryDay } from '@/app/(app)/t/[slug]/admin/calendar/diary-day';

import { messages as bg, withIntl } from '../helpers/intl';
import { labelInNameViolations } from '../helpers/label-in-name';
import { fail, installFakeFetch, ok } from '../unit/data/fake-v1';

/**
 * THE DIARY ON THE PRIMITIVES (T26).
 *
 * What a reader cannot see from the markup alone:
 *
 *   - the day links are still anchors to `?day=` (the perf harness and a
 *     middle-click both need that), dressed as Still Surface buttons;
 *   - every court is a Card the screen reader can name, so "Корт 2" is a
 *     landmark rather than a column of anonymous divs;
 *   - a refusal is an InlineNotice (role=alert) that can be dismissed;
 *   - focus goes somewhere on purpose: back to the day link after a day
 *     change (the grid remounts), and to the day's heading after a no-show
 *     whose block has left the grid.
 *
 * The stale-day refresh is tests/rendered/diary-fresh-day.test.tsx; the
 * server's day is tests/integration/admin-diary-day.test.ts.
 */

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: jest.fn(),
    push: (...args: unknown[]) => push(...args),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
}));

const markNoShowAction = jest.fn();
const markPlayerNoShowAction = jest.fn();
jest.mock('@/app/(app)/t/[slug]/admin/calendar/actions', () => ({
  markNoShowAction: (...args: unknown[]) => markNoShowAction(...args),
  markPlayerNoShowAction: (...args: unknown[]) => markPlayerNoShowAction(...args),
  refreshDiaryDayAction: jest.fn(() => new Promise(() => {})),
}));

const c = bg.admin.calendar;

const booking = (over: Partial<DayBooking> = {}): DayBooking => ({
  id: 'b1',
  resourceId: 'r1',
  startLabel: '18:00',
  endLabel: '19:00',
  startOffsetMinutes: 600,
  durationMinutes: 60,
  status: 'CONFIRMED',
  who: 'Иван',
  priceLabel: '24,00 €',
  expiresLabel: null,
  canMarkNoShow: true,
  desk: false,
  bookerPhone: null,
  seriesId: null,
  lessonCoach: null,
  lessonCancellable: false,
  players: [],
  ...over,
});

/** What a court carries for the desk (#364). */
const DESK = { noun: 'court' as const, durations: [60, 120], slotStepMinutes: 60, bookable: true };

let stamp = Date.now();
const dayOf = (over: Partial<DiaryDay> = {}): DiaryDay => ({
  isoDay: '2026-09-29',
  prevDay: '2026-09-28',
  nextDay: '2026-09-30',
  isToday: false,
  dayLabel: 'вторник, 29 септември 2026 г.',
  courts: [
    { id: 'r1', name: 'Корт 1', venueName: null, ...DESK },
    { id: 'r2', name: 'Корт 2', venueName: null, ...DESK },
  ],
  bookings: [booking()],
  firstHour: 8,
  lastHour: 22,
  // Fresh, so the stale-day refresh never fires here.
  renderedAt: ++stamp,
  ...over,
});

/** Each test is its own club: the grid keeps module state per club, as in the app. */
let n = 0;
const nextClub = () => `club-${++n}`;

const grid = (slug: string, day: DiaryDay, requestedDay: string | null = day.isoDay) =>
  render(withIntl(<DayGrid slug={slug} requestedDay={requestedDay} day={day} />));

beforeEach(() => {
  markNoShowAction.mockReset();
  push.mockReset();
});

describe('DayGrid on the primitives', () => {
  it('day links are anchors to ?day=, dressed as buttons; "today" only off today', () => {
    const slug = nextClub();
    const { unmount } = grid(slug, dayOf());

    const prev = screen.getByRole('link', { name: c.nav.previous });
    const next = screen.getByRole('link', { name: c.nav.next });
    const today = screen.getByRole('link', { name: c.nav.today });
    expect(prev).toHaveAttribute('href', `/t/${slug}/admin/calendar?day=2026-09-28`);
    expect(next).toHaveAttribute('href', `/t/${slug}/admin/calendar?day=2026-09-30`);
    expect(today).toHaveAttribute('href', `/t/${slug}/admin/calendar`);
    // Still Surface: the pill and the 44 px touch floor come from buttonVariants.
    for (const link of [prev, next, today]) {
      expect(link.className).toMatch(/rounded-full/);
      expect(link.className).toMatch(/pointer-coarse:min-h-11/);
    }
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'вторник, 29 септември 2026 г.',
    );
    unmount();

    grid(nextClub(), dayOf({ isToday: true }), null);
    expect(screen.queryByRole('link', { name: c.nav.today })).toBeNull();
  });

  it('each court is a Card named by its heading, inside the perf marker', () => {
    const { container } = grid(nextClub(), dayOf());

    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Корт 1' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Корт 2' })).toBeInTheDocument();
    expect(container.querySelector('[data-perf-ready]')).toHaveTextContent('Корт 1');
    // The booking sits on its own court's card.
    expect(
      within(screen.getByRole('region', { name: 'Корт 1' })).getByRole('button', {
        name: /^Иван (.+ )?18:00–19:00/,
      }),
    ).toBeInTheDocument();
  });

  it('a lesson says who teaches it on its block; a plain booking says nothing of a coach', () => {
    const { container } = grid(
      nextClub(),
      dayOf({
        bookings: [
          booking({ id: 'l1', lessonCoach: 'Мария Иванова', priceLabel: '64,00 €' }),
          booking({ id: 'p1', startLabel: '19:00', endLabel: '20:00', startOffsetMinutes: 660 }),
        ],
      }),
    );
    const marks = container.querySelectorAll('[data-booking-lesson]');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveTextContent('урок с Мария Иванова');
    // On the lesson's own block, with the whole amount the desk collects.
    const block = marks[0]!.closest('[data-booking-status]')!;
    expect(block).toHaveTextContent('Иван');
    expect(block).toHaveTextContent('64,00 €');
  });

  describe('a lesson still ahead (#549): the desk opens it, sees who teaches, and can cancel it', () => {
    const lessonDay = () =>
      dayOf({
        bookings: [
          booking({
            id: 'l1',
            lessonCoach: 'Мария Иванова',
            lessonCancellable: true,
            canMarkNoShow: false,
            priceLabel: '64,00 €',
          }),
        ],
      });
    const p = c.players;
    const openLesson = async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ }));
      return (await screen.findByRole('dialog')) as HTMLElement;
    };

    it('the sheet names the coach; cancelling asks first, in place, and «Назад» sends nothing', async () => {
      const calls = installFakeFetch(() => ok({ bookingId: 'l1' }));
      grid(nextClub(), lessonDay());
      const sheet = await openLesson();
      expect(sheet.querySelector('[data-diary-lesson]')).toHaveTextContent('Урок с Мария Иванова');

      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.button }));
      expect(within(sheet).getByText(p.cancelLesson.title)).toBeVisible();
      expect(within(sheet).getByText(p.cancelLesson.description)).toBeVisible();
      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.no }));
      expect(within(sheet).getByRole('button', { name: p.cancelLesson.button })).toBeVisible();
      expect(calls).toEqual([]);
    });

    it('confirmed: one cancel is sent for that booking, as the club’s, and the sheet closes', async () => {
      const slug = nextClub();
      const calls = installFakeFetch(() => ok({ bookingId: 'l1' }));
      grid(slug, lessonDay());
      const sheet = await openLesson();
      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.button }));
      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.yes }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(calls.map((x) => [x.method, x.url])).toEqual([
        ['POST', `/api/v1/t/${slug}/bookings/l1/cancel`],
      ]);
    });

    it('a cancel that failed is said, and the sheet stays for another try', async () => {
      installFakeFetch(() => fail(500, 'INTERNAL'));
      grid(nextClub(), lessonDay());
      const sheet = await openLesson();
      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.button }));
      fireEvent.click(within(sheet).getByRole('button', { name: p.cancelLesson.yes }));
      expect(await within(sheet).findByText(p.cancelLesson.failed)).toBeVisible();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('once it has started there is no cancel: what is left is whether the player came', async () => {
      installFakeFetch(() => ok({}));
      grid(
        nextClub(),
        dayOf({
          bookings: [booking({ id: 'l1', lessonCoach: 'Мария Иванова', lessonCancellable: false })],
        }),
      );
      const sheet = await openLesson();
      expect(within(sheet).queryByRole('button', { name: p.cancelLesson.button })).toBeNull();
      expect(within(sheet).getByRole('button', { name: p.markBooking })).toBeVisible();
    });
  });

  it('the legend and a pending block’s expiry are StatusBadges; the timezone badge stays', () => {
    const { container } = grid(
      nextClub(),
      dayOf({
        bookings: [
          booking({ id: 'p1', status: 'PENDING', expiresLabel: '17:45', canMarkNoShow: false }),
        ],
      }),
    );

    expect(screen.getByText(c.legend.confirmed)).toHaveClass(
      'bg-bg-success',
      'text-content-success',
    );
    expect(screen.getByText(c.legend.pending)).toHaveClass('border-dashed', 'border-border-strong');
    expect(screen.getByText(c.expiresAt.replace('{time}', '17:45'))).toHaveClass('rounded-full');
    expect(screen.getByText(c.tz.badge)).toHaveClass('rounded-full');
    // A pending block is not a control.
    expect(container.querySelector('[data-booking-status="PENDING"]')?.tagName).toBe('DIV');
  });

  it('a refusal is a dismissable InlineNotice, and the block stays', async () => {
    markNoShowAction.mockResolvedValue({ ok: false, error: 'REVIEWED' });
    grid(nextClub(), dayOf());

    fireEvent.click(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ }));
    const dialog = await screen.findByRole('dialog', { name: c.noShow.confirmTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: c.noShow.confirm }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(c.noShow.error.REVIEWED);
    expect(markNoShowAction).toHaveBeenCalledWith(expect.any(String), 'b1');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ })).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: bg.common.ui.dismiss }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('after a no-show, focus goes to the day heading once the block has left', async () => {
    markNoShowAction.mockResolvedValue({ ok: true });
    const slug = nextClub();
    const day = dayOf();
    const { rerender } = grid(slug, day);

    fireEvent.click(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ }));
    const dialog = await screen.findByRole('dialog', { name: c.noShow.confirmTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: c.noShow.confirm }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // The revalidated payload: the booking is a NO_SHOW now, not a diary status.
    rerender(
      withIntl(
        <DayGrid
          slug={slug}
          requestedDay={day.isoDay}
          day={{ ...day, bookings: [], renderedAt: ++stamp }}
        />,
      ),
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveFocus());
  });

  it('a day change puts focus back on the link that was followed', async () => {
    const slug = nextClub();
    const { unmount } = grid(slug, dayOf());
    // The grid remounts on a ?day= change (a new page segment), so the
    // clicked link is gone. Following it records which one it was.
    fireEvent.click(screen.getByRole('link', { name: c.nav.next }));
    unmount();

    grid(
      slug,
      dayOf({ isoDay: '2026-09-30', prevDay: '2026-09-29', nextDay: '2026-10-01' }),
      '2026-09-30',
    );
    await act(async () => {});
    const next = screen.getByRole('link', { name: c.nav.next });
    expect(next).toHaveAttribute('href', `/t/${slug}/admin/calendar?day=2026-10-01`);
    expect(next).toHaveFocus();
  });

  it('"today" lands focus on the heading, where no "today" link is drawn', async () => {
    const slug = nextClub();
    const { unmount } = grid(slug, dayOf());
    fireEvent.click(screen.getByRole('link', { name: c.nav.today }));
    unmount();

    grid(slug, dayOf({ isToday: true }), null);
    await act(async () => {});
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
  });

  it('a visit to some other day does not steal focus', async () => {
    const slug = nextClub();
    const { unmount } = grid(slug, dayOf());
    fireEvent.click(screen.getByRole('link', { name: c.nav.next }));
    unmount();

    // Not the day that link pointed at.
    grid(slug, dayOf({ isoDay: '2026-12-01' }), '2026-12-01');
    await act(async () => {});
    expect(document.body).toHaveFocus();
  });
});

describe('getting around the diary (audit C07, C08)', () => {
  it('the date picker jumps to any day, through ?day= (#382)', async () => {
    const slug = nextClub();
    grid(slug, dayOf());

    // The vendored picker's trigger: showing the day, and named starting with
    // it (WCAG 2.5.3, #727), then what it does.
    const trigger = screen.getByRole('button', {
      name: c.nav.pickDayNamed.replace('{day}', '29.09.2026 г.'),
    });
    expect(trigger).toHaveAttribute('data-value', '2026-09-29');
    expect(trigger).toHaveTextContent(/^29\.09\.2026 г\.$/);
    expect(await labelInNameViolations(trigger.parentElement!)).toEqual([]);

    // The calendar opens at the chosen day's month (#585, inflect #3532),
    // September 2026 here, wherever today is: its 15th is on screen.
    const target = '2026-09-15';
    fireEvent.click(trigger);
    const day = await waitFor(() => {
      const cell = document.querySelector(`[data-day="${target}"] button`);
      if (!cell) throw new Error('the chosen month is not shown');
      return cell as HTMLElement;
    });
    fireEvent.click(day);

    expect(push).toHaveBeenCalledWith(`/t/${slug}/admin/calendar?day=${target}`);
  });

  it('says nothing about scrolling while every court fits', () => {
    grid(nextClub(), dayOf());
    expect(screen.queryByRole('group', { name: c.scroll.jumpTo })).toBeNull();
  });

  describe('when the courts do not fit', () => {
    // jsdom lays nothing out, so the scroller's geometry is given: 664 px of
    // courts in a 361 px box, measured at 393 px in the audit.
    const proto = HTMLElement.prototype;
    const saved = {
      scrollWidth: Object.getOwnPropertyDescriptor(proto, 'scrollWidth'),
      clientWidth: Object.getOwnPropertyDescriptor(proto, 'clientWidth'),
    };
    const scrollTo = jest.fn();

    beforeAll(() => {
      Object.defineProperty(proto, 'scrollWidth', { configurable: true, get: () => 664 });
      Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 361 });
      proto.scrollTo = scrollTo as unknown as typeof proto.scrollTo;
    });
    afterAll(() => {
      for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(proto, k, d);
    });

    const four = () =>
      dayOf({
        courts: ['1', '2', '3', '4'].map((i) => ({
          id: `r${i}`,
          name: `Корт ${i}`,
          venueName: null,
          ...DESK,
        })),
      });

    it('says how many courts there are, and fades the edge with courts behind it', () => {
      const { container } = grid(nextClub(), four());

      expect(screen.getByText(c.scroll.hint.replace('{count}', '4'))).toBeInTheDocument();
      expect(container.querySelector('[data-diary-fade="end"]')).not.toBeNull();
      // At the start: nothing is hidden to the left.
      expect(container.querySelector('[data-diary-fade="start"]')).toBeNull();
    });

    it('a chip per court scrolls that court into view', () => {
      grid(nextClub(), four());

      const chips = within(screen.getByRole('group', { name: c.scroll.jumpTo })).getAllByRole(
        'button',
      );
      expect(chips.map((b) => b.textContent)).toEqual(['Корт 1', 'Корт 2', 'Корт 3', 'Корт 4']);
      fireEvent.click(chips[3]!);
      expect(scrollTo).toHaveBeenCalled();
    });

    it('at a karting club the tracks are "писти", and at a mixed one both are named (P51)', () => {
      const tracks = four();
      tracks.courts = tracks.courts.map((court) => ({ ...court, noun: 'track' as const }));
      const { unmount } = grid(nextClub(), tracks);
      expect(
        screen.getByText('4 писти: превъртете настрани или изберете писта.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('group', { name: c.track.scroll.jumpTo })).toBeInTheDocument();
      unmount();

      const mixed = four();
      mixed.courts[3] = { ...mixed.courts[3]!, noun: 'track' };
      grid(nextClub(), mixed);
      expect(
        screen.getByText('4 корта и писти: превъртете настрани или изберете от тях.'),
      ).toBeInTheDocument();
    });
  });
});

describe('the desk in the diary (#364)', () => {
  const d = bg.admin.calendar.desk;

  it('every free hour of a bookable court is a button to book it; an archived court has none', () => {
    const day = dayOf({
      courts: [
        { id: 'r1', name: 'Корт 1', venueName: null, ...DESK },
        { id: 'r2', name: 'Корт 2', venueName: null, ...DESK, bookable: false },
      ],
      bookings: [],
    });
    grid(nextClub(), day);

    const one = within(screen.getByRole('region', { name: 'Корт 1' }));
    const at18 = d.newAt.replace('{court}', 'Корт 1').replace('{time}', '18:00');
    expect(one.getByRole('button', { name: at18 })).toBeInTheDocument();
    const two = within(screen.getByRole('region', { name: 'Корт 2' }));
    expect(two.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('button', { name: d.new })).toBeInTheDocument();
  });

  it('a block that opens something is named by what it shows, then what it does (WCAG 2.5.3, #727)', async () => {
    const { container } = grid(
      nextClub(),
      dayOf({
        bookings: [
          booking({ id: 'n1' }),
          booking({
            id: 'd1',
            desk: true,
            seriesId: 's1',
            canMarkNoShow: false,
            startLabel: '20:00',
            endLabel: '21:00',
            startOffsetMinutes: 720,
          }),
        ],
      }),
    );
    // The parts are words, not one run: "Иван 18:00–19:00 24,00 €".
    const noShow = screen.getByRole('button', {
      name: `Иван 18:00–19:00 24,00 € ${c.noShow.openAction}`,
    });
    expect(noShow).not.toHaveAttribute('aria-label');
    expect(noShow).toHaveTextContent(`Иван 18:00–19:00 24,00 € ${c.noShow.openAction}`);
    const desk = screen.getByRole('button', {
      name: `Иван 20:00–21:00 24,00 € ${d.seriesMark} ${d.openAction}`,
    });
    expect(desk).toHaveAttribute('data-booking-desk');
    expect(await labelInNameViolations(container)).toEqual([]);
  });

  it('a desk booking is drawn in the info tokens, a series week is marked, and it opens its detail', () => {
    grid(
      nextClub(),
      dayOf({ bookings: [booking({ desk: true, seriesId: 's1', canMarkNoShow: false })] }),
    );
    const block = screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ });
    expect(block.className).toMatch(/bg-bg-info/);
    expect(block).toHaveAttribute('data-booking-desk');
    expect(within(block).getByText(d.seriesMark)).toBeInTheDocument();
    expect(screen.getByText(bg.admin.calendar.legend.desk)).toBeInTheDocument();
  });
});

describe('who plays an online booking (#358, #376)', () => {
  const p = bg.admin.calendar.players;

  it('a booking with other players says how many, and lists them with «през Игри»', async () => {
    markPlayerNoShowAction.mockResolvedValue({ ok: true });
    render(
      withIntl(
        <TooltipProvider>
          <DayGrid
            slug={nextClub()}
            requestedDay="2026-09-29"
            day={dayOf({
              bookings: [
                booking({
                  players: [
                    {
                      id: 'p1',
                      name: 'Мария',
                      viaOpenPlay: true,
                      noShow: false,
                      canMarkNoShow: true,
                    },
                    {
                      id: 'p2',
                      name: 'Петър',
                      viaOpenPlay: false,
                      noShow: false,
                      canMarkNoShow: false,
                    },
                  ],
                }),
              ],
            })}
          />
        </TooltipProvider>,
      ),
    );

    const block = screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ });
    expect(within(block).getByText('+2')).toBeInTheDocument();
    fireEvent.click(block);

    const sheet = await screen.findByRole('dialog', { name: 'Иван' });
    expect(within(sheet).getByText('Мария')).toBeInTheDocument();
    expect(within(sheet).getAllByText(p.viaOpenPlay)).toHaveLength(1);
    // Only the open-play joiner can be marked; the booker's own no-show stays.
    expect(sheet.querySelectorAll('[data-diary-player-no-show]')).toHaveLength(1);
    expect(within(sheet).getByRole('button', { name: p.markBooking })).toBeInTheDocument();

    fireEvent.click(
      within(sheet).getByRole('button', { name: p.markLabel.replace('{name}', 'Мария') }),
    );
    const confirm = await screen.findByRole('dialog', {
      name: p.confirmTitle.replace('{name}', 'Мария'),
    });
    fireEvent.click(within(confirm).getByRole('button', { name: p.mark }));
    await waitFor(() =>
      expect(markPlayerNoShowAction).toHaveBeenCalledWith(expect.any(String), 'b1', 'p1'),
    );
  });
});

describe('the booker’s number on an upcoming booking (#500)', () => {
  const p = bg.admin.calendar.players;

  it('a booking with a number to call opens its sheet, and the number is a link that dials it', async () => {
    render(
      withIntl(
        <TooltipProvider>
          <DayGrid
            slug={nextClub()}
            requestedDay="2026-09-29"
            day={dayOf({
              bookings: [booking({ canMarkNoShow: false, bookerPhone: '+359888123456' })],
            })}
          />
        </TooltipProvider>,
      ),
    );
    // No other players on it: the number alone makes the block a button.
    fireEvent.click(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ }));

    const sheet = await screen.findByRole('dialog', { name: 'Иван' });
    const link = within(sheet).getByRole('link', {
      name: p.call.replace('{name}', 'Иван').replace('{phone}', '+359888123456'),
    });
    expect(link).toHaveAttribute('href', 'tel:+359888123456');
    expect(link).toHaveTextContent('+359888123456');
  });

  it('without one, a booking with nobody else on it is not a button at all', () => {
    grid(nextClub(), dayOf({ bookings: [booking({ canMarkNoShow: false })] }));
    expect(screen.queryByRole('button', { name: /^Иван (.+ )?18:00–19:00/ })).toBeNull();
    expect(document.querySelector('[data-diary-booker-phone]')).toBeNull();
  });
});

describe('who plays a desk booking (#513)', () => {
  const p = bg.admin.calendar.players;
  const d = bg.admin.calendar.desk.detail;
  const realFetch = global.fetch;

  beforeEach(() => {
    // The detail's own read stays open: the players come from the diary's day.
    global.fetch = jest.fn(() => new Promise(() => {})) as never;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  const deskDay = (players: DayBooking['players']) =>
    dayOf({ bookings: [booking({ desk: true, canMarkNoShow: false, players })] });

  const open = async (day: DiaryDay) => {
    render(
      withIntl(
        <TooltipProvider>
          <DayGrid slug={nextClub()} requestedDay="2026-09-29" day={day} />
        </TooltipProvider>,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Иван (.+ )?18:00–19:00/ }));
    return screen.findByRole('dialog', { name: d.title });
  };

  it('the desk detail lists the other players, and an open-play joiner can be marked', async () => {
    markPlayerNoShowAction.mockResolvedValue({ ok: true });
    const sheet = await open(
      deskDay([
        { id: 'p1', name: 'Мария', viaOpenPlay: true, noShow: false, canMarkNoShow: true },
        { id: 'p2', name: 'Петър', viaOpenPlay: false, noShow: true, canMarkNoShow: false },
      ]),
    );

    const list = await waitFor(() => {
      const el = sheet.querySelector<HTMLElement>('[data-desk-players]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(list).getByRole('heading', { name: d.players })).toBeInTheDocument();
    expect(list.querySelectorAll('[data-diary-player]')).toHaveLength(2);
    expect(within(list).getAllByText(p.viaOpenPlay)).toHaveLength(1);
    const rows = [...list.querySelectorAll<HTMLElement>('[data-diary-player]')];
    // Мария can still be marked; Петър already is, so his row has no button.
    expect(rows[0]!.querySelector('[data-diary-player-no-show]')).not.toBeNull();
    expect(rows[1]!.querySelector('[data-diary-player-no-show]')).toBeNull();
    expect(within(rows[1]!).getByText(p.noShow)).toBeInTheDocument();
    // The customer is the sheet's header, so the list has no «резервирал» row.
    expect(within(list).queryByText(p.booker)).toBeNull();

    fireEvent.click(
      within(list).getByRole('button', { name: p.markLabel.replace('{name}', 'Мария') }),
    );
    const confirm = await screen.findByRole('dialog', {
      name: p.confirmTitle.replace('{name}', 'Мария'),
    });
    fireEvent.click(within(confirm).getByRole('button', { name: p.mark }));
    await waitFor(() =>
      expect(markPlayerNoShowAction).toHaveBeenCalledWith(expect.any(String), 'b1', 'p1'),
    );
  });

  it('a desk booking with nobody else on it has no players section', async () => {
    const sheet = await open(deskDay([]));
    expect(sheet.querySelector('[data-desk-players]')).toBeNull();
  });
});
