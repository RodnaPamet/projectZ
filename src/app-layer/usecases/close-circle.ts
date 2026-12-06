import type { PrismaClient } from '@prisma/client';

import { blockedEitherWay } from '@/app-layer/usecases/messaging-directory';
import { deliver } from '@/app-layer/usecases/notification-outbox';
import { PLAYING_KINDS } from '@/lib/auth/account-kind';
import { runAsSuperuser, runAsUserOnly } from '@/lib/db/rls-middleware';
import { translateFor } from '@/lib/i18n/server-messages';
import { avatarUrlOf } from '@/lib/media/avatar-url';
import { logger } from '@/lib/observability/logger';

/**
 * «БЛИЗЪК КРЪГ», THE CLOSE CIRCLE (owner decisions 2026-12-06).
 *
 * Players connect by a request the other accepts. A member of the circle can
 * then be added to a game straight away (`addCoPlayer` accepts them as it
 * accepts people the host has played with); a player found by name gets an
 * invitation instead, because nobody lands on a stranger's reservation
 * without saying yes.
 *
 * ═══ ONE ROW PER PAIR ═══
 *
 * `circle_link` holds one row for two people, whichever way it was asked (a
 * unique index on the ordered pair). So asking somebody whose own request to
 * you is waiting ACCEPTS theirs: the two of you wanted the same thing.
 * Declining, cancelling and removing all delete the row, so a declined
 * request can be sent again later.
 *
 * ═══ WHO MAY CONNECT ═══
 *
 * Two playing accounts (a player or a coach, never a club), neither deleted,
 * never two people in a block either way, never yourself. A refusal for any
 * of these reads "not found", as a search does: whether somebody blocked you
 * is not something to learn by asking.
 *
 * ═══ THE NOTICES ═══
 *
 * The person asked gets CIRCLE_REQUESTED and the person who asked gets
 * CIRCLE_ACCEPTED, bell and push under `account` (no switch: a request is
 * answered by its addressee, and there is nothing else to tell them). They
 * carry `refType: 'circle'` and no web link: the circle lives in the app.
 */

/** At most this many connections, members and requests together, per person. */
export const MAX_CIRCLE = 500;

export class CirclePlayerNotFoundError extends Error {
  constructor() {
    super('Player not found');
    this.name = 'CirclePlayerNotFoundError';
  }
}

export class CircleRequestNotFoundError extends Error {
  constructor() {
    super('Request not found');
    this.name = 'CircleRequestNotFoundError';
  }
}

export class CircleFullError extends Error {
  constructor() {
    super(`At most ${MAX_CIRCLE} connections`);
    this.name = 'CircleFullError';
  }
}

export interface CirclePerson {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface CircleMember extends CirclePerson {
  /** When the request was accepted. */
  since: Date;
}

export interface CircleRequest extends CirclePerson {
  requestId: string;
  createdAt: Date;
}

export interface MyCircle {
  members: CircleMember[];
  /** Requests to the caller, waiting for their answer. */
  incoming: CircleRequest[];
  /** The caller's requests, waiting for the other's answer. */
  outgoing: CircleRequest[];
}

/** Where the caller stands with one other player, for their card. */
export type CircleState =
  | { state: 'NONE' }
  | { state: 'MEMBER' }
  | { state: 'REQUESTED'; requestId: string }
  | { state: 'INCOMING'; requestId: string };

type LinkRow = {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: 'PENDING' | 'ACCEPTED';
  createdAt: Date;
  acceptedAt: Date | null;
};

const LINK_SELECT = {
  id: true,
  requesterId: true,
  addresseeId: true,
  status: true,
  createdAt: true,
  acceptedAt: true,
} as const;

function otherOf(link: LinkRow, me: string): string {
  return link.requesterId === me ? link.addresseeId : link.requesterId;
}

/** The caller's circle: members by most recently connected, then requests. */
export async function myCircle(userId: string): Promise<MyCircle> {
  const links = await runAsUserOnly(userId, (db) =>
    // guardrail-allow: cross-tenant — the caller's own connections, by their
    // session id (RLS: the two people a row names).
    db.circleLink.findMany({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
      select: LINK_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_CIRCLE,
    }),
  );
  const people = await peopleById(links.map((l) => otherOf(l, userId)));

  const members: CircleMember[] = [];
  const incoming: CircleRequest[] = [];
  const outgoing: CircleRequest[] = [];
  for (const link of links) {
    const person = people.get(otherOf(link, userId));
    // A deleted account drops out of every list (its row goes with it).
    if (!person) continue;
    if (link.status === 'ACCEPTED') {
      members.push({ ...person, since: link.acceptedAt ?? link.createdAt });
    } else if (link.addresseeId === userId) {
      incoming.push({ ...person, requestId: link.id, createdAt: link.createdAt });
    } else {
      outgoing.push({ ...person, requestId: link.id, createdAt: link.createdAt });
    }
  }
  members.sort((a, z) => z.since.getTime() - a.since.getTime());
  return { members, incoming, outgoing };
}

/** The ids of the caller's circle members (accepted only). */
export async function circleMemberIds(db: PrismaClient, userId: string): Promise<string[]> {
  // guardrail-allow: cross-tenant — the caller's own connections, by their id.
  const links = await db.circleLink.findMany({
    where: { status: 'ACCEPTED', OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: { requesterId: true, addresseeId: true },
    take: MAX_CIRCLE,
  });
  return links.map((l) => (l.requesterId === userId ? l.addresseeId : l.requesterId));
}

/** Where the caller stands with `otherId`. */
export async function circleStateWith(userId: string, otherId: string): Promise<CircleState> {
  if (userId === otherId) return { state: 'NONE' };
  const link = await runAsUserOnly(userId, (db) => findPair(db, userId, otherId));
  if (!link) return { state: 'NONE' };
  if (link.status === 'ACCEPTED') return { state: 'MEMBER' };
  return link.requesterId === userId
    ? { state: 'REQUESTED', requestId: link.id }
    : { state: 'INCOMING', requestId: link.id };
}

/**
 * Ask `otherId` into the caller's circle. Idempotent: asking again while the
 * request waits, or once connected, answers the same. Asking somebody whose
 * request to the caller waits accepts it.
 */
export async function requestCircle(input: {
  userId: string;
  otherId: string;
}): Promise<CircleState> {
  const { userId, otherId } = input;
  if (userId === otherId) throw new CirclePlayerNotFoundError();
  await requireConnectable(userId, otherId);

  const existing = await runAsUserOnly(userId, (db) => findPair(db, userId, otherId));
  if (existing?.status === 'ACCEPTED') return { state: 'MEMBER' };
  if (existing && existing.requesterId === userId) {
    return { state: 'REQUESTED', requestId: existing.id };
  }
  if (existing) {
    await acceptCircleRequest({ userId, requestId: existing.id });
    return { state: 'MEMBER' };
  }

  const created = await runAsUserOnly(userId, async (db) => {
    // guardrail-allow: cross-tenant — the caller's own connections, by their id.
    const count = await db.circleLink.count({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
    });
    if (count >= MAX_CIRCLE) throw new CircleFullError();
    try {
      // guardrail-allow: cross-tenant — RLS admits only the caller as requester.
      return await db.circleLink.create({
        data: { requesterId: userId, addresseeId: otherId },
        select: LINK_SELECT,
      });
    } catch (err) {
      // The pair index: the other asked at the same moment. Read it back.
      if ((err as { code?: string }).code === 'P2002') return null;
      throw err;
    }
  });
  if (!created) return circleStateWith(userId, otherId);

  await notify(otherId, userId, 'CIRCLE_REQUESTED', created.id);
  return { state: 'REQUESTED', requestId: created.id };
}

/** The addressee accepts a request: the two are connected. */
export async function acceptCircleRequest(input: {
  userId: string;
  requestId: string;
}): Promise<CircleState> {
  const accepted = await runAsUserOnly(input.userId, async (db) => {
    // guardrail-allow: cross-tenant — RLS admits only the two people named.
    const link = await db.circleLink.findUnique({
      where: { id: input.requestId },
      select: LINK_SELECT,
    });
    if (!link || link.addresseeId !== input.userId) throw new CircleRequestNotFoundError();
    if (link.status === 'ACCEPTED') return null;
    // guardrail-allow: cross-tenant — RLS admits only the addressee to update.
    return db.circleLink.update({
      where: { id: link.id },
      data: { status: 'ACCEPTED', acceptedAt: new Date() },
      select: LINK_SELECT,
    });
  });
  if (accepted) await notify(accepted.requesterId, input.userId, 'CIRCLE_ACCEPTED', accepted.id);
  return { state: 'MEMBER' };
}

/**
 * End a request or a connection: the addressee declines, the requester
 * cancels, either removes a member. Idempotent; the other is not told.
 */
export async function endCircleLink(input: { userId: string; requestId: string }): Promise<void> {
  await runAsUserOnly(input.userId, (db) =>
    // guardrail-allow: cross-tenant — RLS admits only the two people named.
    db.circleLink.deleteMany({
      where: {
        id: input.requestId,
        OR: [{ requesterId: input.userId }, { addresseeId: input.userId }],
      },
    }),
  );
}

/** Remove `otherId` from the caller's circle, whichever way it was asked. */
export async function removeFromCircle(input: { userId: string; otherId: string }): Promise<void> {
  const link = await runAsUserOnly(input.userId, (db) => findPair(db, input.userId, input.otherId));
  if (link) await endCircleLink({ userId: input.userId, requestId: link.id });
}

// ─── Helpers ────────────────────────────────────────────────────────────

function findPair(db: PrismaClient, a: string, b: string): Promise<LinkRow | null> {
  // guardrail-allow: cross-tenant — the two people a row names (RLS).
  return db.circleLink.findFirst({
    where: {
      OR: [
        { requesterId: a, addresseeId: b },
        { requesterId: b, addresseeId: a },
      ],
    },
    select: LINK_SELECT,
  });
}

/** Two playing accounts, not deleted, not in a block: else "not found". */
async function requireConnectable(userId: string, otherId: string): Promise<void> {
  // guardrail-allow: cross-tenant — whether the other is a playing account and
  // whether a block stands between the two: identity checks, no rows returned.
  const ok = await runAsSuperuser(async (db) => {
    const other = await db.user.findFirst({
      where: { id: otherId, accountKind: { in: [...PLAYING_KINDS] }, deletedAt: null },
      select: { id: true },
    });
    if (!other) return false;
    const blocked = await blockedEitherWay(db, userId);
    return !blocked.includes(otherId);
  });
  if (!ok) throw new CirclePlayerNotFoundError();
}

/** Names and pictures for the people in a list, deleted accounts left out. */
async function peopleById(ids: string[]): Promise<Map<string, CirclePerson>> {
  if (ids.length === 0) return new Map();
  // guardrail-allow: cross-tenant — the public card (name, picture) of people
  // the caller is connected to or asked.
  const users = await runAsSuperuser((db) =>
    db.user.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, name: true, avatarUrl: true },
      take: ids.length,
    }),
  );
  return new Map(
    users.map((u) => [u.id, { userId: u.id, name: u.name, avatarUrl: avatarUrlOf(u.avatarUrl) }]),
  );
}

const COPY = {
  CIRCLE_REQUESTED: {
    title: 'notifications.circle.requested.title',
    body: 'notifications.circle.requested.body',
    dedupe: 'circle-requested',
  },
  CIRCLE_ACCEPTED: {
    title: 'notifications.circle.accepted.title',
    body: 'notifications.circle.accepted.body',
    dedupe: 'circle-accepted',
  },
} as const;

/** Bell and push for the other person, in their language. Never throws. */
async function notify(
  toUserId: string,
  fromUserId: string,
  kind: 'CIRCLE_REQUESTED' | 'CIRCLE_ACCEPTED',
  linkId: string,
): Promise<void> {
  try {
    // guardrail-allow: cross-tenant — the recipient's language and the
    // sender's name, for the notice's copy.
    const [to, from] = await runAsSuperuser((db) =>
      Promise.all([
        db.user.findUnique({ where: { id: toUserId }, select: { locale: true } }),
        db.user.findUnique({ where: { id: fromUserId }, select: { name: true } }),
      ]),
    );
    const copy = COPY[kind];
    const name =
      from?.name?.trim() || (await translateFor(to?.locale, 'notifications.message.someone'));
    const [title, body] = await Promise.all([
      translateFor(to?.locale, copy.title, { name }),
      translateFor(to?.locale, copy.body, { name }),
    ]);
    await deliver({
      userId: toUserId,
      kind,
      dedupeKey: `${copy.dedupe}:${linkId}`,
      title,
      body,
      href: null,
      refType: 'circle',
      refId: linkId,
      push: 'account',
    });
  } catch (err) {
    logger.warn('circle notice failed', {
      component: 'circle',
      kind,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
