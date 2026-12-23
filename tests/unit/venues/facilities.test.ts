import {
  amenitiesFromColumn,
  clockToMinutes,
  minutesToClock,
  openingDays,
  readAmenities,
  readOpeningHours,
  VENUE_AMENITIES,
} from '@/lib/venues/facilities';
import { freeStartChips } from '@/lib/venues/free-starts';

import bg from '../../../messages/bg.json';
import en from '../../../messages/en.json';
import { readSpec } from '../../helpers/spec-conformance';

/**
 * A venue's opening hours and amenities (#667): the rules the admin form, the
 * use case and the API share, and the one list of amenities held to its
 * labels and to the spec the iOS client is generated from.
 */

describe('the amenity list', () => {
  it('every code has a label in both languages, and no label lacks a code', () => {
    expect(Object.keys(bg.amenities).sort()).toEqual([...VENUE_AMENITIES].sort());
    expect(Object.keys(en.amenities).sort()).toEqual([...VENUE_AMENITIES].sort());
  });

  it('is the spec’s VenueAmenity enum, value for value and in order', () => {
    const schema = readSpec().components.schemas.VenueAmenity as { enum?: string[] };
    expect(schema.enum).toEqual([...VENUE_AMENITIES]);
  });

  it('reads the stored codes as the pages show them: known, once, in the list’s order', () => {
    expect(amenitiesFromColumn(['SHOWERS', 'GONE', 'PARKING', 'SHOWERS'])).toEqual([
      'PARKING',
      'SHOWERS',
    ]);
    expect(amenitiesFromColumn(null)).toEqual([]);
  });

  it('refuses a sent code that is not on the list, rather than drop it quietly', () => {
    expect(readAmenities(['CAFE', 'PARKING'])).toEqual(['PARKING', 'CAFE']);
    expect(readAmenities(['CAFE', 'SAUNA'])).toBeNull();
    expect(readAmenities([])).toEqual([]);
    expect(readAmenities(undefined)).toEqual([]);
  });
});

describe('clock times', () => {
  it.each([
    ['09:30', false, 570],
    ['9:30', false, 570],
    ['00:00', false, 0],
    ['24:00', true, 1440],
    ['24:00', false, null],
    ['09:10', false, null],
    ['25:00', true, null],
    ['09:75', false, null],
    ['nine', false, null],
  ] as const)('%s (closing: %s) → %s', (raw, endOfDay, minutes) => {
    expect(clockToMinutes(raw, endOfDay)).toBe(minutes);
  });

  it('writes minutes back as HH:MM, midnight at the end of the day as 24:00', () => {
    expect(minutesToClock(570)).toBe('09:30');
    expect(minutesToClock(1440)).toBe('24:00');
  });
});

describe('a week of opening hours', () => {
  it('reads the days a venue opens, sorted, and a 00:00 close as midnight', () => {
    expect(
      readOpeningHours([
        { dayOfWeek: 6, open: '09:00', close: '00:00' },
        { dayOfWeek: 1, open: '08:00', close: '22:00' },
      ]),
    ).toEqual([
      { dayOfWeek: 1, openMinute: 480, closeMinute: 1320 },
      { dayOfWeek: 6, openMinute: 540, closeMinute: 1440 },
    ]);
  });

  it('an empty week is valid: no hours given', () => {
    expect(readOpeningHours([])).toEqual([]);
  });

  it.each([
    ['closes before it opens', [{ dayOfWeek: 1, open: '22:00', close: '08:00' }]],
    ['closes when it opens', [{ dayOfWeek: 1, open: '08:00', close: '08:00' }]],
    ['a day outside the week', [{ dayOfWeek: 7, open: '08:00', close: '22:00' }]],
    [
      'the same day twice',
      [
        { dayOfWeek: 2, open: '08:00', close: '12:00' },
        { dayOfWeek: 2, open: '14:00', close: '22:00' },
      ],
    ],
    ['off the quarter hour', [{ dayOfWeek: 1, open: '08:05', close: '22:00' }]],
    ['no times', [{ dayOfWeek: 1 }]],
  ])('refuses a week where a day %s', (_why, week) => {
    expect(readOpeningHours(week)).toBeNull();
  });

  it('serves the rows as HH:MM by day', () => {
    expect(
      openingDays([
        { dayOfWeek: 6, openMinute: 540, closeMinute: 1440 },
        { dayOfWeek: 0, openMinute: 600, closeMinute: 1080 },
      ]),
    ).toEqual([
      { dayOfWeek: 0, open: '10:00', close: '18:00' },
      { dayOfWeek: 6, open: '09:00', close: '24:00' },
    ]);
  });
});

describe('the card’s chips', () => {
  // 23:30 in Sofia on the 22nd: already the 23rd in UTC+3 and further east.
  const now = new Date('2026-12-22T21:30:00Z');

  it('says which starts are tomorrow at the venue, and drops the ones gone', () => {
    expect(
      freeStartChips(
        ['2026-12-22T21:00:00Z', '2026-12-22T21:45:00Z', '2026-12-23T06:00:00Z'],
        'Europe/Sofia',
        now,
      ),
    ).toEqual([
      { startTs: '2026-12-22T21:45:00Z', tomorrow: false },
      { startTs: '2026-12-23T06:00:00Z', tomorrow: true },
    ]);
  });
});
