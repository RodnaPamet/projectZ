import { randomBytes } from 'node:crypto';

import type { ModerationCaseStatus, PrismaClient } from '@prisma/client';
import { z } from 'zod';

import { runAsSuperuser } from '@/lib/db/rls-middleware';
import { resolveLocale, type Locale } from '@/lib/i18n/locales';
import {
  ANONYMOUS_NOTICE_CATEGORY,
  isOurContentUrl,
  NOTICE_CATEGORIES,
  NOTICE_LIMITS,
  type NoticeCategory,
} from '@/lib/moderation/illegal-content';
import { noticeDecidedEmail, noticeReceivedEmail } from '@/lib/notifications/notice-copy';
import { logger } from '@/lib/observability/logger';
import { hashForLookup } from '@/lib/security/encryption';
import { checkRateLimit, type RateLimitConfig } from '@/lib/security/rate-limit';
import { siteUrl } from '@/lib/seo/site-url';

import { EMAIL_SUBJECT_MAX } from './notification-outbox';
import { CaseAlreadyResolvedError, ModerationCaseNotFoundError } from './reviews';

/**
 * Notices of illegal content from anyone (#715): the Digital Services Act's
 * notice-and-action route (Regulation (EU) 2022/2065, Art. 16), as a public
 * form at /report that needs no account.
 *
 * A notice is STORED (`illegal_content_notice`) and opens one case in the
 * platform moderation queue (subject ILLEGAL_CONTENT_NOTICE), in the same
 * transaction: both exist or neither. When the sender gave an email, the
 * receipt Art. 16(4) asks for is QUEUED in the notification outbox in that
 * transaction too, and the decision (16(5)) when a moderator closes the case.
 * The email in the terms (privacy@playerz.bg) stays as the other way in.
 *
 * ═══ WHAT KEEPS IT FROM BEING A SPAM CANNON ═══
 *
 * The contact form's defences (`contact-requests.ts`), and one more, because
 * this form mails the address a visitor TYPED:
 *
 *   - zod, server-side, on every field, and CHECKs in the table behind it;
 *   - the content must be on playerz.bg (`isOurContentUrl`);
 *   - a HONEYPOT, answered exactly like a success, with nothing written;
 *   - a RATE LIMIT per client IP ({@link NOTICE_RATE_LIMIT}), keyed on a
 *     keyed hash of the IP that lives in Redis for the window only;
 *   - a second limit per email address ({@link NOTICE_EMAIL_RATE_LIMIT}), so
 *     many addresses cannot point the receipts at one person's inbox;
 *   - the receipt repeats nothing the visitor wrote, not even the content's
 *     address, only the notice's reference (`notice-copy.ts`).
 *
 * ═══ WHY BYPASSRLS ═══
 *
 * The sender may be anonymous: there is no user and no club to bind, and the
 * table denies `app_user` outright (P100). The write names the rows it just
 * created; it reads nothing back. The queue READS notices only through
 * `asPlatformAdmin` (REVIEW_MODERATE, audited).
 */

/** Five notices an hour from one address: a person reports a few things, a bot does not stop. */
export const NOTICE_RATE_LIMIT: RateLimitConfig = { maxAttempts: 5, windowMs: 60 * 60 * 1000 };

/** At most ten receipts a day to one email address, from wherever they are sent. */
export const NOTICE_EMAIL_RATE_LIMIT: RateLimitConfig = {
  maxAttempts: 10,
  windowMs: 24 * 60 * 60 * 1000,
};

/** The honeypot's field name: plausible to a bot, never shown to a person. */
export const NOTICE_HONEYPOT = 'website';

/** What a notice's case says it is in the queue for. */
export const NOTICE_CASE_REASON = 'dsa_notice';

/** The outbox's dedupe keys for a notice's two emails: one of each per notice. */
export const noticeReceivedDedupeKey = (id: string) => `notice:${id}:received`;
export const noticeDecidedDedupeKey = (id: string) => `notice:${id}:decided`;

/** The outbox rows point at their notice by this, and the drain finds the address by it. */
export const NOTICE_REF_TYPE = 'illegal_content_notice';

/** Empty or whitespace is absent. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .optional()
    .transform((v) => (v ? v : undefined));

/**
 * What the form sends. Field errors are CODES, not copy: the form words them
 * from `notice.form.errors.*`, in the visitor's language.
 *
 * The content's host is checked against the host this deployment serves as
 * well as playerz.bg, so a notice can be tested on staging.
 */
export function illegalContentNoticeSchema(siteHost: string = siteUrl().hostname) {
  return z
    .object({
      contentUrl: z
        .string()
        .trim()
        .min(1, 'required')
        .max(NOTICE_LIMITS.contentUrl, 'tooLong')
        .refine((v) => v === '' || isOurContentUrl(v, siteHost), 'url'),
      category: z
        .string()
        .refine((v) => (NOTICE_CATEGORIES as readonly string[]).includes(v), 'required')
        .transform((v) => v as NoticeCategory),
      explanation: z
        .string()
        .trim()
        .min(1, 'required')
        .min(NOTICE_LIMITS.explanationMin, 'tooShort')
        .max(NOTICE_LIMITS.explanation, 'tooLong'),
      name: optionalText(NOTICE_LIMITS.name),
      email: optionalText(NOTICE_LIMITS.email).refine(
        (v) => v === undefined || z.email().safeParse(v).success,
        'email',
      ),
      goodFaith: z.boolean().refine((v) => v, 'goodFaith'),
      [NOTICE_HONEYPOT]: z.string().optional(),
    })
    .superRefine((v, ctx) => {
      // Art. 16(2)(c): a name and an email, except for child sexual abuse
      // material, where the sender may stay anonymous.
      if (v.category === ANONYMOUS_NOTICE_CATEGORY) return;
      if (!v.name) ctx.addIssue({ code: 'custom', path: ['name'], message: 'required' });
      if (!v.email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'required' });
    });
}

export type NoticeField =
  'contentUrl' | 'category' | 'explanation' | 'name' | 'email' | 'goodFaith';

export type NoticeErrorCode = 'required' | 'tooShort' | 'tooLong' | 'url' | 'email' | 'goodFaith';

export type NoticeResult =
  | {
      ok: true;
      /** The notice's reference, shown to the sender and in their receipt. */
      reference: string;
      /** A receipt was queued to the address they gave. */
      receipt: boolean;
    }
  | { ok: false; code: 'invalid'; fieldErrors: Partial<Record<NoticeField, NoticeErrorCode>> }
  | { ok: false; code: 'rateLimited' }
  /** The per-address limit: a day's window, so "in an hour" would be wrong. */
  | { ok: false; code: 'rateLimitedAddress' }
  | { ok: false; code: 'failed' };

const FIELDS: readonly NoticeField[] = [
  'contentUrl',
  'category',
  'explanation',
  'name',
  'email',
  'goodFaith',
];
const CODES: readonly NoticeErrorCode[] = [
  'required',
  'tooShort',
  'tooLong',
  'url',
  'email',
  'goodFaith',
];

function fieldErrorsOf(error: z.ZodError): Partial<Record<NoticeField, NoticeErrorCode>> {
  const out: Partial<Record<NoticeField, NoticeErrorCode>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field !== 'string' || !(FIELDS as readonly string[]).includes(field)) continue;
    const f = field as NoticeField;
    if (out[f]) continue;
    // A type mismatch (a missing field arrives as undefined) reads as "required";
    // a missing statement as the statement.
    out[f] = (CODES as readonly string[]).includes(issue.message)
      ? (issue.message as NoticeErrorCode)
      : f === 'goodFaith'
        ? 'goodFaith'
        : 'required';
  }
  return out;
}

/** What a honeypot answer carries: shaped like an id, and naming nothing. */
const decoyReference = () => `c${randomBytes(12).toString('hex').slice(0, 24)}`;

/**
 * Validate, rate-limit, store the notice and its case, and queue the receipt.
 *
 * `clientIp` is used for the limiter's key and nothing else. Never throws: a
 * failed write is `{ ok: false, code: 'failed' }`, logged without the copy.
 */
export async function submitIllegalContentNotice(
  input: Record<string, unknown>,
  opts: { clientIp: string; locale: unknown },
): Promise<NoticeResult> {
  const parsed = illegalContentNoticeSchema().safeParse(input);
  if (!parsed.success)
    return { ok: false, code: 'invalid', fieldErrors: fieldErrorsOf(parsed.error) };

  // After validation, so a bot that fills everything gets a person's answer.
  if (parsed.data[NOTICE_HONEYPOT]?.trim()) {
    logger.info('notice form honeypot tripped', { component: 'notice' });
    return { ok: true, reference: decoyReference(), receipt: !!parsed.data.email };
  }

  const limit = await checkRateLimit(`notice:${hashForLookup(opts.clientIp)}`, NOTICE_RATE_LIMIT);
  if (!limit.allowed) return { ok: false, code: 'rateLimited' };

  const data = parsed.data;
  // For `csam` the name and email may be left out; given, they are kept like
  // any other sender's, and the receipt goes to them.
  const email = data.email ?? null;
  if (email) {
    const perAddress = await checkRateLimit(
      `notice-email:${hashForLookup(email.toLowerCase())}`,
      NOTICE_EMAIL_RATE_LIMIT,
    );
    if (!perAddress.allowed) return { ok: false, code: 'rateLimitedAddress' };
  }
  const locale: Locale = resolveLocale(opts.locale);

  try {
    // guardrail-allow: cross-tenant — a notice belongs to no user and no club;
    // `illegal_content_notice` denies app_user (P100). The notice, its case and
    // its receipt, each by the id just created.
    const reference = await runAsSuperuser(async (db) => {
      const notice = await db.illegalContentNotice.create({
        data: {
          contentUrl: data.contentUrl,
          category: data.category,
          explanation: data.explanation,
          notifierName: data.name ?? null,
          notifierEmail: email,
          goodFaith: true,
          locale,
        },
        select: { id: true },
      });
      await db.moderationCase.create({
        data: {
          tenantId: null,
          subjectType: 'ILLEGAL_CONTENT_NOTICE',
          subjectId: notice.id,
          reason: NOTICE_CASE_REASON,
        },
        select: { id: true },
      });
      if (email) {
        const receipt = await noticeReceivedEmail(locale, notice);
        await db.emailOutbox.createMany({
          data: [
            {
              userId: null,
              kind: 'NOTICE_RECEIVED',
              category: 'notice',
              dedupeKey: noticeReceivedDedupeKey(notice.id),
              locale,
              subject: receipt.subject.slice(0, EMAIL_SUBJECT_MAX),
              text: receipt.text,
              refType: NOTICE_REF_TYPE,
              refId: notice.id,
            },
          ],
          skipDuplicates: true,
        });
      }
      return notice.id;
    });
    return { ok: true, reference, receipt: email !== null };
  } catch (err) {
    logger.error('illegal content notice not stored', {
      component: 'notice',
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, code: 'failed' };
  }
}

// ─── In the platform queue ──────────────────────────────────────────────

/**
 * A notice in the moderation queue. Unlike a player's report, it names its
 * sender: the Act asks for a name and an address so the platform can weigh
 * who is saying it (a rights holder, a person shown in a photo) and answer
 * them. Null once the retention sweep has cleared them, or for an anonymous
 * notice about child sexual abuse material.
 */
export interface NoticeQueueItem {
  subject: 'ILLEGAL_CONTENT_NOTICE';
  caseId: string;
  reason: string;
  openedAt: Date;
  notice: {
    id: string;
    contentUrl: string;
    category: string;
    explanation: string;
    notifier: { name: string | null; email: string | null };
    locale: Locale;
    createdAt: Date;
  };
}

/**
 * The notice cases among `cases` (one page of the queue), each with its
 * notice. One read for the page. A case whose notice is gone has nothing to
 * decide and is left out, as a case whose review is gone is.
 */
export async function noticeCaseItems(
  db: PrismaClient,
  cases: ReadonlyArray<{
    id: string;
    subjectType: string;
    subjectId: string;
    reason: string;
    createdAt: Date;
  }>,
): Promise<Map<string, NoticeQueueItem>> {
  const out = new Map<string, NoticeQueueItem>();
  const mine = cases.filter((c) => c.subjectType === 'ILLEGAL_CONTENT_NOTICE');
  if (mine.length === 0) return out;

  // guardrail-allow: cross-tenant — the notices the page's cases name, by id,
  // on the audited platform binding; a notice belongs to no club.
  const notices = await db.illegalContentNotice.findMany({
    where: { id: { in: mine.map((c) => c.subjectId) } },
    select: {
      id: true,
      contentUrl: true,
      category: true,
      explanation: true,
      notifierName: true,
      notifierEmail: true,
      locale: true,
      createdAt: true,
    },
    take: mine.length,
  });
  const byId = new Map(notices.map((n) => [n.id, n]));
  for (const c of mine) {
    const n = byId.get(c.subjectId);
    if (!n) continue;
    out.set(c.id, {
      subject: 'ILLEGAL_CONTENT_NOTICE',
      caseId: c.id,
      reason: c.reason,
      openedAt: c.createdAt,
      notice: {
        id: n.id,
        contentUrl: n.contentUrl,
        category: n.category,
        explanation: n.explanation,
        notifier: { name: n.notifierName, email: n.notifierEmail },
        locale: n.locale,
        createdAt: n.createdAt,
      },
    });
  }
  return out;
}

export interface NoticeCaseResolution {
  caseId: string;
  status: ModerationCaseStatus;
  /** The decision was queued to the sender's address. False when they gave none. */
  notified: boolean;
}

/**
 * A moderator decides a notice. `approve` speaks of the CONTENT, as it does
 * for every other case: true, it stays (the notice is not upheld); false, it
 * was removed or its access restricted.
 *
 * This closes the case and tells the sender; it removes nothing by itself.
 * A notice points at an address, and what is there may be a review, a note on
 * a game or a club's page, each with its own way to remove it. The moderator
 * does that first, and the note says what was done.
 *
 * Closed by an UPDATE that only matches an OPEN notice case, so two
 * moderators deciding at once cannot both win, and this route can decide no
 * other kind of case. The decision's email is written in the same
 * transaction: the case is decided and the sender is told, or neither.
 */
export async function resolveNoticeCase(
  db: PrismaClient,
  input: { caseId: string; moderatorUserId: string; approve: boolean; note?: string },
): Promise<NoticeCaseResolution> {
  return db.$transaction(async (tx) => {
    // guardrail-allow: cross-tenant — one case by id, from the audited platform route.
    const [closed] = await tx.moderationCase.updateManyAndReturn({
      where: { id: input.caseId, status: 'OPEN', subjectType: 'ILLEGAL_CONTENT_NOTICE' },
      data: {
        status: input.approve ? 'APPROVED' : 'REJECTED',
        resolvedByUserId: input.moderatorUserId,
        resolvedAt: new Date(),
        resolutionNote: input.note ?? null,
      },
      select: { id: true, subjectId: true, status: true },
    });
    if (!closed) {
      // guardrail-allow: cross-tenant — only to say WHICH refusal it is.
      const exists = await tx.moderationCase.count({
        where: { id: input.caseId, subjectType: 'ILLEGAL_CONTENT_NOTICE' },
      });
      throw exists > 0 ? new CaseAlreadyResolvedError() : new ModerationCaseNotFoundError();
    }

    // guardrail-allow: cross-tenant — the case's own notice, by id.
    const notice = await tx.illegalContentNotice.findUnique({
      where: { id: closed.subjectId },
      select: { id: true, notifierEmail: true, locale: true },
    });
    if (!notice?.notifierEmail) {
      return { caseId: closed.id, status: closed.status, notified: false };
    }

    const email = await noticeDecidedEmail(notice.locale, notice, !input.approve);
    await tx.emailOutbox.createMany({
      data: [
        {
          userId: null,
          kind: 'NOTICE_DECIDED',
          category: 'notice',
          dedupeKey: noticeDecidedDedupeKey(notice.id),
          locale: notice.locale,
          subject: email.subject.slice(0, EMAIL_SUBJECT_MAX),
          text: email.text,
          refType: NOTICE_REF_TYPE,
          refId: notice.id,
        },
      ],
      skipDuplicates: true,
    });
    return { caseId: closed.id, status: closed.status, notified: true };
  });
}
