import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ClubInfo } from '@/app-layer/usecases/club-info';
import { InfoBoard } from '@/app/(app)/t/[slug]/admin/photos/InfoBoard';

import bg from '../../messages/bg.json';
import { withIntl } from '../helpers/intl';

/**
 * «Информация» (#530, #536): the club's description and each venue's
 * description and phone, each saved on its own; each venue's opening hours and
 * amenities (#667), saved with the rest of its card; and the club's sports (#724).
 */

const saveClubDescriptionAction = jest.fn();
const saveVenueInfoAction = jest.fn();
const saveClubSportsAction = jest.fn();
jest.mock('@/app/(app)/t/[slug]/admin/photos/actions', () => ({
  saveClubDescriptionAction: (...args: unknown[]) => saveClubDescriptionAction(...args),
  saveClubSportsAction: (...args: unknown[]) => saveClubSportsAction(...args),
  saveVenueInfoAction: (...args: unknown[]) => saveVenueInfoAction(...args),
}));

const t = bg.admin.photos.info;
const days = bg.common.calendar.weekday;
const amenities = bg.amenities;
const tSport = bg.sports;

const INFO: ClubInfo = {
  description: 'Клуб от 1998 г.',
  sports: ['TENNIS', 'PADEL'],
  venues: [
    {
      id: 'v1',
      name: 'Лозенец',
      description: 'Четири корта',
      phone: '02 111 222',
      hours: [
        { dayOfWeek: 1, open: '08:00', close: '22:00' },
        { dayOfWeek: 6, open: '09:00', close: '24:00' },
      ],
      amenities: ['PARKING', 'SHOWERS'],
    },
    { id: 'v2', name: 'Младост', description: null, phone: null, hours: [], amenities: [] },
  ],
};

const mount = (info: ClubInfo = INFO) =>
  render(withIntl(<InfoBoard slug="maleeva" info={info} maxDescription={1000} />));

const sent = (call: unknown[]) => Object.fromEntries((call.at(-1) as FormData).entries());

beforeEach(() => {
  saveClubDescriptionAction.mockReset().mockResolvedValue({ ok: true });
  saveVenueInfoAction.mockReset().mockResolvedValue({ ok: true });
  saveClubSportsAction.mockReset().mockResolvedValue({ ok: true });
});

describe('the club’s «Информация»', () => {
  it('shows what is stored: the club’s text, and each venue’s text and phone', () => {
    mount();
    expect(screen.getByRole('heading', { level: 2, name: t.title })).toBeInTheDocument();
    expect(screen.getByLabelText(t.club.label)).toHaveValue('Клуб от 1998 г.');

    const first = screen.getByRole('heading', { level: 3, name: 'Лозенец' }).closest('form')!;
    expect(within(first).getByLabelText(t.venue.description)).toHaveValue('Четири корта');
    expect(within(first).getByLabelText(t.venue.phone)).toHaveValue('02 111 222');

    const second = screen.getByRole('heading', { level: 3, name: 'Младост' }).closest('form')!;
    expect(within(second).getByLabelText(t.venue.description)).toHaveValue('');
    expect(within(second).getByLabelText(t.venue.phone)).toHaveValue('');
  });

  it('says how long a text may be, and stops typing there', () => {
    mount();
    expect(screen.getByText(t.club.hint.replace('{max}', '1000'))).toBeInTheDocument();
    expect(screen.getByLabelText(t.club.label)).toHaveAttribute('maxlength', '1000');
  });

  it('saves the club’s description for this club, and says it is saved', async () => {
    mount();
    const field = screen.getByLabelText(t.club.label);
    await userEvent.clear(field);
    await userEvent.type(field, 'Нов текст');
    await userEvent.click(within(field.closest('form')!).getByRole('button', { name: t.save }));

    await waitFor(() => expect(saveClubDescriptionAction).toHaveBeenCalledTimes(1));
    const call = saveClubDescriptionAction.mock.calls[0]!;
    expect(call[0]).toBe('maleeva');
    expect(sent(call)).toEqual({ description: 'Нов текст' });
    expect(await screen.findByText(t.saved)).toBeInTheDocument();
    expect(saveVenueInfoAction).not.toHaveBeenCalled();
  });

  it('saves one venue’s description and phone, for that venue only', async () => {
    mount();
    const form = screen.getByRole('heading', { level: 3, name: 'Младост' }).closest('form')!;
    await userEvent.type(within(form).getByLabelText(t.venue.description), 'Два корта');
    await userEvent.type(within(form).getByLabelText(t.venue.phone), '02 333 444');
    await userEvent.click(within(form).getByRole('button', { name: t.save }));

    await waitFor(() => expect(saveVenueInfoAction).toHaveBeenCalledTimes(1));
    const call = saveVenueInfoAction.mock.calls[0]!;
    expect(call.slice(0, 2)).toEqual(['maleeva', 'v2']);
    // The card's week travels with it (#667): this venue opens no day yet and
    // has no amenity, so only the marker that the week is on the form.
    expect(sent(call)).toEqual({ description: 'Два корта', phone: '02 333 444', facilities: '1' });
    expect(await within(form).findByText(t.saved)).toBeInTheDocument();
    expect(saveClubDescriptionAction).not.toHaveBeenCalled();
  });

  it.each([
    ['PHONE_INVALID', t.error.PHONE_INVALID],
    ['TOO_LONG', t.error.TOO_LONG],
    ['VENUE_NOT_FOUND', t.error.VENUE_NOT_FOUND],
    ['HOURS_INVALID', t.error.HOURS_INVALID],
    ['AMENITY_UNKNOWN', t.error.AMENITY_UNKNOWN],
  ] as const)(
    'a refusal (%s) is said in words, beside the form it belongs to',
    async (code, text) => {
      saveVenueInfoAction.mockResolvedValue({ ok: false, error: code });
      mount();
      const form = screen.getByRole('heading', { level: 3, name: 'Лозенец' }).closest('form')!;
      await userEvent.click(within(form).getByRole('button', { name: t.save }));
      expect(await within(form).findByText(text)).toBeInTheDocument();
      expect(within(form).queryByText(t.saved)).toBeNull();
    },
  );

  it('a refusal keeps the text the club wrote, so they can fix it', async () => {
    saveClubDescriptionAction.mockResolvedValue({ ok: false, error: 'TOO_LONG' });
    mount();
    const field = screen.getByLabelText(t.club.label);
    await userEvent.clear(field);
    await userEvent.type(field, 'Нов текст');
    await userEvent.click(within(field.closest('form')!).getByRole('button', { name: t.save }));
    expect(await screen.findByText(t.error.TOO_LONG)).toBeInTheDocument();
    expect(field).toHaveValue('Нов текст');
  });

  it('a club with no venue yet still has its own description to write', () => {
    mount({ description: null, sports: [], venues: [] });
    expect(screen.getByLabelText(t.club.label)).toHaveValue('');
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });

  // ─── opening hours and amenities (#667) ─────────────────────────────

  const venueForm = (name: string) =>
    screen.getByRole('heading', { level: 3, name }).closest('form')!;

  it('shows each venue’s week, Monday first: open days with their hours, the rest closed', () => {
    mount();
    const form = venueForm('Лозенец');
    const rows = within(form)
      .getAllByRole('listitem')
      .filter((li) => li.hasAttribute('data-info-day'));
    expect(rows.map((li) => li.getAttribute('data-info-day'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '0',
    ]);

    expect(within(form).getByRole('switch', { name: days['1'] })).toBeChecked();
    expect(within(form).getByLabelText(t.venue.from.replace('{day}', days['1']))).toHaveValue(
      '08:00',
    );
    expect(within(form).getByLabelText(t.venue.to.replace('{day}', days['1']))).toHaveValue(
      '22:00',
    );
    // Open until midnight: the time field cannot show 24:00, so 00:00.
    expect(within(form).getByLabelText(t.venue.to.replace('{day}', days['6']))).toHaveValue(
      '00:00',
    );
    // A closed day has no times to fill in, and says so.
    expect(within(form).getByRole('switch', { name: days['2'] })).not.toBeChecked();
    expect(within(form).queryByLabelText(t.venue.from.replace('{day}', days['2']))).toBeNull();
    expect(within(form).getAllByText(t.venue.closed)).toHaveLength(5);
  });

  it('ticks the amenities the venue has, out of the whole list, in both languages’ labels', () => {
    mount();
    const form = venueForm('Лозенец');
    expect(within(form).getByRole('checkbox', { name: amenities.PARKING })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: amenities.SHOWERS })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: amenities.CAFE })).not.toBeChecked();
    expect(within(form).getAllByRole('checkbox')).toHaveLength(Object.keys(amenities).length);
  });

  it('opening a day and ticking an amenity sends them with the card', async () => {
    mount();
    const form = venueForm('Младост');
    await userEvent.click(within(form).getByRole('switch', { name: days['3'] }));
    const from = within(form).getByLabelText(t.venue.from.replace('{day}', days['3']));
    // A day switched on starts from a sensible default, which the club edits.
    expect(from).toHaveValue('09:00');
    await userEvent.clear(from);
    await userEvent.type(from, '07:30');
    await userEvent.click(within(form).getByRole('checkbox', { name: amenities.FLOODLIGHTS }));
    await userEvent.click(within(form).getByRole('checkbox', { name: amenities.LOCKERS }));
    await userEvent.click(within(form).getByRole('button', { name: t.save }));

    await waitFor(() => expect(saveVenueInfoAction).toHaveBeenCalledTimes(1));
    const data = saveVenueInfoAction.mock.calls[0]!.at(-1) as FormData;
    expect(data.get('facilities')).toBe('1');
    expect(data.get('open-3')).toBe('on');
    expect(data.get('from-3')).toBe('07:30');
    expect(data.get('to-3')).toBe('21:00');
    // Only the day switched on: the others are closed, and send nothing.
    for (const d of [0, 1, 2, 4, 5, 6]) expect(data.get(`open-${d}`)).toBeNull();
    expect(data.getAll('amenity').sort()).toEqual(['FLOODLIGHTS', 'LOCKERS']);
  });

  // React resets a form after an action submit, and Radix's Checkbox and
  // Switch answer a reset by going back to what they first mounted with. The
  // card must keep what the club just set, after a save and after a refusal,
  // or the next save quietly writes the old week back.
  it.each([
    ['saved', { ok: true }],
    ['refused', { ok: false, error: 'HOURS_INVALID' }],
  ] as const)('the ticks and days the club set stay set once %s', async (_, result) => {
    saveVenueInfoAction.mockResolvedValue(result);
    mount();
    const form = venueForm('Лозенец');
    await userEvent.click(within(form).getByRole('checkbox', { name: amenities.CAFE }));
    await userEvent.click(within(form).getByRole('switch', { name: days['3'] }));
    await userEvent.click(within(form).getByRole('button', { name: t.save }));
    await waitFor(() => expect(saveVenueInfoAction).toHaveBeenCalledTimes(1));
    await within(form).findByText(result.ok ? t.saved : t.error.HOURS_INVALID);

    expect(within(form).getByRole('checkbox', { name: amenities.CAFE })).toBeChecked();
    expect(within(form).getByRole('switch', { name: days['3'] })).toBeChecked();
    expect(within(form).getByLabelText(t.venue.from.replace('{day}', days['3']))).toHaveValue(
      '09:00',
    );

    await userEvent.click(within(form).getByRole('button', { name: t.save }));
    await waitFor(() => expect(saveVenueInfoAction).toHaveBeenCalledTimes(2));
    const again = saveVenueInfoAction.mock.calls[1]!.at(-1) as FormData;
    expect(again.get('open-3')).toBe('on');
    expect(again.getAll('amenity').sort()).toEqual(['CAFE', 'PARKING', 'SHOWERS']);
  });

  it('closing a day takes its hours off the form', async () => {
    mount();
    const form = venueForm('Лозенец');
    await userEvent.click(within(form).getByRole('switch', { name: days['1'] }));
    await userEvent.click(within(form).getByRole('button', { name: t.save }));

    await waitFor(() => expect(saveVenueInfoAction).toHaveBeenCalledTimes(1));
    const data = saveVenueInfoAction.mock.calls[0]!.at(-1) as FormData;
    expect(data.get('open-1')).toBeNull();
    expect(data.get('from-1')).toBeNull();
    expect(data.get('open-6')).toBe('on');
    expect(data.getAll('amenity')).toEqual(['PARKING', 'SHOWERS']);
  });
});

describe('the club’s sports (#724)', () => {
  const sportsForm = () =>
    screen.getByRole('group', { name: t.sports.label }).closest('form')! as HTMLFormElement;

  it('ticks the sports stored, and offers every other sport unticked', () => {
    mount();
    const form = sportsForm();
    expect(within(form).getByText(t.sports.hint)).toBeInTheDocument();
    expect(within(form).getByRole('checkbox', { name: tSport.TENNIS })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: tSport.PADEL })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: tSport.KARTING })).not.toBeChecked();
    expect(within(form).getByRole('checkbox', { name: tSport.FOOTBALL })).not.toBeChecked();
  });

  it('saves the sports ticked, one entry each, for this club only', async () => {
    mount();
    const form = sportsForm();
    await userEvent.click(within(form).getByRole('checkbox', { name: tSport.TENNIS }));
    await userEvent.click(within(form).getByRole('checkbox', { name: tSport.KARTING }));
    await userEvent.click(within(form).getByRole('button', { name: t.save }));

    await waitFor(() => expect(saveClubSportsAction).toHaveBeenCalledTimes(1));
    const call = saveClubSportsAction.mock.calls[0]!;
    expect(call[0]).toBe('maleeva');
    expect((call.at(-1) as FormData).getAll('sports')).toEqual(['PADEL', 'KARTING']);
    expect(await within(form).findByText(t.saved)).toBeInTheDocument();
    expect(saveClubDescriptionAction).not.toHaveBeenCalled();
  });

  it('a label ticks its sport too, and a club with none stored starts with none ticked', async () => {
    mount({ description: null, sports: [], venues: [] });
    const form = sportsForm();
    expect(within(form).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    await userEvent.click(within(form).getByText(tSport.FOOTBALL));
    expect(within(form).getByRole('checkbox', { name: tSport.FOOTBALL })).toBeChecked();
  });

  it('none ticked is refused in words, beside the sports', async () => {
    saveClubSportsAction.mockResolvedValue({ ok: false, error: 'NO_SPORT' });
    mount({ ...INFO, sports: [] });
    const form = sportsForm();
    await userEvent.click(within(form).getByRole('button', { name: t.save }));
    expect(await within(form).findByText(t.error.NO_SPORT)).toBeInTheDocument();
    expect((saveClubSportsAction.mock.calls[0]!.at(-1) as FormData).getAll('sports')).toEqual([]);
  });
});
