import type { PrismaClient, ReviewStatus } from '@prisma/client';

import { moderationQueuePageIds, type SeekCursor } from '@/app-layer/repositories/platform-paging';

import { noticeCaseItems, type NoticeQueueItem } from './illegal-content-notices';
import { chatCaseItems, type ChatQueueItem, type PictureQueueItem } from './moderation-messages';

/**
 * The review moderation queue, as a platform moderator reads it.
 *
 * ═══ ACROSS EVERY CLUB, AND ONLY EVER FROM THE PLATFORM TREE ═══
 *
 * A case belongs to the club whose venue was reviewed, and the moderator
 * belongs to none of them: a club moderating its own reviews is exactly what
 * the queue exists to prevent. So this reads across clubs, and the handle it is
 * given must be the audited platform binding — `asPlatformAdmin` with
 * REVIEW_MODERATE, from a route under /api/v1/platform. Bound to one tenant it
 * would show that club's cases and call it the queue.
 *
 * ═══ WHAT A MODERATOR SEES ═══
 *
 * The review as its author wrote it (sanitised on the way in), the stars, the
 * venue and club it is about, why it is in the queue — a classifier category,
 * `classifier_unavailable`, or `user_report` — and the classifier's scores, so
 * the human judges the machine as well as the text. Not the author: whether a
 * review is abuse does not depend on who wrote it, and a name invites that it
 * should.
 */

export const QUEUE_PAGE_SIZE = 50;

/**
 * A case in the queue: a review, or (#375) a reported message or
 * conversation or (#668) a reported profile picture — `moderation-messages.ts`
 * builds those — or (#715) a notice of illegal content from anyone, account or
 * not (`illegal-content-notices.ts`).
 */
export type QueueItem =
  ReviewQueueItem | CoachReviewQueueItem | ChatQueueItem | PictureQueueItem | NoticeQueueItem;

export interface ReviewQueueItem {
  subject: 'REVIEW';
  caseId: string;
  /** Why it is here: a category, `classifier_unavailable`, or `user_report`. */
  reason: string;
  openedAt: Date;
  /** Category → 0..1. Empty when no classifier ran (an outage, or a report). */
  scores: Record<string, number>;
  review: {
    id: string;
    rating: number;
    body: string | null;
    status: ReviewStatus;
    createdAt: Date;
  };
  venue: { id: string; name: string };
  club: { id: string; slug: string; name: string };
}

/** Scores as stored — `Json` — reduced to what they claim to be. */
/**
 * A player's review of a coach (#551): the same judgement as a venue's, with
 * the coach where a venue's review has the venue. The coach's page address is
 * null once they are no longer listed.
 */
export interface CoachReviewQueueItem {
  subject: 'COACH_REVIEW';
  caseId: string;
  reason: string;
  openedAt: Date;
  scores: Record<string, number>;
  review: ReviewQueueItem['review'];
  coach: { name: string | null; slug: string | null };
  club: { id: string; slug: string; name: string };
}

function toScores(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

/**
 * One page of OPEN cases, oldest first — the order a queue is worked in:
 * reviews, since #375 reported messages and conversations, since #715
 * notices of illegal content, and since #668 reported profile pictures.
 *
 * Five reads for a whole page — the ids, then cases, reviews, venues and clubs
 * by id — never one per case, the chat cases' own handful
 * (`chatCaseItems`) and one for the notices (`noticeCaseItems`). Each is
 * bounded by the page.
 *
 * `nextCursor` comes from the page's IDS, not from the items: a case whose
 * review has gone is skipped below, and a cursor taken from the last item
 * shown would re-read it and every case after it on the next page.
 */
export async function listModerationCases(
  db: PrismaClient,
  opts: { limit?: number; after?: SeekCursor } = {},
): Promise<{ items: QueueItem[]; nextCursor: string | null }> {
  const limit = opts.limit ?? QUEUE_PAGE_SIZE;
  const fetched = await moderationQueuePageIds(db, { limit, after: opts.after });
  const hasMore = fetched.length > limit;
  const ids = hasMore ? fetched.slice(0, limit) : fetched;
  const nextCursor = hasMore ? (ids.at(-1) ?? null) : null;
  if (ids.length === 0) return { items: [], nextCursor: null };

  // guardrail-allow: cross-tenant — the platform queue spans every club; this
  // handle is the audited platform binding, and the ids are the page above.
  const cases = await db.moderationCase.findMany({
    where: { id: { in: ids }, status: 'OPEN' },
    select: {
      id: true,
      tenantId: true,
      subjectType: true,
      subjectId: true,
      reason: true,
      scoresJson: true,
      createdAt: true,
    },
    take: ids.length,
  });
  const chat = await chatCaseItems(db, cases);
  const notices = await noticeCaseItems(db, cases);

  // guardrail-allow: cross-tenant — the reviews those cases are about, by id.
  const reviews = await db.review.findMany({
    where: {
      id: { in: cases.flatMap((c) => (c.subjectType === 'REVIEW' ? [c.subjectId] : [])) },
    },
    select: {
      id: true,
      tenantId: true,
      venueId: true,
      rating: true,
      body: true,
      status: true,
      createdAt: true,
      moderationScoresJson: true,
    },
    take: cases.length,
  });

  const coachReviews = await db.coachReview.findMany({
    where: {
      id: { in: cases.flatMap((c) => (c.subjectType === 'COACH_REVIEW' ? [c.subjectId] : [])) },
    },
    select: {
      id: true,
      tenantId: true,
      coachUserId: true,
      rating: true,
      body: true,
      status: true,
      createdAt: true,
      moderationScoresJson: true,
    },
    take: cases.length,
  });
  const coachIds = [...new Set(coachReviews.map((r) => r.coachUserId))];

  const venueIds = [...new Set(reviews.map((r) => r.venueId))];
  const tenantIds = [
    ...new Set([...reviews.map((r) => r.tenantId), ...coachReviews.map((r) => r.tenantId)]),
  ];

  const [venues, clubs, coachUsers, coachProfiles] = await Promise.all([
    // guardrail-allow: cross-tenant — the venues those reviews are about, by id.
    // public-venue-filter: not a public read — the platform moderation queue
    // names the venue a reported review is about, whatever its club's status.
    db.venue.findMany({
      where: { id: { in: venueIds } },
      select: { id: true, name: true },
      take: venueIds.length,
    }),
    db.venueOrg.findMany({
      where: { id: { in: tenantIds } },
      select: { id: true, slug: true, name: true },
      take: tenantIds.length,
    }),
    db.user.findMany({
      where: { id: { in: coachIds } },
      select: { id: true, name: true },
      take: coachIds.length,
    }),
    db.coachProfile.findMany({
      where: { userId: { in: coachIds }, status: 'APPROVED' },
      select: { userId: true, slug: true },
      take: coachIds.length,
    }),
  ]);
  const coachReviewById = new Map(coachReviews.map((r) => [r.id, r]));
  const coachNameOf = new Map(coachUsers.map((u) => [u.id, u.name]));
  const coachSlugOf = new Map(coachProfiles.map((p) => [p.userId, p.slug]));

  const caseById = new Map(cases.map((c) => [c.id, c]));
  const reviewById = new Map(reviews.map((r) => [r.id, r]));
  const venueById = new Map(venues.map((v) => [v.id, v]));
  const clubById = new Map(clubs.map((c) => [c.id, c]));

  // Walked in the seek's order: `IN` returns rows in whatever order Postgres
  // likes, and a page sorted wrong breaks the cursor as well as the reading.
  const items: QueueItem[] = [];
  for (const id of ids) {
    const c = caseById.get(id);
    // Resolved between the id read and this one, by another moderator.
    if (!c) continue;
    if (c.subjectType === 'COACH_REVIEW') {
      const review = coachReviewById.get(c.subjectId);
      const club = review ? clubById.get(review.tenantId) : undefined;
      // Deleted by its author, or with the account: nothing left to decide.
      if (!review || !club) continue;
      items.push({
        subject: 'COACH_REVIEW',
        caseId: c.id,
        reason: c.reason,
        openedAt: c.createdAt,
        scores: toScores(c.scoresJson ?? review.moderationScoresJson),
        review: {
          id: review.id,
          rating: review.rating,
          body: review.body,
          status: review.status,
          createdAt: review.createdAt,
        },
        coach: {
          name: coachNameOf.get(review.coachUserId) ?? null,
          slug: coachSlugOf.get(review.coachUserId) ?? null,
        },
        club: { id: club.id, slug: club.slug, name: club.name },
      });
      continue;
    }
    if (c.subjectType === 'ILLEGAL_CONTENT_NOTICE') {
      const item = notices.get(c.id);
      if (item) items.push(item);
      continue;
    }
    if (c.subjectType !== 'REVIEW') {
      const item = chat.get(c.id);
      if (item) items.push(item);
      continue;
    }
    const review = reviewById.get(c.subjectId);
    // A case whose review has gone — the venue was deleted, and the review
    // with it by cascade — has nothing to decide. It stays OPEN in the table,
    // so it is recorded, and leaves the queue here rather than rendering blank.
    if (!review) continue;
    const venue = venueById.get(review.venueId);
    const club = clubById.get(review.tenantId);
    if (!venue || !club) continue;

    items.push({
      subject: 'REVIEW',
      caseId: c.id,
      reason: c.reason,
      openedAt: c.createdAt,
      // The case's own scores first; a user report carries none, and then the
      // classifier's verdict from when the review was written is still the
      // most useful thing to show.
      scores: toScores(c.scoresJson ?? review.moderationScoresJson),
      review: {
        id: review.id,
        rating: review.rating,
        body: review.body,
        status: review.status,
        createdAt: review.createdAt,
      },
      venue: { id: venue.id, name: venue.name },
      club: { id: club.id, slug: club.slug, name: club.name },
    });
  }

  return { items, nextCursor };
}
