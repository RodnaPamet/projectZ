import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';

import { ModerationQueue } from '@/app/(app)/platform/moderation/ModerationQueue';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { messages, withIntl } from '../helpers/intl';
import {
  fail,
  fakeResponse,
  installFakeFetch as installRawFakeFetch,
  ok,
  tick,
  type FakeCall,
  type FakeHandler,
} from '../unit/data/fake-v1';

/**
 * The moderation queue on the client data layer, against the REAL Bulgarian
 * catalogue and a fake v1.
 *
 * What matters most here is what is NOT requested. Every page of the queue the
 * server serves writes a PLATFORM_MODERATION_QUEUE_READ audit row in the
 * moderator's name, so a read SWR starts on its own — focus, reconnect, a
 * retry, the first page re-checked on "show more", a re-read after a decision —
 * is a record of something nobody did. Each test counts GETs.
 *
 * (Moved here from venue-reviews-ui.test.tsx, whose fetch stubs had no `text()`
 * and shared one SWR cache across tests; the cases it covered are all below.)
 */

const moderation = (messages as unknown as { platform: { moderation: Record<string, unknown> } })
  .platform.moderation as {
  open: string;
  refresh: string;
  more: string;
  approve: string;
  reject: string;
  rule: { label: string; option: Record<string, string> };
  resolvedElsewhere: string;
  error: Record<string, string>;
  empty: { title: string };
  reason: { label: string };
  note: { label: string };
  chat: {
    titleMessage: string;
    removeMessage: string;
    reason: Record<string, string>;
  };
  notice: {
    title: string;
    category: string;
    categories: Record<string, string>;
    notifies: string;
    noEmail: string;
    anonymous: string;
    removed: string;
  };
  picture: { title: string; uploaded: string; gone: string; remove: string };
};

const REASON = 'review moderation shift 2026-09-29';

/**
 * `GET /me/mfa` (#262), answered beside the queue's fake and NOT recorded in
 * its calls: every count below is of audited queue reads, and the status read
 * is neither audited nor a queue read. Defaults to a session that has stepped
 * up, so the queue behaves as it did before the second factor existed.
 */
type MfaState = { enrolled: boolean; stepUpExpiresAt: string | null };
const STEPPED_UP: MfaState = { enrolled: true, stepUpExpiresAt: '2099-01-01T00:00:00Z' };
let mfaState: MfaState = STEPPED_UP;
let stepUpCalls: FakeCall[] = [];

function installFakeFetch(handler: FakeHandler): FakeCall[] {
  const calls = installRawFakeFetch(handler);
  const queueFetch = globalThis.fetch;
  globalThis.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/me/mfa')) return fakeResponse(ok(mfaState));
    if (url.endsWith('/me/mfa/step-up')) {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      stepUpCalls.push({ url, method: init?.method ?? 'GET', headers: {}, body });
      if ((body as { code?: string }).code !== '123456') {
        return fakeResponse(fail(403, 'MFA_CODE_REJECTED'));
      }
      mfaState = STEPPED_UP;
      return fakeResponse(ok({ stepUpExpiresAt: STEPPED_UP.stepUpExpiresAt, method: 'totp' }));
    }
    return (queueFetch as unknown as (i: unknown, n?: RequestInit) => Promise<unknown>)(
      input,
      init,
    );
  }) as unknown as typeof fetch;
  return calls;
}

const item = (caseId: string, body: string) => ({
  subject: 'REVIEW' as const,
  caseId,
  reason: 'harassment',
  openedAt: '2026-09-29T10:00:00Z',
  scores: { harassment: 0.72, spam: 0.05 },
  review: {
    id: `r-${caseId}`,
    rating: 1,
    body,
    status: 'PENDING_REVIEW',
    createdAt: '2026-09-29T10:00:00Z',
  },
  venue: { id: 'v1', name: 'Alpha Courts' },
  club: { id: 't1', slug: 'alpha', name: 'Club Alpha' },
});

const PAGE_1 = {
  items: [item('c1', 'the owner is a thief'), item('c2', 'rude desk staff')],
  nextCursor: 'c2',
};
const PAGE_2 = { items: [item('c3', 'dirty showers')], nextCursor: null };

function queue(resolve: FakeHandler = () => ok({ caseId: 'x', status: 'RESOLVED' })) {
  return installFakeFetch((c) => {
    if (c.method === 'POST') return resolve(c);
    return ok(c.url.includes('cursor=c2') ? PAGE_2 : PAGE_1);
  });
}

function mount() {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
          <ViewerScope viewerId="usr_mod">
            <ModerationQueue />
          </ViewerScope>
        </SWRConfig>
      </DataProvider>,
    ),
  );
}

async function openQueue() {
  await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
  await userEvent.click(screen.getByRole('button', { name: moderation.open }));
  await screen.findByText('the owner is a thief');
}

async function decide(body: string, note: string, button: string) {
  const card = screen.getByText(body).closest('li')!;
  await userEvent.type(within(card).getByLabelText(moderation.note.label), note);
  await userEvent.click(within(card).getByRole('button', { name: button }));
}

const gets = <T extends { method: string }>(calls: T[]) => calls.filter((c) => c.method === 'GET');

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
  mfaState = STEPPED_UP;
  stepUpCalls = [];
});

describe('opening the queue', () => {
  it('reads nothing without a reason long enough to record', async () => {
    const calls = queue();
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), 'short');

    expect(screen.getByRole('button', { name: moderation.open })).toBeDisabled();
    await act(tick);
    expect(calls).toHaveLength(0);
  });

  it('reads ONE page, with the reason and the viewer, and shows the case', async () => {
    const calls = queue();
    mount();
    await openQueue();

    expect(gets(calls)).toHaveLength(1);
    expect(calls[0]!.url).toContain('reason=review+moderation+shift');
    expect(calls[0]!.headers['x-playerz-viewer']).toBe('usr_mod');
    expect(screen.getAllByText('Alpha Courts')).toHaveLength(2);
    expect(screen.getAllByText('72%')).toHaveLength(2);
  });

  it('says plainly when the grant lacks the capability', async () => {
    installFakeFetch(() => fail(403, 'PLATFORM_CAPABILITY_REQUIRED'));
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      moderation.error.PLATFORM_CAPABILITY_REQUIRED!,
    );
  });
});

describe('nothing reads on its own', () => {
  it('a focus or a reconnect issues no GET', async () => {
    const calls = queue();
    mount();
    await openQueue();

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(gets(calls)).toHaveLength(1);
  });

  it('a failed read is not retried', async () => {
    const calls = installFakeFetch(() => fail(503, 'MODERATION_UNAVAILABLE'));
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    await screen.findByRole('alert');

    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(gets(calls)).toHaveLength(1);
  });

  it('"show more" issues exactly one GET — the next page, not page one again', async () => {
    const calls = queue();
    mount();
    await openQueue();

    await userEvent.click(screen.getByRole('button', { name: moderation.more }));
    await screen.findByText('dirty showers');

    expect(gets(calls).map((c) => c.url)).toEqual([
      expect.not.stringContaining('cursor='),
      expect.stringContaining('cursor=c2'),
    ]);
    expect(screen.queryByRole('button', { name: moderation.more })).not.toBeInTheDocument();
  });

  it('"refresh" goes back to page one with exactly one GET', async () => {
    const calls = queue();
    mount();
    await openQueue();
    await userEvent.click(screen.getByRole('button', { name: moderation.more }));
    await screen.findByText('dirty showers');

    await userEvent.click(screen.getByRole('button', { name: moderation.refresh }));
    await waitFor(() => expect(gets(calls)).toHaveLength(3));
    await act(tick);

    expect(gets(calls)).toHaveLength(3);
    expect(gets(calls)[2]!.url).not.toContain('cursor=');
  });
});

describe('deciding', () => {
  it('a refusal names the rule the author will read: the category to start with, or the one picked (#714)', async () => {
    const calls = queue();
    mount();
    await openQueue();

    const card = screen.getByText('the owner is a thief').closest('li')!;
    const rules = within(card).getByRole('radiogroup', { name: moderation.rule.label });
    // The classifier's category is chosen to start with.
    expect(within(rules).getByLabelText(moderation.rule.option.harassment!)).toBeChecked();
    await userEvent.click(within(rules).getByLabelText(moderation.rule.option.personal_data!));
    await decide('the owner is a thief', 'names his home address', moderation.reject);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toEqual({
      decision: 'REJECT',
      note: 'names his home address',
      rule: 'personal_data',
    });
  });

  it('approving removes the card at once and re-reads nothing', async () => {
    const calls = queue();
    mount();
    await openQueue();

    expect(screen.getAllByRole('button', { name: moderation.approve })[0]).toBeDisabled();
    await decide('the owner is a thief', 'honest criticism, not abuse', moderation.approve);

    await waitFor(() => expect(screen.queryByText('the owner is a thief')).not.toBeInTheDocument());
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/v1/platform/moderation/cases/c1/resolve');
    expect(post.body).toEqual({ decision: 'APPROVE', note: 'honest criticism, not abuse' });
    expect(post.headers['x-playerz-viewer']).toBe('usr_mod');

    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(gets(calls)).toHaveLength(1);
    expect(screen.getByText('rude desk staff')).toBeInTheDocument();
  });

  it('after a decision, "show more" still reads only the next page, and the case stays gone', async () => {
    const calls = queue();
    mount();
    await openQueue();
    await decide('the owner is a thief', 'honest criticism, not abuse', moderation.approve);
    await waitFor(() => expect(screen.queryByText('the owner is a thief')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: moderation.more }));
    await screen.findByText('dirty showers');

    expect(gets(calls)).toHaveLength(2);
    expect(screen.queryByText('the owner is a thief')).not.toBeInTheDocument();
  });

  it('CASE_ALREADY_RESOLVED: the card stays gone, and the queue says why', async () => {
    const calls = queue(() => fail(409, 'CASE_ALREADY_RESOLVED'));
    mount();
    await openQueue();
    await decide('the owner is a thief', 'posted by a rival club', moderation.approve);

    expect(await screen.findByRole('status')).toHaveTextContent(moderation.resolvedElsewhere);
    expect(screen.queryByText('the owner is a thief')).not.toBeInTheDocument();
    expect(gets(calls)).toHaveLength(1);
  });

  it('any other failure puts the card back, says why on it, and keeps the note', async () => {
    const calls = queue(() => fail(404, 'CASE_NOT_FOUND'));
    mount();
    await openQueue();
    await decide('the owner is a thief', 'posted by a rival club', moderation.approve);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(moderation.error.CASE_NOT_FOUND!);
    const card = screen.getByText('the owner is a thief').closest('li')!;
    expect(within(card).getByRole('alert')).toBe(alert);
    expect(within(card).getByLabelText(moderation.note.label)).toHaveValue(
      'posted by a rival club',
    );
    expect(gets(calls)).toHaveLength(1);
  });

  it('a 409 that is NOT "already resolved" rolls back too', async () => {
    queue(() => fail(409, 'IDEMPOTENCY_RACE'));
    mount();
    await openQueue();
    await decide('the owner is a thief', 'posted by a rival club', moderation.approve);

    expect(await screen.findByRole('alert')).toHaveTextContent(moderation.error.UNKNOWN!);
    expect(screen.getByText('the owner is a thief')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('the second factor (#262)', () => {
  const stepUp = (messages as unknown as { platform: { stepUp: Record<string, string> } }).platform
    .stepUp as { codeLabel: string; submit: string };

  it('asks for a code up front when this session has not stepped up', async () => {
    mfaState = { enrolled: true, stepUpExpiresAt: null };
    const calls = queue();
    mount();

    expect(await screen.findByLabelText(stepUp.codeLabel)).toBeInTheDocument();
    // Asking reads nothing from the queue.
    expect(gets(calls)).toHaveLength(0);
  });

  it('tells a moderator who has not enrolled where to go', async () => {
    mfaState = { enrolled: false, stepUpExpiresAt: null };
    queue();
    mount();

    const link = await screen.findByRole('link', {
      name: (messages as unknown as { platform: { stepUp: { enrolLink: string } } }).platform.stepUp
        .enrolLink,
    });
    expect(link).toHaveAttribute('href', '/platform/security');
    // And no reason field or greyed "open" under it, with nothing saying why
    // it is grey (audit M04): there is nothing to open until enrolment.
    expect(screen.queryByLabelText(moderation.reason.label)).toBeNull();
    expect(screen.queryByRole('button', { name: moderation.open })).toBeNull();
  });

  it('a read refused with STEP_UP_REQUIRED asks for a code, then reads again once — and only then', async () => {
    let stepped = false;
    const calls = installFakeFetch((c) => {
      if (c.method === 'POST') return ok({});
      return stepped ? ok(PAGE_1) : fail(403, 'STEP_UP_REQUIRED');
    });
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));

    const field = await screen.findByLabelText(stepUp.codeLabel);
    expect(gets(calls)).toHaveLength(1);

    stepped = true;
    await userEvent.type(field, '123456');
    await userEvent.click(screen.getByRole('button', { name: stepUp.submit }));

    await screen.findByText('the owner is a thief');
    expect(stepUpCalls).toHaveLength(1);
    expect(stepUpCalls[0]!.body).toEqual({ code: '123456' });
    expect(gets(calls)).toHaveLength(2);
  });

  it('a decision refused with STEP_UP_REQUIRED keeps its card and its note', async () => {
    queue(() => fail(403, 'STEP_UP_REQUIRED'));
    mount();
    await openQueue();

    await decide('the owner is a thief', 'abusive and unfounded', moderation.approve);

    expect(await screen.findByLabelText(stepUp.codeLabel)).toBeInTheDocument();
    const card = screen.getByText('the owner is a thief').closest('li')!;
    expect(within(card).getByLabelText(moderation.note.label)).toHaveValue('abusive and unfounded');
    expect(within(card).getByRole('alert')).toHaveTextContent(moderation.error.STEP_UP_REQUIRED!);
  });
});

describe('a reported message (#375)', () => {
  const chat = {
    subject: 'CHAT_MESSAGE' as const,
    caseId: 'm1',
    reason: 'user_report',
    openedAt: '2026-10-10T10:00:00Z',
    conversation: { id: 'cv1', kind: 'player' as const, club: null, game: null, closed: false },
    messages: [
      {
        id: 'a',
        from: { name: 'Ана', deleted: false, clubName: null },
        body: 'Здравейте',
        deleted: false,
        createdAt: '2026-10-10T09:00:00Z',
        reported: false,
      },
      {
        id: 'b',
        from: { name: 'Борис', deleted: false, clubName: null },
        body: 'ти си никой',
        deleted: false,
        createdAt: '2026-10-10T09:01:00Z',
        reported: true,
      },
    ],
    reports: [{ reason: 'abuse — обижда ме', at: '2026-10-10T09:02:00Z' }],
  };

  it('shows the conversation, the reported line marked, what the report said, and removes it through its own route', async () => {
    const calls = installFakeFetch((c) =>
      c.method === 'POST'
        ? ok({ caseId: 'm1', status: 'REJECTED', removed: 'message' })
        : ok({ items: [chat], nextCursor: null }),
    );
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    const card = await screen.findByTestId('moderation-chat-case');

    expect(card).toHaveTextContent(moderation.chat.titleMessage);
    expect(card).toHaveTextContent(`${moderation.chat.reason.abuse} — обижда ме`);
    expect(card.querySelector('[data-reported="true"]')).toHaveTextContent('ти си никой');

    await userEvent.type(
      within(card).getByLabelText(moderation.note.label),
      'insults, removed per policy',
    );
    await userEvent.click(
      within(card).getByRole('button', { name: moderation.chat.removeMessage }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.url).toBe(
        '/api/v1/platform/moderation/message-cases/m1/resolve',
      ),
    );
  });

  it('a game chat says so, with the venue and the game’s time at the club (#512)', async () => {
    const game = {
      ...chat,
      conversation: {
        id: 'cv2',
        kind: 'game' as const,
        club: null,
        // 19:00–20:30 in Sofia, summer time (UTC+3).
        game: {
          venueName: 'Алфа Кортове',
          startTs: '2026-10-09T16:00:00Z',
          endTs: '2026-10-09T17:30:00Z',
          timezone: 'Europe/Sofia',
        },
        closed: false,
      },
    };
    installFakeFetch(() => ok({ items: [game], nextCursor: null }));
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    const card = await screen.findByTestId('moderation-chat-case');

    expect(card).toHaveTextContent('Чат на игра в Алфа Кортове');
    expect(card).toHaveTextContent('19:00');
    expect(card).toHaveTextContent('20:30');
    expect(card).not.toHaveTextContent('Разговор между играчи');
  });

  it('a reported game note says where and when the game is, and is removed through the same route (#526)', async () => {
    const note = {
      ...chat,
      subject: 'OPEN_GAME_NOTE' as const,
      caseId: 'n1',
      conversation: {
        id: 'g1',
        kind: 'game' as const,
        club: null,
        game: {
          venueName: 'Алфа Кортове',
          startTs: '2026-10-09T16:00:00Z',
          endTs: '2026-10-09T17:30:00Z',
          timezone: 'Europe/Sofia',
        },
        closed: false,
      },
      messages: [
        {
          id: 'g1',
          from: { name: 'Иван', deleted: false, clubName: null },
          body: 'Само за сериозни играчи!!!',
          deleted: false,
          createdAt: '2026-10-08T09:00:00Z',
          reported: true,
        },
      ],
    };
    const calls = installFakeFetch((c) =>
      c.method === 'POST'
        ? ok({ caseId: 'n1', status: 'REJECTED', removed: 'note' })
        : ok({ items: [note], nextCursor: null }),
    );
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    const card = await screen.findByTestId('moderation-chat-case');

    expect(card).toHaveTextContent('Сигнал за бележка към игра');
    expect(card).toHaveTextContent('Бележка към игра в Алфа Кортове');
    expect(card).toHaveTextContent('19:00');
    expect(card.querySelector('[data-reported="true"]')).toHaveTextContent(
      'Само за сериозни играчи!!!',
    );

    await userEvent.type(within(card).getByLabelText(moderation.note.label), 'insulting, removed');
    await userEvent.click(within(card).getByRole('button', { name: 'Премахни бележката' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.url).toBe(
        '/api/v1/platform/moderation/message-cases/n1/resolve',
      ),
    );
  });
});

describe('a reported profile picture (#668)', () => {
  it('shows the picture as it is now, the player and the reports, and is removed through the message route', async () => {
    const picture = {
      subject: 'PROFILE' as const,
      caseId: 'pp1',
      reason: 'user_report',
      openedAt: '2026-12-22T10:00:00Z',
      player: { id: 'u2', name: 'Мария', deleted: false },
      pictureUrl: 'https://media.playerz.test/avatars/u2/upload-x.webp',
      pictureSource: 'upload',
      reports: [{ reason: 'inappropriate — грозно', at: '2026-12-22T10:00:00Z' }],
    };
    const calls = installFakeFetch((c) =>
      c.method === 'POST'
        ? ok({ caseId: 'pp1', status: 'REJECTED', removed: 'picture' })
        : ok({ items: [picture], nextCursor: null }),
    );
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    const card = await screen.findByTestId('moderation-picture-case');

    expect(card).toHaveTextContent(moderation.picture.title);
    expect(card).toHaveTextContent('Мария');
    expect(card).toHaveTextContent(moderation.picture.uploaded);
    expect(card).toHaveTextContent('Неподходящо съдържание');
    expect(card).toHaveTextContent('грозно');
    expect(within(card).getByTestId('initials-avatar-image')).toHaveAttribute(
      'src',
      picture.pictureUrl,
    );

    await userEvent.type(within(card).getByLabelText(moderation.note.label), 'offensive, removed');
    await userEvent.click(within(card).getByRole('button', { name: moderation.picture.remove }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.url).toBe(
        '/api/v1/platform/moderation/message-cases/pp1/resolve',
      ),
    );
    // A picture's decision names no rule: that is a review author's.
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      decision: 'REJECT',
      note: 'offensive, removed',
    });
  });

  it('a picture already gone says so', async () => {
    installFakeFetch(() =>
      ok({
        items: [
          {
            subject: 'PROFILE',
            caseId: 'pp2',
            reason: 'user_report',
            openedAt: '2026-12-22T10:00:00Z',
            player: { id: 'u3', name: null, deleted: true },
            pictureUrl: null,
            pictureSource: null,
            reports: [{ reason: 'abuse', at: '2026-12-22T10:00:00Z' }],
          },
        ],
        nextCursor: null,
      }),
    );
    mount();
    await userEvent.type(screen.getByLabelText(moderation.reason.label), REASON);
    await userEvent.click(screen.getByRole('button', { name: moderation.open }));
    const card = await screen.findByTestId('moderation-picture-case');
    expect(within(card).getByTestId('moderation-picture-gone')).toHaveTextContent(
      moderation.picture.gone,
    );
    expect(card).toHaveTextContent(messages.common.deletedUser);
  });
});

describe('a review of a coach (#551)', () => {
  it('names the coach where a venue review names the venue, and is decided through the review route', async () => {
    const coachCase = {
      subject: 'COACH_REVIEW' as const,
      caseId: 'cc1',
      reason: 'user_report',
      openedAt: '2026-10-14T10:00:00Z',
      scores: {},
      review: {
        id: 'cr1',
        rating: 1,
        body: 'the coach was late',
        status: 'PUBLISHED',
        createdAt: '2026-10-14T09:00:00Z',
      },
      coach: { name: 'Иван Петров', slug: 'ivan-petrov' },
      club: { id: 't1', slug: 'alpha', name: 'Club Alpha' },
    };
    const calls = installFakeFetch((c) => {
      if (c.method === 'POST') return ok({ caseId: 'cc1', status: 'APPROVED' });
      return ok({ items: [item('c1', 'the owner is a thief'), coachCase], nextCursor: null });
    });
    mount();
    await openQueue();
    const card = screen.getByText('the coach was late').closest('li')!;
    expect(card).toHaveTextContent('Отзив за треньор: Иван Петров');
    expect(card).toHaveTextContent('Club Alpha');
    await decide('the coach was late', 'a fair complaint, stays up', moderation.approve);
    await waitFor(() => expect(screen.queryByText('the coach was late')).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'POST')!.url).toBe(
      '/api/v1/platform/moderation/cases/cc1/resolve',
    );
  });
});

describe('a notice of illegal content (#715)', () => {
  const noticeCase = (email: string | null) => ({
    subject: 'ILLEGAL_CONTENT_NOTICE' as const,
    caseId: 'n1',
    reason: 'dsa_notice',
    openedAt: '2026-12-22T10:00:00Z',
    notice: {
      id: 'notice1',
      contentUrl: 'https://playerz.bg/clubs/alpha',
      category: 'intellectualProperty',
      explanation: 'my photo used without a licence',
      notifier: { name: email ? 'Мария' : null, email },
      locale: 'bg',
      createdAt: '2026-12-22T10:00:00Z',
    },
  });

  it('shows where, its kind, why and who, and is decided through its own route', async () => {
    const n = moderation.notice;
    const calls = installFakeFetch((c) => {
      if (c.method === 'POST') return ok({ caseId: 'n1', status: 'REJECTED', notified: true });
      return ok({
        items: [item('c1', 'the owner is a thief'), noticeCase('maria@example.test')],
        nextCursor: null,
      });
    });
    mount();
    await openQueue();
    const card = screen.getByTestId('moderation-notice-case');
    expect(card).toHaveTextContent(n.title);
    expect(card).toHaveTextContent(
      n.category.replace('{category}', n.categories.intellectualProperty),
    );
    expect(within(card).getByTestId('notice-url')).toHaveTextContent(
      'https://playerz.bg/clubs/alpha',
    );
    expect(card).toHaveTextContent('my photo used without a licence');
    expect(within(card).getByTestId('notice-sender')).toHaveTextContent('maria@example.test');
    expect(card).toHaveTextContent(n.notifies);

    await decide(
      'my photo used without a licence',
      'removed the photo from the club page',
      n.removed,
    );
    await waitFor(() =>
      expect(screen.queryByText('my photo used without a licence')).not.toBeInTheDocument(),
    );
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/v1/platform/moderation/notice-cases/n1/resolve');
    // No rule: that is what a review's author reads, and a notice has none.
    expect(post.body).toEqual({ decision: 'REJECT', note: 'removed the photo from the club page' });
  });

  it('sits beside a reported picture (#668), and each is decided through its own route', async () => {
    const picture = {
      subject: 'PROFILE' as const,
      caseId: 'pp1',
      reason: 'user_report',
      openedAt: '2026-12-22T11:00:00Z',
      player: { id: 'u2', name: 'Мария', deleted: false },
      pictureUrl: 'https://media.playerz.test/avatars/u2/upload-x.webp',
      pictureSource: 'upload',
      reports: [{ reason: 'inappropriate', at: '2026-12-22T11:00:00Z' }],
    };
    const calls = installFakeFetch((c) => {
      if (c.method === 'POST') return ok({ caseId: 'x', status: 'REJECTED' });
      return ok({
        items: [item('c1', 'the owner is a thief'), noticeCase('maria@example.test'), picture],
        nextCursor: null,
      });
    });
    mount();
    await openQueue();
    const noticeCard = screen.getByTestId('moderation-notice-case');
    const pictureCard = screen.getByTestId('moderation-picture-case');

    await userEvent.type(
      within(noticeCard).getByLabelText(moderation.note.label),
      'removed the photo from the club page',
    );
    await userEvent.click(
      within(noticeCard).getByRole('button', { name: moderation.notice.removed }),
    );
    await userEvent.type(
      within(pictureCard).getByLabelText(moderation.note.label),
      'offensive, removed',
    );
    await userEvent.click(
      within(pictureCard).getByRole('button', { name: moderation.picture.remove }),
    );
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([
        '/api/v1/platform/moderation/notice-cases/n1/resolve',
        '/api/v1/platform/moderation/message-cases/pp1/resolve',
      ]),
    );
    // The review was left alone, and its card stays.
    expect(screen.getByText('the owner is a thief')).toBeInTheDocument();
  });

  it('an anonymous notice says nobody will be told', async () => {
    installFakeFetch(() =>
      ok({ items: [item('c1', 'the owner is a thief'), noticeCase(null)], nextCursor: null }),
    );
    mount();
    await openQueue();
    const card = screen.getByTestId('moderation-notice-case');
    expect(within(card).getByTestId('notice-sender')).toHaveTextContent(
      moderation.notice.anonymous,
    );
    expect(card).toHaveTextContent(moderation.notice.noEmail);
  });
});
