import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CourtForm } from '@/app/(app)/t/[slug]/admin/courts/CourtForm';
import { CourtsBoard, type CourtRow } from '@/app/(app)/t/[slug]/admin/courts/CourtsBoard';

import { messages as bg, withIntl } from '../helpers/intl';

/**
 * THE COURTS BOARD ON THE PRIMITIVES (T23).
 *
 * Two things a reader cannot see from the code alone:
 *
 *   - the form's three choices are Comboboxes that still POST the keys the
 *     actions read (`venueId`, `sport`, `surface`), labelled in Bulgarian
 *     rather than as Prisma enum names;
 *   - archive is optimistic: the card flips before the action answers, and a
 *     refusal or a throw puts it back AND says so.
 *
 * The actions are mocked; what they do on the server is
 * tests/integration/admin-courts-mutations.test.ts.
 */

const archiveCourtAction = jest.fn();
jest.mock('@/app/(app)/t/[slug]/admin/courts/actions', () => ({
  archiveCourtAction: (...args: unknown[]) => archiveCourtAction(...args),
  createCourtAction: jest.fn(),
  updateCourtAction: jest.fn(),
}));

const c = bg.admin.courts;

const court = (over: Partial<CourtRow> = {}): CourtRow => ({
  id: 'court-1',
  name: 'Корт 1',
  sport: 'PADEL',
  surface: 'ARTIFICIAL_GRASS',
  isIndoor: false,
  capacity: 4,
  basePriceCents: 2400,
  minBookingMinutes: 60,
  maxBookingMinutes: 180,
  slotStepMinutes: 30,
  status: 'ACTIVE',
  venueName: 'Main site',
  upcomingBookings: 0,
  ...over,
});

const VENUES = [
  { id: 'v1', name: 'Main site' },
  { id: 'v2', name: 'Second site' },
];

const board = (rows: CourtRow[]) =>
  render(withIntl(<CourtsBoard slug="club" courts={rows} venues={VENUES} />));

/** A promise the test settles by hand, so the in-between state can be asserted. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const hidden = (form: HTMLElement, name: string) =>
  form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;

beforeEach(() => archiveCourtAction.mockReset());

describe('CourtForm', () => {
  it('has no native select, and labels every choice in Bulgarian', () => {
    const { container } = render(withIntl(<CourtForm slug="club" venues={VENUES} />));

    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('input[type="checkbox"]:not([aria-hidden])')).toBeNull();

    // The trigger names the field and its value — not "ARTIFICIAL_GRASS".
    expect(
      screen.getByRole('combobox', { name: `${c.field.sport}, ${bg.sports.PADEL}` }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', {
        name: `${c.field.surface}, ${c.surface.ARTIFICIAL_GRASS}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: `${c.field.venue}, Main site` }),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: c.setting.indoor })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/ARTIFICIAL_GRASS|PADEL/);
  });

  it('posts the same keys the native selects did', () => {
    const { container } = render(withIntl(<CourtForm slug="club" venues={VENUES} />));
    const form = container.querySelector('form')!;

    expect(hidden(form, 'venueId')).toBe('v1');
    expect(hidden(form, 'sport')).toBe('PADEL');
    expect(hidden(form, 'surface')).toBe('ARTIFICIAL_GRASS');
  });

  it('a choice made in the combobox is what the form posts', async () => {
    const user = userEvent.setup();
    const { container } = render(
      withIntl(<CourtForm slug="club" court={court({ id: 'court-1' })} />),
    );

    await user.click(
      screen.getByRole('combobox', { name: `${c.field.surface}, ${c.surface.ARTIFICIAL_GRASS}` }),
    );
    await user.click(await screen.findByRole('option', { name: c.surface.CLAY }));

    expect(hidden(container.querySelector('form')!, 'surface')).toBe('CLAY');
    // Picking the current value again keeps it: a court always has a surface.
    await user.click(
      screen.getByRole('combobox', { name: `${c.field.surface}, ${c.surface.CLAY}` }),
    );
    await user.click(await screen.findByRole('option', { name: c.surface.CLAY }));
    expect(hidden(container.querySelector('form')!, 'surface')).toBe('CLAY');
  });

  it('keeps a sport outside the usual list instead of showing padel for it', () => {
    const { container } = render(
      withIntl(<CourtForm slug="club" court={court({ sport: 'FOOTBALL' })} />),
    );
    expect(hidden(container.querySelector('form')!, 'sport')).toBe('FOOTBALL');
    expect(
      screen.getByRole('combobox', { name: `${c.field.sport}, ${bg.sports.FOOTBALL}` }),
    ).toBeInTheDocument();
  });

  it('a club with nothing yet starts on its own sport, the first the form offers (#724)', () => {
    // A karting club its screen told to add a track gets a karting track, not
    // a padel court: FOOTBALL, a FIELD, is not made here and is passed over.
    const { container } = render(
      withIntl(<CourtForm slug="club" venues={VENUES} clubSports={['FOOTBALL', 'KARTING']} />),
    );
    expect(hidden(container.querySelector('form')!, 'sport')).toBe('KARTING');
    expect(
      screen.getByRole('combobox', { name: `${c.field.sport}, ${bg.sports.KARTING}` }),
    ).toBeInTheDocument();
  });

  it('a club known by none of the sports it offers starts on padel, as before', () => {
    const { container } = render(
      withIntl(<CourtForm slug="club" venues={VENUES} clubSports={['FOOTBALL']} />),
    );
    expect(hidden(container.querySelector('form')!, 'sport')).toBe('PADEL');
  });
});

describe('archive, optimistically', () => {
  const badge = (card: HTMLElement) => card.querySelector('[data-court-status]');

  it('THE POINT: flips at once, before the action answers', async () => {
    const pending = deferred<{ ok: true }>();
    archiveCourtAction.mockReturnValue(pending.promise);
    board([court()]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));

    await waitFor(() => expect(badge(card)).toHaveAttribute('data-court-status', 'CLOSED'));
    expect(badge(card)).toHaveTextContent(c.status.CLOSED);
    expect(within(card).getByRole('button', { name: c.action.reopen })).toBeInTheDocument();
    expect(archiveCourtAction).toHaveBeenCalledWith('club', 'court-1', false);

    await act(async () => pending.resolve({ ok: true }));
  });

  it('rolls back, and says so, when the action refuses', async () => {
    const pending = deferred<{ ok: false; error: string }>();
    archiveCourtAction.mockReturnValue(pending.promise);
    board([court()]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));
    await waitFor(() => expect(badge(card)).toHaveAttribute('data-court-status', 'CLOSED'));

    await act(async () => pending.resolve({ ok: false, error: 'nope' }));

    await waitFor(() => expect(badge(card)).toHaveAttribute('data-court-status', 'ACTIVE'));
    expect(within(card).getByRole('alert')).toHaveTextContent(c.archive.failed);
    expect(within(card).getByRole('button', { name: c.action.archive })).toBeEnabled();
  });

  it('the failure can be closed, and the next failed attempt says so again (#325)', async () => {
    archiveCourtAction.mockResolvedValue({ ok: false, error: 'nope' });
    board([court()]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));
    const notice = await within(card).findByRole('alert');
    fireEvent.click(within(notice).getByRole('button', { name: bg.common.ui.dismiss }));
    expect(within(card).queryByRole('alert')).toBeNull();

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(c.archive.failed);
  });

  it('rolls back when the action throws, too', async () => {
    archiveCourtAction.mockRejectedValue(new Error('network'));
    board([court({ status: 'CLOSED' })]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.reopen }));

    await waitFor(() => expect(within(card).getByRole('alert')).toBeInTheDocument());
    expect(badge(card)).toHaveAttribute('data-court-status', 'CLOSED');
    expect(archiveCourtAction).toHaveBeenCalledWith('club', 'court-1', true);
  });

  it('asks first when bookings are ahead, in a dialog that says they survive', async () => {
    archiveCourtAction.mockResolvedValue({ ok: true });
    board([court({ upcomingBookings: 3 })]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));

    const dialog = await screen.findByRole('dialog', { name: c.archive.title });
    expect(dialog).toHaveTextContent('3');
    expect(archiveCourtAction).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: c.action.archive }));
    await waitFor(() => expect(archiveCourtAction).toHaveBeenCalledWith('club', 'court-1', false));
  });

  it('cancelling the dialog archives nothing', async () => {
    board([court({ upcomingBookings: 1 })]);
    const card = screen.getByRole('listitem');

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: c.action.cancel }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(archiveCourtAction).not.toHaveBeenCalled();
    expect(badge(card)).toHaveAttribute('data-court-status', 'ACTIVE');
  });
});

describe('squash and karting on the courts screen (P51)', () => {
  const badge = (card: HTMLElement) => card.querySelector('[data-court-status]');
  const track = (over: Partial<CourtRow> = {}) =>
    court({ id: 'track-1', name: 'Писта 1', sport: 'KARTING', resourceType: 'TRACK', ...over });

  it('the sport choice offers both, by their Bulgarian names', async () => {
    const user = userEvent.setup();
    render(withIntl(<CourtForm slug="club" venues={VENUES} />));

    await user.click(
      screen.getByRole('combobox', { name: `${c.field.sport}, ${bg.sports.PADEL}` }),
    );
    expect(await screen.findByRole('option', { name: 'Скуош' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Картинг' })).toBeInTheDocument();
  });

  it('picking karting makes it a track before it is saved: "Закрита", "Добавяне на писта"', async () => {
    const user = userEvent.setup();
    const { container } = render(withIntl(<CourtForm slug="club" venues={VENUES} />));
    const form = container.querySelector('form')!;
    expect(within(form).getByRole('button', { name: c.action.add })).toBeInTheDocument();

    await user.click(
      screen.getByRole('combobox', { name: `${c.field.sport}, ${bg.sports.PADEL}` }),
    );
    await user.click(await screen.findByRole('option', { name: 'Картинг' }));

    // The form posts the sport only; the server makes it a TRACK.
    expect(hidden(form, 'sport')).toBe('KARTING');
    expect(hidden(form, 'resourceType')).toBeUndefined();
    expect(c.track.action.add).toBe('Добавяне на писта');
    expect(within(form).getByRole('button', { name: c.track.action.add })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: c.track.setting.indoor })).toBeInTheDocument();
    expect(form.textContent).not.toMatch(/корт/i);

    // And back: squash is a court.
    await user.click(screen.getByRole('combobox', { name: `${c.field.sport}, Картинг` }));
    await user.click(await screen.findByRole('option', { name: 'Скуош' }));
    expect(hidden(form, 'sport')).toBe('SQUASH');
    expect(within(form).getByRole('button', { name: c.action.add })).toBeInTheDocument();
  });

  it('a track card agrees with "писта": badge, setting, the archive dialog and its failure', async () => {
    const pending = deferred<{ ok: false; error: string }>();
    archiveCourtAction.mockReturnValue(pending.promise);
    board([track({ isIndoor: true, upcomingBookings: 2 })]);
    const card = screen.getByRole('listitem');

    expect(badge(card)).toHaveTextContent('Активна');
    expect(card).toHaveTextContent('Закрита');
    expect(card.textContent).not.toMatch(/корт/i);

    fireEvent.click(within(card).getByRole('button', { name: c.action.archive }));
    const dialog = await screen.findByRole('dialog', { name: 'Архивиране на пистата?' });
    expect(dialog).toHaveTextContent(
      'Тази писта има 2 предстоящи резервации. Архивирането не ги отменя. Продължавате?',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: c.action.archive }));

    await waitFor(() => expect(badge(card)).toHaveAttribute('data-court-status', 'CLOSED'));
    expect(badge(card)).toHaveTextContent(c.track.status.CLOSED);
    await act(async () => pending.resolve({ ok: false, error: 'nope' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(c.track.archive.failed);
  });

  it('the add button names what the club has: tracks, or courts and tracks', () => {
    const { unmount } = board([track()]);
    expect(screen.getByRole('button', { name: 'Добавяне на писта' })).toBeInTheDocument();
    unmount();

    board([court(), track()]);
    expect(screen.getByRole('button', { name: 'Добавяне на корт или писта' })).toBeInTheDocument();
    // Each card still speaks for itself.
    const [padel, karting] = screen.getAllByRole('listitem');
    expect(badge(padel!)).toHaveTextContent(c.status.ACTIVE);
    expect(badge(karting!)).toHaveTextContent(c.track.status.ACTIVE);
  });
});
