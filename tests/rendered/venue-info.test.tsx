import { render, screen, within } from '@testing-library/react';

import { VenueInfo } from '@/app/(public)/venues/[slug]/VenueInfo';
import type { OpeningDay, VenueAmenity } from '@/lib/venues/facilities';

import { withIntl } from '../helpers/intl';

/**
 * «Работно време» and «Удобства» on the venue page (#667): the week Monday
 * first with today marked in the venue's own time, a day not given shown as
 * closed, and the amenities in the page's language. Nothing at all when the
 * club has given neither.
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

beforeEach(() => {
  locale = 'bg';
});

const WEEK: OpeningDay[] = [
  { dayOfWeek: 1, open: '08:00', close: '22:00' },
  { dayOfWeek: 2, open: '08:00', close: '22:00' },
  { dayOfWeek: 6, open: '09:00', close: '24:00' },
];

// Wednesday 2026-12-23, 23:30 in Sofia (UTC+2) — and already Thursday in UTC+3
// and beyond, so "today" must come from the venue's zone.
const NOW = new Date('2026-12-23T21:30:00Z');

async function renderInfo(hours: OpeningDay[], amenities: VenueAmenity[]) {
  // No async component inside it, so its tree renders as it is.
  const tree = await VenueInfo({ hours, amenities, timezone: 'Europe/Sofia', now: NOW });
  return render(withIntl(tree, locale));
}

const rowOf = (day: string) => screen.getByText(day).closest('[data-day]') as HTMLElement;

describe('the venue page’s hours and amenities (#667)', () => {
  it('lists the week Monday first, each day its hours or «Затворено»', async () => {
    await renderInfo(WEEK, []);
    expect(screen.getByRole('heading', { level: 2, name: 'Работно време' })).toBeInTheDocument();

    const days = [...document.querySelectorAll('[data-day]')].map((el) =>
      el.getAttribute('data-day'),
    );
    expect(days).toEqual(['1', '2', '3', '4', '5', '6', '0']);

    expect(within(rowOf('Понеделник')).getByText('08:00 – 22:00')).toBeInTheDocument();
    expect(within(rowOf('Събота')).getByText('09:00 – 24:00')).toBeInTheDocument();
    expect(within(rowOf('Неделя')).getByText('Затворено')).toBeInTheDocument();
    expect(within(rowOf('Сряда')).getByText('Затворено')).toBeInTheDocument();
  });

  it('marks today at the venue, not in UTC or on the device', async () => {
    await renderInfo(WEEK, []);
    const today = document.querySelector('[aria-current="date"]');
    expect(today).toHaveAttribute('data-day', '3');
    expect(today).toHaveTextContent('днес');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it('names the amenities in the page’s language, without hours when none are given', async () => {
    await renderInfo([], ['PARKING', 'FLOODLIGHTS']);
    expect(screen.getByRole('heading', { level: 2, name: 'Удобства' })).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('Паркинг');
    expect(screen.getByText('Осветление за вечерна игра')).toBeInTheDocument();
    // An empty week is "not given", never "closed every day".
    expect(screen.queryByText('Работно време')).toBeNull();
    expect(screen.queryByText('Затворено')).toBeNull();
  });

  it('and in English', async () => {
    locale = 'en';
    await renderInfo(WEEK, ['CAFE']);
    expect(screen.getByRole('heading', { level: 2, name: 'Opening hours' })).toBeInTheDocument();
    expect(within(rowOf('Monday')).getByText('08:00 – 22:00')).toBeInTheDocument();
    expect(within(rowOf('Sunday')).getByText('Closed')).toBeInTheDocument();
    expect(screen.getByText('Café or bar')).toBeInTheDocument();
  });

  it('renders nothing when the club has given neither', async () => {
    expect(
      await VenueInfo({ hours: [], amenities: [], timezone: 'Europe/Sofia', now: NOW }),
    ).toBeNull();
  });
});
