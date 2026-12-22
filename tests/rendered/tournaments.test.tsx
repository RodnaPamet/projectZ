import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';

import { AdminDraw } from '@/app/(app)/t/[slug]/admin/tournaments/[id]/AdminDraw';
import { AdminTournamentDetail } from '@/app/(app)/t/[slug]/admin/tournaments/[id]/AdminTournamentDetail';
import { TournamentForm } from '@/app/(app)/t/[slug]/admin/tournaments/TournamentForm';
import { TournamentDetail } from '@/app/(public)/tournaments/[id]/TournamentDetail';
import type {
  ClubTournamentDto,
  DrawDto,
  DrawMatchDto,
  TournamentViewDto,
} from '@/app/api/v1/_lib/tournament-dto';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { messages, withIntl } from '../helpers/intl';
import { fail, installFakeFetch, ok } from '../unit/data/fake-v1';

/**
 * #579: a tournament's page for a player, and the club's page of it, against
 * the real Bulgarian catalogue and a fake v1.
 */
const t = messages.tournaments;
const a = messages.admin.tournaments;

const tournament = (over: Partial<TournamentViewDto> = {}): TournamentViewDto => ({
  id: 'tr1',
  name: 'Есенна купа',
  sport: 'PADEL',
  format: 'SINGLE_ELIMINATION',
  teamSize: 1,
  status: 'REGISTRATION',
  startsAt: '2026-11-01T08:00:00.000Z',
  endsAt: null,
  entriesCloseAt: null,
  entriesOpen: true,
  drawSize: 8,
  confirmed: 3,
  pending: 0,
  entryFeeCents: 2000,
  feePayment: 'AT_CLUB',
  description: 'Две групи, после елиминации.',
  club: { slug: 'alfa', name: 'Клуб Алфа' },
  venue: {
    id: 'v1',
    name: 'Алфа Кортове',
    city: 'Sofia',
    publicSlug: 'alfa-courts',
    timezone: 'Europe/Sofia',
  },
  myEntry: null,
  ...over,
});

function wrap(node: React.ReactNode) {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
          <TooltipProvider>
            <ViewerScope viewerId="u_ana">{node}</ViewerScope>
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

describe('a tournament, for a player', () => {
  it('signed out: the facts, and «Вход» to enter', () => {
    installFakeFetch(() => ok({}));
    wrap(<TournamentDetail seed={tournament()} signedIn={false} loginHref="/login?next=x" />);
    expect(screen.getByTestId('tournament-detail')).toHaveTextContent('Есенна купа');
    expect(screen.getByTestId('tournament-detail')).toHaveTextContent('Алфа Кортове');
    expect(
      within(screen.getByTestId('tournament-entry')).getByRole('link', { name: t.signInButton }),
    ).toHaveAttribute('href', '/login?next=x');
  });

  it('enters, and then waits for the club, on the waiting list past the draw', async () => {
    const calls = installFakeFetch((c) =>
      c.method === 'POST'
        ? ok(
            tournament({
              myEntry: {
                id: 'e1',
                status: 'PENDING',
                role: 'entrant',
                partner: null,
                waitingPosition: 2,
                payment: null,
                createdAt: '2026-10-14T10:00:00.000Z',
              },
            }),
            201,
          )
        : ok(tournament()),
    );
    wrap(<TournamentDetail seed={tournament()} signedIn loginHref="/login" />);
    fireEvent.click(screen.getByTestId('tournament-enter'));
    await waitFor(() =>
      expect(screen.getByTestId('tournament-entry-status')).toHaveTextContent(t.entry.PENDING),
    );
    expect(screen.getByTestId('tournament-entry-waiting')).toHaveTextContent('2');
    expect(calls.find((c) => c.method === 'POST')!.url).toMatch(/\/tournaments\/tr1\/entries$/);
  });

  it('doubles: no partner, no entry, and nothing is sent', () => {
    const calls = installFakeFetch(() => ok({}));
    wrap(<TournamentDetail seed={tournament({ teamSize: 2 })} signedIn loginHref="/login" />);
    expect(screen.getByTestId('partner-picker')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tournament-enter'));
    expect(screen.getByTestId('tournament-error')).toHaveTextContent(
      t.error.TOURNAMENT_PARTNER_REQUIRED,
    );
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('a refusal is said in words', async () => {
    installFakeFetch((c) =>
      c.method === 'POST' ? fail(409, 'TOURNAMENT_NOT_OPEN') : ok(tournament()),
    );
    wrap(<TournamentDetail seed={tournament()} signedIn loginHref="/login" />);
    fireEvent.click(screen.getByTestId('tournament-enter'));
    await waitFor(() =>
      expect(screen.getByTestId('tournament-error')).toHaveTextContent(t.error.TOURNAMENT_NOT_OPEN),
    );
  });
});

describe('a tournament, for the club', () => {
  const club = (over: Partial<ClubTournamentDto> = {}): ClubTournamentDto => {
    const { myEntry: _m, ...rest } = tournament();
    return {
      ...rest,
      drawSize: 2,
      confirmed: 1,
      pending: 2,
      entries: [
        {
          id: 'e1',
          status: 'CONFIRMED',
          player: { userId: 'u1', name: 'Ана', deleted: false },
          partner: null,
          createdAt: '2026-10-14T10:00:00.000Z',
          decidedAt: '2026-10-14T11:00:00.000Z',
          withdrawnAt: null,
          waitingPosition: null,
          payment: null,
        },
        {
          id: 'e2',
          status: 'PENDING',
          player: { userId: 'u2', name: 'Борис', deleted: false },
          partner: null,
          createdAt: '2026-10-14T10:05:00.000Z',
          decidedAt: null,
          withdrawnAt: null,
          waitingPosition: null,
          payment: null,
        },
        {
          id: 'e3',
          status: 'PENDING',
          player: { userId: 'u3', name: 'Цвета', deleted: false },
          partner: null,
          createdAt: '2026-10-14T10:10:00.000Z',
          decidedAt: null,
          withdrawnAt: null,
          waitingPosition: 1,
          payment: null,
        },
      ],
      ...over,
    };
  };

  it('confirms the next entry, and the one past the draw waits, numbered', async () => {
    const calls = installFakeFetch((c) =>
      c.method === 'POST' ? ok(club({ confirmed: 2, pending: 1 })) : ok(club()),
    );
    wrap(
      <AdminTournamentDetail
        slug="alfa"
        seed={club()}
        venues={[
          {
            id: 'v1',
            name: 'Алфа Кортове',
            sports: ['PADEL'],
            courts: [{ id: 'r1', name: 'Корт 1', resourceType: 'COURT' }],
          },
        ]}
        onlineFees={false}
      />,
    );
    const rows = screen.getAllByTestId('admin-tournament-entry');
    expect(rows).toHaveLength(3);
    expect(rows[2]).toHaveTextContent(t.waitingPosition.replace('{place}', '1'));
    fireEvent.click(within(rows[1]!).getByTestId('admin-tournament-confirm'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.url).toMatch(
      /\/admin\/tournament-entries\/e2\/confirm$/,
    );
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: a.entries.replace('{confirmed}', '2').replace('{size}', '2'),
      }),
    ).toBeInTheDocument();
  });
});

/**
 * #724: putting a match on the schedule names the place by the club's nouns,
 * as #725's pattern does everywhere else in admin: «Мач на маса» at a table
 * tennis club, the list's own wording where the choice holds courts and
 * tables. A club that plays on courts reads the court wording.
 */
describe('the schedule sheet names the place (#724)', () => {
  const d = a.draw;
  const side = (id: string, name: string) => ({
    id,
    seed: 1,
    withdrawn: false,
    players: [{ userId: `u_${id}`, name, deleted: false }],
  });
  const ready: DrawMatchDto = {
    id: 'k1',
    stage: 'KNOCKOUT',
    round: 1,
    slot: 0,
    groupNo: 0,
    sideA: side('a', 'Ана'),
    sideB: side('b', 'Борис'),
    sideA2: null,
    sideB2: null,
    status: 'READY',
    proposal: null,
    mySide: null,
    deadline: null,
    overdue: false,
    winnerSide: null,
    score: null,
    scheduled: null,
    mine: false,
  };
  const draw: DrawDto = {
    tournamentId: 'tr1',
    format: 'SINGLE_ELIMINATION',
    status: 'IN_PROGRESS',
    groups: [],
    knockout: [[ready]],
    thirdPlace: null,
  };
  const { myEntry: _m, ...rest } = tournament({ status: 'IN_PROGRESS' });
  const x: ClubTournamentDto = { ...rest, entries: [] };

  async function openSheet(courts: Array<{ id: string; name: string; resourceType: string }>) {
    installFakeFetch(() => ok(draw));
    // Fetched on mount, as the page does: `wrap` holds every read back.
    render(
      withIntl(
        <DataProvider>
          <SWRConfig value={{ provider: () => new Map() }}>
            <ViewerScope viewerId="u_ana">
              <AdminDraw slug="alfa" tournament={x} courts={courts} onChanged={() => {}} />
            </ViewerScope>
          </SWRConfig>
        </DataProvider>,
      ),
    );
    fireEvent.click(await screen.findByTestId('admin-draw-schedule'));
    return screen.getByRole('dialog');
  }

  it('a court club: the court wording', async () => {
    const sheet = await openSheet([{ id: 'r1', name: 'Първи', resourceType: 'COURT' }]);
    expect(within(sheet).getAllByText(d.scheduleTitle).length).toBeGreaterThan(0);
    expect(within(sheet).getByText(d.court)).toBeInTheDocument();
  });

  it('a table tennis club: tables, and the problem says so too', async () => {
    const sheet = await openSheet([{ id: 'r1', name: 'Първа', resourceType: 'TABLE' }]);
    expect(within(sheet).getAllByText(d.table.scheduleTitle).length).toBeGreaterThan(0);
    expect(within(sheet).getByText(d.table.court)).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: d.save }));
    expect(await within(sheet).findByText(d.table.scheduleProblem)).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent(/корт/i);
  });

  it('courts and tables: one wording, the list filled in', async () => {
    const sheet = await openSheet([
      { id: 'r1', name: 'Първи', resourceType: 'COURT' },
      { id: 'r2', name: 'Втора', resourceType: 'TABLE' },
    ]);
    // The title names no place («Мач на корт или зала» would misplace «в»).
    expect(within(sheet).getAllByText('Насрочване на мач').length).toBeGreaterThan(0);
    expect(within(sheet).getByText('Корт или маса')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: d.save }));
    expect(
      await within(sheet).findByText(
        d.several.scheduleProblem.replace('{anyNoun}', 'корт или маса'),
      ),
    ).toBeInTheDocument();
  });
});

describe('the fee: paid at the club, or online (#581, #651)', () => {
  const form = (props: { onlineFees: boolean; paymentsOpen?: boolean }) =>
    wrap(
      <TournamentForm
        venues={[{ id: 'v1', name: 'Алфа Кортове', sports: ['PADEL'] }]}
        initial={tournament({ entryFeeCents: 2000 })}
        busy={false}
        submitLabel="Запази"
        onSubmit={() => {}}
        onCancel={() => {}}
        {...props}
      />,
    );

  it('a club with its Stripe account connected can choose online', () => {
    form({ onlineFees: true });
    expect(screen.getByRole('radio', { name: a.form.feePaymentOnline })).toBeEnabled();
    expect(screen.getByText(a.form.feePaymentHint)).toBeInTheDocument();
  });

  it('a club without one is told to connect it', () => {
    form({ onlineFees: false });
    expect(screen.getByRole('radio', { name: a.form.feePaymentOnline })).toBeDisabled();
    expect(screen.getByText(a.form.feePaymentUnavailable)).toBeInTheDocument();
  });

  it('on a server without a Stripe key, nobody is told to connect what they cannot', () => {
    form({ onlineFees: false, paymentsOpen: false });
    expect(screen.getByRole('radio', { name: a.form.feePaymentOnline })).toBeDisabled();
    expect(screen.getByText(a.form.feePaymentNotYet)).toBeInTheDocument();
    expect(screen.queryByText(a.form.feePaymentUnavailable)).not.toBeInTheDocument();
  });
});
