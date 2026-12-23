import { randomUUID } from 'node:crypto';

import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';

import { GET as listRoute } from '@/app/api/v1/platform/moderation/cases/route';
import { POST as resolveReviewRoute } from '@/app/api/v1/platform/moderation/cases/[id]/resolve/route';
import { POST as resolveRoute } from '@/app/api/v1/platform/moderation/notice-cases/[id]/resolve/route';
import {
  NOTICE_EMAIL_RATE_LIMIT,
  NOTICE_RATE_LIMIT,
  submitIllegalContentNotice,
} from '@/app-layer/usecases/illegal-content-notices';
import { drainEmailOutbox } from '@/app-layer/usecases/notification-outbox';
import { sweepRetention } from '@/app-layer/usecases/retention-sweep';
import { createUserSession, newSessionSecret } from '@/lib/auth/sessions';
import type { EmailProvider, OutgoingEmail } from '@/lib/email/provider';
import { clearAllRateLimits } from '@/lib/security/rate-limit';

import { enrolAndStepUp } from '../helpers/mfa';
import { prismaTestClient, resetDatabase } from '../helpers/db';
import { asAppSuperuser, asAppUserAs } from '../helpers/rls';

/**
 * NOTICES OF ILLEGAL CONTENT FROM ANYONE (#715, DSA Art. 16), against a real
 * database:
 *
 *   - the public form's back end: no account, zod on every field, the content
 *     on playerz.bg, a name and an email except for child sexual abuse
 *     material, the statement of good faith, the honeypot, the per-IP and
 *     per-address rate limits;
 *   - the notice, its OPEN case and the receipt are written together, and the
 *     drain sends the receipt to the address on the notice, repeating nothing
 *     the sender wrote, not even the content's address;
 *   - the notice in the platform queue, with its kind, through the real route;
 *     the decision through its own route, audited, emailed to the sender, and
 *     never through the reviews' route, which would tell nobody;
 *   - the retention sweep clears the sender's contact 6 months after the
 *     decision, and never before.
 */

const db = prismaTestClient();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REASON = 'notice queue shift 2026-12-22';
const NOTE = 'checked the page, the photo is a third party without consent';

const valid = {
  contentUrl: '  https://playerz.bg/clubs/demo  ',
  category: 'privacy',
  explanation: 'Публикувана е моя снимка без съгласието ми.',
  name: ' Мария Иванова ',
  email: 'maria@example.test',
  goodFaith: true,
  website: '',
};

/** A fresh IP per test, so the limiter never carries over. */
let ip: string;
const submit = (input: Record<string, unknown>, at = ip, locale = 'bg') =>
  submitIllegalContentNotice(input, { clientIp: at, locale });

const notices = () =>
  asAppSuperuser(db, (tx) => tx.illegalContentNotice.findMany({ orderBy: { createdAt: 'asc' } }));
const cases = () =>
  asAppSuperuser(db, (tx) =>
    tx.moderationCase.findMany({ where: { subjectType: 'ILLEGAL_CONTENT_NOTICE' } }),
  );
const outbox = () =>
  asAppSuperuser(db, (tx) =>
    tx.emailOutbox.findMany({ where: { category: 'notice' }, orderBy: { createdAt: 'asc' } }),
  );

function recorder() {
  const sent: OutgoingEmail[] = [];
  const provider: EmailProvider = {
    name: 'resend',
    send: async (m) => {
      sent.push(m);
      return { ok: true, messageId: 'm' };
    },
  };
  return { sent, provider };
}

beforeEach(async () => {
  await resetDatabase(db);
  await clearAllRateLimits();
  ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
});

describe('the public notice form (#715)', () => {
  it('takes a notice with no account: the notice, its open case and a receipt, together', async () => {
    const result = await submit(valid);
    expect(result).toEqual({ ok: true, reference: expect.any(String), receipt: true });
    if (!result.ok) throw new Error('unreachable');

    const [notice] = await notices();
    expect(notice).toMatchObject({
      id: result.reference,
      contentUrl: 'https://playerz.bg/clubs/demo',
      category: 'privacy',
      explanation: valid.explanation,
      notifierName: 'Мария Иванова',
      notifierEmail: 'maria@example.test',
      goodFaith: true,
      locale: 'bg',
      contactErasedAt: null,
    });
    expect(await cases()).toEqual([
      expect.objectContaining({
        tenantId: null,
        subjectId: notice!.id,
        status: 'OPEN',
        reason: 'dsa_notice',
        reportedByUserId: null,
      }),
    ]);

    // The receipt holds no address: the drain reads the notice's, at send time.
    const [receipt] = await outbox();
    expect(receipt).toMatchObject({
      userId: null,
      kind: 'NOTICE_RECEIVED',
      refType: 'illegal_content_notice',
      refId: notice!.id,
      status: 'PENDING',
    });
    expect(JSON.stringify(receipt)).not.toContain('maria@example.test');

    const { sent, provider } = recorder();
    await drainEmailOutbox({ provider });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('maria@example.test');
    expect(sent[0]!.subject).toBe('Получихме сигнала ви');
    expect(sent[0]!.text).toContain(notice!.id);
    // Nothing the sender wrote, the address included: only its host is ours,
    // and its path could say anything, so the form cannot mail strangers prose.
    expect(sent[0]!.text).not.toContain('clubs/demo');
    expect(sent[0]!.text).not.toContain('снимка');
    expect(sent[0]!.text).not.toContain('Мария');
  });

  it('nobody can read or write a notice as app_user', async () => {
    await submit(valid);
    const someone = randomUUID();
    await expect(
      asAppUserAs(db, '', someone, (tx) => tx.illegalContentNotice.findMany()),
    ).rejects.toThrow();
  });

  it('refuses what Art. 16 needs and is missing, field by field, and stores nothing', async () => {
    expect(
      await submit({ ...valid, contentUrl: '', category: '', explanation: '', goodFaith: false }),
    ).toEqual({
      ok: false,
      code: 'invalid',
      fieldErrors: {
        contentUrl: 'required',
        category: 'required',
        explanation: 'required',
        goodFaith: 'goodFaith',
      },
    });
    expect(await submit({ ...valid, contentUrl: 'https://example.com/x' })).toMatchObject({
      fieldErrors: { contentUrl: 'url' },
    });
    expect(await submit({ ...valid, contentUrl: 'javascript:alert(1)' })).toMatchObject({
      fieldErrors: { contentUrl: 'url' },
    });
    expect(
      await submit({ ...valid, contentUrl: 'https://user:pw@playerz.bg.evil.test/' }),
    ).toMatchObject({ fieldErrors: { contentUrl: 'url' } });
    expect(await submit({ ...valid, explanation: 'лошо' })).toMatchObject({
      fieldErrors: { explanation: 'tooShort' },
    });
    expect(await submit({ ...valid, category: 'gossip' })).toMatchObject({
      fieldErrors: { category: 'required' },
    });
    expect(await submit({ ...valid, name: ' ', email: 'not-an-email' })).toMatchObject({
      fieldErrors: { name: 'required', email: 'email' },
    });
    expect(await submit({ ...valid, name: undefined, email: undefined })).toMatchObject({
      fieldErrors: { name: 'required', email: 'required' },
    });
    expect(await notices()).toEqual([]);
    expect(await cases()).toEqual([]);
  });

  it('a notice about child sexual abuse material may come with no name and no email', async () => {
    const result = await submit({ ...valid, category: 'csam', name: '', email: '' });
    expect(result).toEqual({ ok: true, reference: expect.any(String), receipt: false });
    const [notice] = await notices();
    expect(notice).toMatchObject({ category: 'csam', notifierName: null, notifierEmail: null });
    expect(await cases()).toHaveLength(1);
    // No address, no receipt.
    expect(await outbox()).toEqual([]);
  });

  it('a filled honeypot looks like a success and writes nothing', async () => {
    const result = await submit({ ...valid, website: 'http://spam.test' });
    expect(result).toMatchObject({ ok: true });
    expect(await notices()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });

  it('rate-limits one client address, and leaves another alone', async () => {
    for (let i = 0; i < NOTICE_RATE_LIMIT.maxAttempts; i++) {
      expect(await submit({ ...valid, email: `n${i}@example.test` })).toMatchObject({ ok: true });
    }
    expect(await submit({ ...valid, email: 'late@example.test' })).toEqual({
      ok: false,
      code: 'rateLimited',
    });
    expect(await submit(valid, '192.0.2.77')).toMatchObject({ ok: true });
    expect(await notices()).toHaveLength(NOTICE_RATE_LIMIT.maxAttempts + 1);
  });

  it('rate-limits receipts to one address, whichever client addresses send them', async () => {
    for (let i = 0; i < NOTICE_EMAIL_RATE_LIMIT.maxAttempts; i++) {
      expect(
        await submit({ ...valid, email: 'Target@Example.test' }, `192.0.2.${i + 1}`),
      ).toMatchObject({
        ok: true,
      });
    }
    expect(await submit({ ...valid, email: 'target@example.test' }, '192.0.2.200')).toEqual({
      ok: false,
      code: 'rateLimitedAddress',
    });
  });
});

// ─── The platform queue and the decision ────────────────────────────────

const uid = (prefix: string) => `${prefix}${randomUUID().replace(/-/g, '').slice(0, 21)}`;

async function moderator(): Promise<string> {
  const admin = uid('cadm');
  const granter = uid('cgrn');
  await asAppSuperuser(db, async (tx) => {
    await tx.$executeRawUnsafe(
      `INSERT INTO app_user (id,email,"createdAt","updatedAt")
       VALUES ($1,$2,now(),now()), ($3,$4,now(),now())`,
      admin,
      `${admin}@test.invalid`,
      granter,
      `${granter}@test.invalid`,
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO platform_admin_grant
         (id,"userId","grantedByUserId",reason,capabilities,"expiresAt")
       VALUES ($1,$2,$3,'notice moderation rota','{REVIEW_MODERATE}'::"PlatformCapability"[], now() + interval '7 days')`,
      uid('cg'),
      admin,
      granter,
    );
  });
  const { userSessionId, sessionVersion } = await createUserSession({
    userId: admin,
    sessionSecret: newSessionSecret(),
    expiresAt: new Date(Date.now() + HOUR),
  });
  const bearer = await encode({
    secret: process.env.NEXTAUTH_SECRET!,
    maxAge: 900,
    token: { sub: admin, userSessionId, sessionVersion },
  });
  await enrolAndStepUp(bearer);
  return bearer;
}

type NoticeItem = {
  subject: string;
  caseId: string;
  notice: {
    id: string;
    contentUrl: string;
    category: string;
    explanation: string;
    notifier: { name: string | null; email: string | null };
    locale: string;
  };
};

async function queue(bearer: string): Promise<NoticeItem[]> {
  const res = await listRoute(
    new NextRequest(
      `http://t/api/v1/platform/moderation/cases?${new URLSearchParams({ reason: REASON })}`,
      { headers: { authorization: `Bearer ${bearer}` } },
    ),
    {},
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: { items: NoticeItem[] } }).data.items;
}

async function decide(bearer: string, caseId: string, decision: string, note = NOTE) {
  const res = await resolveRoute(
    new NextRequest(`http://t/api/v1/platform/moderation/notice-cases/${caseId}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ decision, note }),
    }),
    { params: Promise.resolve({ id: caseId }) },
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('notices in the platform moderation queue (#715)', () => {
  it('shows the notice with its kind and sender, and a decision tells the sender', async () => {
    const bearer = await moderator();
    const sent = await submit({ ...valid, category: 'intellectualProperty' }, ip, 'en');
    if (!sent.ok) throw new Error('not stored');

    const items = await queue(bearer);
    expect(items).toEqual([
      {
        subject: 'ILLEGAL_CONTENT_NOTICE',
        caseId: expect.any(String),
        reason: 'dsa_notice',
        openedAt: expect.any(String),
        notice: {
          id: sent.reference,
          contentUrl: 'https://playerz.bg/clubs/demo',
          category: 'intellectualProperty',
          explanation: valid.explanation,
          notifier: { name: 'Мария Иванова', email: 'maria@example.test' },
          locale: 'en',
          createdAt: expect.any(String),
        },
      },
    ]);
    const caseId = items[0]!.caseId;

    // The note is the audit reason: too short is refused before anything moves.
    expect((await decide(bearer, caseId, 'REJECT', 'short')).status).toBe(400);
    expect((await decide(bearer, caseId, 'MAYBE')).status).toBe(400);

    const decided = await decide(bearer, caseId, 'REJECT');
    expect(decided).toEqual({
      status: 200,
      json: { data: { caseId, status: 'REJECTED', notified: true } },
    });
    expect((await decide(bearer, caseId, 'APPROVE')).json).toMatchObject({
      error: { code: 'CASE_ALREADY_RESOLVED' },
    });
    expect(await queue(bearer)).toEqual([]);

    const audit = await asAppSuperuser(db, (tx) =>
      tx.platformAuditEntry.findMany({ where: { action: 'PLATFORM_NOTICE_REMOVED' } }),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entityId: caseId, reason: NOTE });

    // Receipt and decision, in the language the form was read in.
    const { sent: mails, provider } = recorder();
    await drainEmailOutbox({ provider });
    // Both go out; the outbox drains in no promised order.
    expect(mails.map((m) => [m.to, m.subject]).sort()).toEqual([
      ['maria@example.test', 'The decision on your notice'],
      ['maria@example.test', 'We received your notice'],
    ]);
    const decision = mails.find((m) => m.subject === 'The decision on your notice')!.text;
    expect(decision).toContain(sent.reference);
    expect(decision).not.toContain('clubs/demo');
    expect(decision).toContain('we removed the content or restricted access to it');
    expect(decision).toContain('no automated means');
    expect(decision).toContain('privacy@playerz.bg');
    // The moderator's note stays with the case.
    expect(decision).not.toContain(NOTE);
  });

  it('this route decides notices only: another kind of case is not found', async () => {
    const bearer = await moderator();
    const other = await asAppSuperuser(db, (tx) =>
      tx.moderationCase.create({
        data: { subjectType: 'CHAT_MESSAGE', subjectId: 'm1', reason: 'user_report' },
      }),
    );
    const res = await decide(bearer, other.id, 'APPROVE');
    expect(res.status).toBe(404);
    expect(res.json).toMatchObject({ error: { code: 'CASE_NOT_FOUND' } });
  });

  it('the reviews’ route does not decide a notice: not found, and the case stays open', async () => {
    const bearer = await moderator();
    const sent = await submit(valid);
    if (!sent.ok) throw new Error('not stored');
    const [open] = await cases();
    // Closed there, it would be audited as a review's decision and the sender
    // never told: that route has no notice to send.
    const res = await resolveReviewRoute(
      new NextRequest(`http://t/api/v1/platform/moderation/cases/${open!.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ decision: 'REJECT', note: NOTE }),
      }),
      { params: Promise.resolve({ id: open!.id }) },
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'CASE_NOT_FOUND' } });
    expect(await cases()).toEqual([expect.objectContaining({ id: open!.id, status: 'OPEN' })]);
    const audit = await asAppSuperuser(db, (tx) =>
      tx.platformAuditEntry.count({ where: { entityId: open!.id } }),
    );
    expect(audit).toBe(0);
    // It still decides on its own route, and the sender hears of it.
    expect((await decide(bearer, open!.id, 'APPROVE')).json).toMatchObject({
      data: { status: 'APPROVED', notified: true },
    });
  });

  it('an anonymous notice is decided with nobody to tell', async () => {
    const bearer = await moderator();
    await submit({ ...valid, category: 'csam', name: '', email: '' });
    const [item] = await queue(bearer);
    expect(item!.notice.notifier).toEqual({ name: null, email: null });
    expect((await decide(bearer, item!.caseId, 'APPROVE')).json).toMatchObject({
      data: { status: 'APPROVED', notified: false },
    });
    expect(await outbox()).toEqual([]);
  });
});

describe('the sender’s contact is kept only as long as needed (#715)', () => {
  it('is cleared 6 months after the decision, never while the notice is open or recent', async () => {
    const ids: Record<string, string> = {};
    for (const key of ['open', 'recent', 'old']) {
      const r = await submit({ ...valid, email: `${key}@example.test` });
      if (!r.ok) throw new Error('not stored');
      ids[key] = r.reference;
    }
    // Every notice is old; only two are decided, one long ago.
    await asAppSuperuser(db, async (tx) => {
      await tx.illegalContentNotice.updateMany({
        data: { createdAt: new Date(Date.now() - 400 * DAY) },
      });
      await tx.moderationCase.updateMany({
        where: { subjectId: ids.recent },
        data: { status: 'APPROVED', resolvedAt: new Date(Date.now() - 30 * DAY) },
      });
      await tx.moderationCase.updateMany({
        where: { subjectId: ids.old },
        data: { status: 'REJECTED', resolvedAt: new Date(Date.now() - 200 * DAY) },
      });
    });

    const result = await sweepRetention();
    expect(result.anonymised.noticeContacts).toBe(1);
    expect(result.deleted.notices).toBe(0);

    const byId = new Map((await notices()).map((n) => [n.id, n]));
    expect(byId.get(ids.old!)).toMatchObject({
      notifierName: null,
      notifierEmail: null,
      contactErasedAt: expect.any(Date),
      explanation: valid.explanation,
    });
    expect(byId.get(ids.open!)).toMatchObject({ notifierEmail: 'open@example.test' });
    expect(byId.get(ids.recent!)).toMatchObject({ notifierEmail: 'recent@example.test' });

    // A receipt still waiting for the cleared notice is skipped, not sent.
    const { sent, provider } = recorder();
    await drainEmailOutbox({ provider });
    expect(sent.map((m) => m.to).sort()).toEqual(['open@example.test', 'recent@example.test']);
  });

  it('goes with the notice 5 years after the decision, emails and all', async () => {
    const r = await submit(valid);
    if (!r.ok) throw new Error('not stored');
    await asAppSuperuser(db, async (tx) => {
      await tx.illegalContentNotice.updateMany({
        data: { createdAt: new Date(Date.now() - 6 * 366 * DAY) },
      });
      await tx.moderationCase.updateMany({
        data: { status: 'APPROVED', resolvedAt: new Date(Date.now() - 6 * 365 * DAY) },
      });
    });
    const result = await sweepRetention();
    expect(result.deleted).toMatchObject({ moderationCases: 1, notices: 1 });
    expect(await notices()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });
});
