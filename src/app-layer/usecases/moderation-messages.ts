import { Prisma, type ModerationCaseStatus, type PrismaClient } from '@prisma/client';

import { avatarOwnerOf, avatarSourceOf, avatarUrlOf } from '@/lib/media/avatar-url';
import { logger } from '@/lib/observability/logger';
import { decryptField } from '@/lib/security/encryption';

import { gameChatsFor } from './messaging-directory';
import { CaseAlreadyResolvedError, ModerationCaseNotFoundError } from './reviews';

/**
 * Reported messages and conversations in the platform moderation queue (#375).
 *
 * The queue reviews already go to: one OPEN case per subject however many
 * people report it (`reportContent`), worked by a holder of REVIEW_MODERATE
 * through `asPlatformAdmin`, which writes the audit row. So the handle here is
 * that audited platform binding, across every club and every person.
 *
 * ═══ WHAT A MODERATOR SEES ═══
 *
 * The reported message, its conversation's latest messages around it (who
 * wrote each line — a club's reply with the club — and the text, decrypted as
 * the people in the conversation read it), and what the reports said:
 * category and words, never who reported. Whether a line is abuse does not
 * depend on who flagged it, and naming the reporter to the moderator is one
 * screenshot away from naming them to the reported.
 *
 * A game's chat (#376, a GROUP conversation) is shown as that: the venue and
 * the time of the game, not "between players", which reads as two people's
 * private conversation (#512).
 *
 * ═══ WHAT A DECISION DOES ═══
 *
 *   keep (APPROVE)     nothing; the case is closed
 *   remove (REJECT)    a message: its text is gone, a tombstone keeps its place,
 *                      as a retraction does; a conversation: closed for both
 *                      sides (`blockedSide` PLATFORM), and nobody in it can
 *                      lift that; a game's public note (#526): cleared, and
 *                      the game stays; a player's picture (#668): gone, the
 *                      initials show, and no sign-in brings the provider's
 *                      picture back (`providerPictureOffAt`)
 *
 * ═══ A PLAYER'S PICTURE (#668) ═══
 *
 * A `PROFILE` case, whose subject is the PICTURE: its key,
 * `avatars/{userId}/{source}-{hash}.webp`, which names the player too. One
 * open case per picture however many report it, and a new picture is a new
 * subject: the reports about an earlier one, decided or not, never land on
 * the new one's case, and a person who reported the old one can report the
 * new one. The moderator sees that picture while the player still shows it,
 * with the player's name and what the reports about it said; once the player
 * has changed or removed it there is nothing left to judge, and a REJECT then
 * removes nothing (never the picture that replaced it, which nobody judged).
 */

/** The latest messages of a conversation a case shows around what was reported. */
export const CASE_CONTEXT_MESSAGES = 20;

export interface CaseMessage {
  id: string;
  from: { name: string | null; deleted: boolean; clubName: string | null };
  body: string | null;
  deleted: boolean;
  createdAt: Date;
  /** The message this case is about. */
  reported: boolean;
}

export interface ChatQueueItem {
  /**
   * A message, a whole conversation, or the public note on a game (#526). A
   * note is shown as the one reported line of its game: `conversation.id` is
   * then the game's id, and `messages` holds the note alone.
   */
  subject: 'CHAT_MESSAGE' | 'CONVERSATION' | 'OPEN_GAME_NOTE';
  caseId: string;
  reason: string;
  openedAt: Date;
  conversation: {
    id: string;
    kind: 'player' | 'club' | 'game';
    club: { name: string } | null;
    /** A game chat's game: where and when (ISO instants, the venue's zone). */
    game: { venueName: string; startTs: string; endTs: string; timezone: string } | null;
    /** A moderator already closed it. */
    closed: boolean;
  };
  /** Latest first is the database's order; this is oldest first, as it is read. */
  messages: CaseMessage[];
  /** What the reports said: category, and the reporter's words. Never who. */
  reports: Array<{ reason: string; at: Date }>;
}

function open(body: string): string | null {
  if (!body) return null;
  try {
    return decryptField(body);
  } catch (err) {
    logger.warn('reported message body did not decrypt', {
      component: 'moderation',
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function gameOf(
  g: { venueName: string; startTs: string; endTs: string; timezone: string } | undefined,
): ChatQueueItem['conversation']['game'] {
  return g
    ? { venueName: g.venueName, startTs: g.startTs, endTs: g.endTs, timezone: g.timezone }
    : null;
}

/**
 * A reported profile picture (#668): the player, the reported picture (our
 * media URL while the player still shows it, or null once it is gone:
 * changed, removed, or the account deleted), where it came from, and what the
 * reports about it said, newest first. Never who reported.
 */
export interface PictureQueueItem {
  subject: 'PROFILE';
  caseId: string;
  reason: string;
  openedAt: Date;
  player: { id: string; name: string | null; deleted: boolean };
  pictureUrl: string | null;
  /** `upload` (the player's own), `google` or `facebook`; null with no picture. */
  pictureSource: 'google' | 'facebook' | 'upload' | null;
  reports: Array<{ reason: string; at: Date }>;
}

/**
 * The chat cases among `cases` (one page of the queue, in its order), each with
 * its conversation's context. Seven reads at most for the whole page, never
 * one per case. A case whose subject is gone — a conversation deleted with its people,
 * a message id that names nothing — has nothing to decide and is left out.
 * The reported pictures among them (#668) come with it: two reads more.
 */
export async function chatCaseItems(
  db: PrismaClient,
  cases: ReadonlyArray<{
    id: string;
    subjectType: string;
    subjectId: string;
    reason: string;
    createdAt: Date;
  }>,
): Promise<Map<string, ChatQueueItem | PictureQueueItem>> {
  const out = new Map<string, ChatQueueItem | PictureQueueItem>();
  await gameNoteItems(db, cases, out);
  await pictureItems(db, cases, out);
  const chat = cases.filter(
    (c) => c.subjectType === 'CHAT_MESSAGE' || c.subjectType === 'CONVERSATION',
  );
  if (chat.length === 0) return out;

  const messageIds = chat.filter((c) => c.subjectType === 'CHAT_MESSAGE').map((c) => c.subjectId);
  // guardrail-allow: cross-tenant — the reported messages, by id, for the
  // audited platform queue.
  const reported = messageIds.length
    ? await db.chatMessage.findMany({
        where: { id: { in: messageIds } },
        select: { id: true, conversationId: true },
        take: messageIds.length,
      })
    : [];
  const conversationOf = new Map(reported.map((m) => [m.id, m.conversationId]));
  const conversationIds = [
    ...new Set([
      ...chat.filter((c) => c.subjectType === 'CONVERSATION').map((c) => c.subjectId),
      ...reported.map((m) => m.conversationId),
    ]),
  ];
  if (conversationIds.length === 0) return out;

  const [conversations, context, reports] = await Promise.all([
    // guardrail-allow: cross-tenant — the conversations the page's cases name.
    db.conversation.findMany({
      where: { id: { in: conversationIds } },
      select: { id: true, type: true, tenantId: true, blockedSide: true },
      take: conversationIds.length,
    }),
    db.$queryRaw<
      Array<{
        id: string;
        conversationId: string;
        senderId: string;
        senderTenantId: string | null;
        body: string;
        deletedAt: Date | null;
        createdAt: Date;
      }>
    >`
      SELECT "id", "conversationId", "senderId", "senderTenantId", "body", "deletedAt", "createdAt"
        FROM (
          SELECT m.*, row_number() OVER (
                   PARTITION BY m."conversationId" ORDER BY m."createdAt" DESC, m."id" DESC) AS rn
            FROM "chat_message" m
           WHERE m."conversationId" IN (${Prisma.join(conversationIds)})
        ) recent
       WHERE rn <= ${CASE_CONTEXT_MESSAGES}
          OR "id" IN (${Prisma.join(messageIds.length ? messageIds : [''])})
       ORDER BY "createdAt" ASC, "id" ASC`,
    // guardrail-allow: cross-tenant — what the reports on these subjects said.
    db.contentReport.findMany({
      where: { subjectId: { in: chat.map((c) => c.subjectId) } },
      select: { subjectType: true, subjectId: true, reason: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: chat.length * 50,
    }),
  ]);

  const senderIds = [...new Set(context.map((m) => m.senderId))];
  const tenantIds = [
    ...new Set([
      ...conversations.flatMap((c) => (c.tenantId ? [c.tenantId] : [])),
      ...context.flatMap((m) => (m.senderTenantId ? [m.senderTenantId] : [])),
    ]),
  ];
  const [users, clubs] = await Promise.all([
    senderIds.length
      ? db.user.findMany({
          where: { id: { in: senderIds } },
          select: { id: true, name: true, deletedAt: true },
          take: senderIds.length,
        })
      : Promise.resolve([]),
    tenantIds.length
      ? db.venueOrg.findMany({
          where: { id: { in: tenantIds } },
          select: { id: true, name: true },
          take: tenantIds.length,
        })
      : Promise.resolve([]),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));
  const convById = new Map(conversations.map((c) => [c.id, c]));
  // The games of the game chats among them, on the queue's own binding.
  const games = await gameChatsFor(
    conversations.filter((c) => c.type === 'GROUP').map((c) => c.id),
    db,
  );

  for (const c of chat) {
    const conversationId =
      c.subjectType === 'CONVERSATION' ? c.subjectId : conversationOf.get(c.subjectId);
    const conv = conversationId ? convById.get(conversationId) : undefined;
    if (!conv) continue;
    out.set(c.id, {
      subject: c.subjectType as ChatQueueItem['subject'],
      caseId: c.id,
      reason: c.reason,
      openedAt: c.createdAt,
      conversation: {
        id: conv.id,
        kind: conv.type === 'CLUB' ? 'club' : conv.type === 'GROUP' ? 'game' : 'player',
        club: conv.tenantId ? { name: clubName.get(conv.tenantId) ?? '' } : null,
        game: gameOf(games.get(conv.id)),
        closed: conv.blockedSide === 'PLATFORM',
      },
      messages: context
        .filter((m) => m.conversationId === conv.id)
        .map((m) => {
          const u = userById.get(m.senderId);
          return {
            id: m.id,
            from: {
              name: u && !u.deletedAt ? u.name : null,
              deleted: !u || u.deletedAt !== null,
              clubName: m.senderTenantId ? (clubName.get(m.senderTenantId) ?? null) : null,
            },
            body: m.deletedAt ? null : open(m.body),
            deleted: m.deletedAt !== null,
            createdAt: m.createdAt,
            reported: c.subjectType === 'CHAT_MESSAGE' && m.id === c.subjectId,
          };
        }),
      reports: reports
        .filter((r) => r.subjectId === c.subjectId && r.subjectType === c.subjectType)
        .map((r) => ({ reason: r.reason, at: r.createdAt })),
    });
  }
  return out;
}

/**
 * The reported game notes among `cases` (#526), each as the one reported line
 * of its game: the note as it stands now, who wrote it, where and when the
 * game is, and what the reports said. Three reads for the page. A case whose
 * game is gone is left out, as a case whose conversation is gone is.
 */
async function gameNoteItems(
  db: PrismaClient,
  cases: ReadonlyArray<{
    id: string;
    subjectType: string;
    subjectId: string;
    reason: string;
    createdAt: Date;
  }>,
  out: Map<string, ChatQueueItem | PictureQueueItem>,
): Promise<void> {
  const notes = cases.filter((c) => c.subjectType === 'OPEN_GAME_NOTE');
  if (notes.length === 0) return;
  const gameIds = [...new Set(notes.map((c) => c.subjectId))];

  const [games, reports] = await Promise.all([
    // guardrail-allow: cross-tenant — the games the page's cases name, by id.
    db.openGame.findMany({
      where: { id: { in: gameIds } },
      select: {
        id: true,
        note: true,
        updatedAt: true,
        booking: {
          select: {
            bookedByUserId: true,
            startTs: true,
            endTs: true,
            resource: { select: { venue: { select: { name: true, timezone: true } } } },
          },
        },
      },
      take: gameIds.length,
    }),
    // guardrail-allow: cross-tenant — what the reports on these notes said.
    db.contentReport.findMany({
      where: { subjectType: 'OPEN_GAME_NOTE', subjectId: { in: gameIds } },
      select: { subjectId: true, reason: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: gameIds.length * 50,
    }),
  ]);
  const bookerIds = [
    ...new Set(games.flatMap((g) => (g.booking.bookedByUserId ? [g.booking.bookedByUserId] : []))),
  ];
  const bookers = bookerIds.length
    ? await db.user.findMany({
        where: { id: { in: bookerIds } },
        select: { id: true, name: true, deletedAt: true },
        take: bookerIds.length,
      })
    : [];
  const bookerById = new Map(bookers.map((u) => [u.id, u]));
  const gameById = new Map(games.map((g) => [g.id, g]));

  for (const c of notes) {
    const g = gameById.get(c.subjectId);
    if (!g) continue;
    const u = g.booking.bookedByUserId ? bookerById.get(g.booking.bookedByUserId) : undefined;
    const venue = g.booking.resource.venue;
    out.set(c.id, {
      subject: 'OPEN_GAME_NOTE',
      caseId: c.id,
      reason: c.reason,
      openedAt: c.createdAt,
      conversation: {
        id: g.id,
        kind: 'game',
        club: null,
        game: {
          venueName: venue.name,
          startTs: g.booking.startTs.toISOString(),
          endTs: g.booking.endTs.toISOString(),
          timezone: venue.timezone,
        },
        closed: false,
      },
      messages: [
        {
          id: g.id,
          from: {
            name: u && !u.deletedAt ? u.name : null,
            deleted: !u || u.deletedAt !== null,
            clubName: null,
          },
          // The note as it stands: its writer may have changed or cleared it
          // since the report, and a moderator judges what is shown now.
          body: g.note,
          deleted: g.note === null,
          createdAt: g.updatedAt,
          reported: true,
        },
      ],
      reports: reports
        .filter((r) => r.subjectId === c.subjectId)
        .map((r) => ({ reason: r.reason, at: r.createdAt })),
    });
  }
}

/**
 * The reported pictures among `cases` (#668), as the moderator judges them:
 * the reported picture, while the player still shows it. Two reads for the
 * page. A case whose subject is not a picture key, or whose account row is
 * gone altogether (never: a deleted account is a tombstone), is left out.
 */
async function pictureItems(
  db: PrismaClient,
  cases: ReadonlyArray<{
    id: string;
    subjectType: string;
    subjectId: string;
    reason: string;
    createdAt: Date;
  }>,
  out: Map<string, ChatQueueItem | PictureQueueItem>,
): Promise<void> {
  const pictures = cases.filter(
    (c) => c.subjectType === 'PROFILE' && avatarOwnerOf(c.subjectId) !== null,
  );
  if (pictures.length === 0) return;
  const keys = [...new Set(pictures.map((c) => c.subjectId))];
  const userIds = [...new Set(keys.map((k) => avatarOwnerOf(k)!))];

  const [users, reports] = await Promise.all([
    // guardrail-allow: cross-tenant — the players the page's cases name, by
    // id; app_user is global.
    db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, avatarUrl: true, deletedAt: true },
      take: userIds.length,
    }),
    // guardrail-allow: cross-tenant — what the reports on these pictures
    // said: these pictures only, never an earlier one of the same player.
    // Newest first, so a cap reached drops the oldest.
    db.contentReport.findMany({
      where: { subjectType: 'PROFILE', subjectId: { in: keys } },
      select: { subjectId: true, reason: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: keys.length * 50,
    }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));

  for (const c of pictures) {
    const u = userById.get(avatarOwnerOf(c.subjectId)!);
    if (!u) continue;
    const deleted = u.deletedAt !== null;
    // The reported picture, only while it is still the one the player shows:
    // a picture they replaced is deleted, and the new one was not reported.
    const shown = !deleted && u.avatarUrl === c.subjectId;
    const url = shown ? avatarUrlOf(c.subjectId) : null;
    out.set(c.id, {
      subject: 'PROFILE',
      caseId: c.id,
      reason: c.reason,
      openedAt: c.createdAt,
      player: { id: u.id, name: deleted ? null : u.name, deleted },
      pictureUrl: url,
      pictureSource: url ? avatarSourceOf(c.subjectId) : null,
      reports: reports
        .filter((r) => r.subjectId === c.subjectId)
        .map((r) => ({ reason: r.reason, at: r.createdAt })),
    });
  }
}

export interface ChatCaseResolution {
  caseId: string;
  status: ModerationCaseStatus;
  /**
   * What the decision removed: the message, the conversation (closed), a
   * game's note, a player's picture (#668), or nothing.
   */
  removed: 'message' | 'conversation' | 'note' | 'picture' | null;
  /**
   * The picture's object, which the caller deletes from media storage once
   * this has committed. Not for the response: the route drops it.
   */
  removedPictureKey?: string | null;
}

/** The subjects this route decides; reviews are `resolveCase`'s. */
const CHAT_SUBJECTS: Array<'CHAT_MESSAGE' | 'CONVERSATION' | 'OPEN_GAME_NOTE' | 'PROFILE'> = [
  'CHAT_MESSAGE',
  'CONVERSATION',
  'OPEN_GAME_NOTE',
  'PROFILE',
];

/**
 * A moderator decides a reported message or conversation, a game's note, or a
 * player's picture. Closed by an UPDATE that only matches an OPEN case about
 * one of those, so two moderators deciding at once cannot both win, and this
 * route cannot decide a review (whose decision moves a venue's rating; that is `resolveCase`).
 */
export async function resolveChatCase(
  db: PrismaClient,
  input: { caseId: string; moderatorUserId: string; approve: boolean; note?: string },
): Promise<ChatCaseResolution> {
  return db.$transaction(async (tx) => {
    // guardrail-allow: cross-tenant — one case by id, from the audited platform route.
    const [closed] = await tx.moderationCase.updateManyAndReturn({
      where: {
        id: input.caseId,
        status: 'OPEN',
        subjectType: { in: CHAT_SUBJECTS },
      },
      data: {
        status: input.approve ? 'APPROVED' : 'REJECTED',
        resolvedByUserId: input.moderatorUserId,
        resolvedAt: new Date(),
        resolutionNote: input.note ?? null,
      },
      select: { id: true, subjectType: true, subjectId: true, status: true },
    });
    if (!closed) {
      // guardrail-allow: cross-tenant — only to say WHICH refusal it is.
      const exists = await tx.moderationCase.count({
        where: {
          id: input.caseId,
          subjectType: { in: CHAT_SUBJECTS },
        },
      });
      throw exists > 0 ? new CaseAlreadyResolvedError() : new ModerationCaseNotFoundError();
    }
    if (input.approve) return { caseId: closed.id, status: closed.status, removed: null };

    const now = new Date();
    if (closed.subjectType === 'CHAT_MESSAGE') {
      // guardrail-allow: cross-tenant — the one reported message, by id.
      await tx.chatMessage.updateMany({
        where: { id: closed.subjectId },
        data: { deletedAt: now, body: '' },
      });
      return { caseId: closed.id, status: closed.status, removed: 'message' };
    }
    if (closed.subjectType === 'OPEN_GAME_NOTE') {
      // The note goes; the game, its booking and its players stay (#526).
      // guardrail-allow: cross-tenant — the one reported game, by id.
      await tx.openGame.updateMany({ where: { id: closed.subjectId }, data: { note: null } });
      return { caseId: closed.id, status: closed.status, removed: 'note' };
    }
    if (closed.subjectType === 'PROFILE') {
      // The reported picture goes, and stays gone: no sign-in copies the
      // provider's picture over the initials again (#668). Only while the
      // player still shows THAT picture: one they changed since the moderator
      // opened the card was never judged, and stays. The case keeps the key
      // (its subject), so what was removed has an answer. The object is the
      // caller's to delete once this commits; the row first, so a failure
      // leaves only an object nobody names, which the daily sweep deletes.
      const playerId = avatarOwnerOf(closed.subjectId);
      let cleared = 0;
      if (playerId) {
        // guardrail-allow: cross-tenant — the one reported player, by id; app_user is global.
        const done = await tx.user.updateMany({
          where: { id: playerId, avatarUrl: closed.subjectId, deletedAt: null },
          data: { avatarUrl: null, providerPictureOffAt: now },
        });
        cleared = done.count;
      }
      return cleared === 1
        ? {
            caseId: closed.id,
            status: closed.status,
            removed: 'picture',
            removedPictureKey: closed.subjectId,
          }
        : { caseId: closed.id, status: closed.status, removed: null };
    }
    // guardrail-allow: cross-tenant — the one reported conversation, by id.
    await tx.conversation.updateMany({
      where: { id: closed.subjectId },
      data: { blockedAt: now, blockedSide: 'PLATFORM', blockedByUserId: input.moderatorUserId },
    });
    return { caseId: closed.id, status: closed.status, removed: 'conversation' };
  });
}
