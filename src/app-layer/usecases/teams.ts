import { randomInt } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

import { circleMemberIds } from '@/app-layer/usecases/close-circle';
import { runAsSuperuser, runAsUserOnly } from '@/lib/db/rls-middleware';
import { avatarUrlOf } from '@/lib/media/avatar-url';
import { logger } from '@/lib/observability/logger';
import {
  FOOTBALL_FORMATS,
  FORMATIONS,
  formationOf,
  type FootballFormat,
  type PositionCode,
} from '@/lib/open-play/formations';

/**
 * SAVED TEAMS (#751, owner 2026-12-10): the lineup builder in Профил.
 *
 * A team belongs to the player who made it. They give it a name, a size and a
 * formation, a kit colour, and players: people from their close circle (who
 * agreed to be connected, so nobody is put in a team by a stranger) or names
 * typed for people who are not on playerz. Each player stands on a position or
 * sits on the bench, with a usual number; one is captain.
 *
 * ═══ THE TEAM CHAT ═══
 *
 * The owner and the team's players on playerz talk in a GROUP conversation
 * (pair key `team:<id>`, titled with the team's name), kept equal to the
 * roster as the game chat is (`syncTeamChat`). Made once two people are on
 * it; somebody taken off the team leaves it, their messages kept.
 *
 * ═══ WHO READS AND WRITES ═══
 *
 * Only the owner changes a team (RLS: the team by its owner, its members by
 * their team's owner). A player in it reads it here, by their own id, and may
 * leave it.
 */

export const MAX_TEAMS = 20;
export const MAX_MEMBERS = 30;
export const DEFAULT_TEAM_KIT = '#6D3FE8';

export class TeamNotFoundError extends Error {
  constructor() {
    super('Team not found');
    this.name = 'TeamNotFoundError';
  }
}

export class TeamLimitError extends Error {
  constructor(what: 'teams' | 'members') {
    super(
      what === 'teams' ? `At most ${MAX_TEAMS} teams` : `At most ${MAX_MEMBERS} players a team`,
    );
    this.name = 'TeamLimitError';
  }
}

/** Not somebody from the owner's close circle. */
export class TeamPlayerNotInCircleError extends Error {
  constructor() {
    super('Only somebody from your close circle can join your team.');
    this.name = 'TeamPlayerNotInCircleError';
  }
}

export class TeamInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TeamInvalidError';
  }
}

export interface TeamPlayer {
  memberId: string;
  userId: string | null;
  name: string | null;
  avatarUrl: string | null;
  /** A name the owner typed: not on playerz. */
  typed: boolean;
  /** The position in the formation; null on the bench. */
  index: number | null;
  code: PositionCode | null;
  /** Side A's pitch coordinates (`LineupMarker`): x across, y from the team's goal. */
  x: number | null;
  y: number | null;
  number: number | null;
  captain: boolean;
  isYou: boolean;
}

export interface TeamView {
  id: string;
  name: string;
  format: FootballFormat;
  formation: string;
  /** The formations a size offers, as the lineup's. */
  formations: Record<number, string[]>;
  kit: string;
  /** The positions, in formation order: who stands there, or null. */
  positions: Array<{
    index: number;
    code: PositionCode;
    x: number;
    y: number;
    memberId: string | null;
  }>;
  players: TeamPlayer[];
  owner: { userId: string; name: string | null };
  canEdit: boolean;
  /** The team chat, once two people on playerz are in the team. */
  chatId: string | null;
}

export interface TeamSummary {
  id: string;
  name: string;
  format: FootballFormat;
  kit: string;
  players: number;
  mine: boolean;
  chatId: string | null;
}

// ─── Reading ────────────────────────────────────────────────────────────

/** The teams the caller made, then the ones they play in. */
export async function myTeams(userId: string): Promise<TeamSummary[]> {
  // guardrail-allow: cross-tenant — the caller's own teams and the ones they
  // play in, by their session id; teams have no club.
  const rows = await runAsSuperuser((db) =>
    db.team.findMany({
      where: { OR: [{ ownerUserId: userId }, { members: { some: { userId } } }] },
      select: {
        id: true,
        ownerUserId: true,
        name: true,
        format: true,
        kit: true,
        conversationId: true,
        _count: { select: { members: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: MAX_TEAMS * 3,
    }),
  );
  return rows
    .map((t) => ({
      id: t.id,
      name: t.name,
      format: t.format as FootballFormat,
      kit: t.kit,
      players: t._count.members,
      mine: t.ownerUserId === userId,
      chatId: t.conversationId,
    }))
    .sort((a, z) => Number(z.mine) - Number(a.mine));
}

/** One team, for its owner or a player in it; null for anyone else. */
export async function getTeam(userId: string, teamId: string): Promise<TeamView | null> {
  // guardrail-allow: cross-tenant — one team by id, shown only to its owner
  // and its players (checked below); names and pictures are the public card's.
  return runAsSuperuser(async (db) => {
    const t = await readTeam(db, teamId);
    if (!t) return null;
    const isMember = t.members.some((m) => m.userId === userId);
    if (t.ownerUserId !== userId && !isMember) return null;
    return view(db, t, userId);
  });
}

type TeamRow = NonNullable<Awaited<ReturnType<typeof readTeam>>>;

function readTeam(db: PrismaClient, teamId: string) {
  return db.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      ownerUserId: true,
      name: true,
      format: true,
      formation: true,
      kit: true,
      conversationId: true,
      members: {
        select: {
          id: true,
          userId: true,
          name: true,
          index: true,
          number: true,
          captain: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: MAX_MEMBERS,
      },
    },
  });
}

async function view(db: PrismaClient, t: TeamRow, viewerId: string): Promise<TeamView> {
  const format = t.format as FootballFormat;
  const formation = formationOf(format, t.formation);
  const ids = [...new Set([t.ownerUserId, ...t.members.flatMap((m) => (m.userId ? [m.userId] : []))])];
  const users = await db.user.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, avatarUrl: true },
    take: ids.length,
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  const players: TeamPlayer[] = t.members.map((m) => {
    const u = m.userId ? byId.get(m.userId) : undefined;
    const slot = m.index !== null ? formation.slots[m.index] : undefined;
    return {
      memberId: m.id,
      userId: m.userId,
      name: m.userId ? (u?.name ?? null) : m.name,
      avatarUrl: avatarUrlOf(u?.avatarUrl),
      typed: m.userId === null,
      index: slot ? m.index : null,
      code: slot?.code ?? null,
      x: slot?.x ?? null,
      y: slot?.y ?? null,
      number: m.number,
      captain: m.captain,
      isYou: m.userId === viewerId,
    };
  });
  return {
    id: t.id,
    name: t.name,
    format,
    formation: formation.id,
    formations: Object.fromEntries(
      FOOTBALL_FORMATS.map((f) => [f, FORMATIONS[f].map((x) => x.id)]),
    ),
    kit: t.kit,
    positions: formation.slots.map((s, index) => ({
      index,
      code: s.code,
      x: s.x,
      y: s.y,
      memberId: players.find((p) => p.index === index)?.memberId ?? null,
    })),
    players,
    owner: { userId: t.ownerUserId, name: byId.get(t.ownerUserId)?.name ?? null },
    canEdit: t.ownerUserId === viewerId,
    chatId: t.conversationId,
  };
}

// ─── Writing (the owner) ────────────────────────────────────────────────

const KIT = /^#[0-9A-F]{6}$/;

function cleanName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length < 1 || name.length > 40) throw new TeamInvalidError('A name is 1–40 characters.');
  return name;
}

/** A new team: the owner stands in its first position. */
export async function createTeam(input: {
  userId: string;
  name: string;
  format: FootballFormat;
  formation?: string | null;
  kit?: string | null;
}): Promise<TeamView> {
  const name = cleanName(input.name);
  const kit =
    input.kit && KIT.test(input.kit.toUpperCase()) ? input.kit.toUpperCase() : DEFAULT_TEAM_KIT;
  const id = await runAsUserOnly(input.userId, async (db) => {
    // guardrail-allow: cross-tenant — the caller's own teams, by their id.
    const count = await db.team.count({ where: { ownerUserId: input.userId } });
    if (count >= MAX_TEAMS) throw new TeamLimitError('teams');
    // guardrail-allow: cross-tenant — the caller's own team.
    const team = await db.team.create({
      data: {
        ownerUserId: input.userId,
        name,
        format: input.format,
        formation: formationOf(input.format, input.formation).id,
        kit,
        members: { create: { userId: input.userId, index: 0 } },
      },
      select: { id: true },
    });
    return team.id;
  });
  const v = await getTeam(input.userId, id);
  if (!v) throw new TeamNotFoundError();
  return v;
}

/**
 * Rename, resize, reshape or recolour. A smaller size or another formation
 * keeps each placed player on the same index while it exists, else benches
 * them.
 */
export async function updateTeam(input: {
  userId: string;
  teamId: string;
  name?: string;
  format?: FootballFormat;
  formation?: string | null;
  kit?: string | null;
}): Promise<TeamView> {
  await owned(input.userId, input.teamId, async (db, t) => {
    const format = input.format ?? (t.format as FootballFormat);
    const data: { name?: string; format?: number; formation?: string; kit?: string } = {};
    if (input.name !== undefined) data.name = cleanName(input.name);
    if (input.format !== undefined) data.format = input.format;
    if (input.format !== undefined || input.formation !== undefined) {
      data.formation = formationOf(format, input.formation ?? t.formation).id;
    }
    if (input.kit) {
      const k = input.kit.toUpperCase();
      if (!KIT.test(k)) throw new TeamInvalidError('A kit is a #RRGGBB colour.');
      data.kit = k;
    }
    // guardrail-allow: cross-tenant — the caller's own team (RLS: its owner).
    await db.team.update({ where: { id: t.id }, data });
    if (format < (t.format as FootballFormat)) {
      // guardrail-allow: cross-tenant — the caller's own team's players.
      await db.teamMember.updateMany({
        where: { teamId: t.id, index: { gte: format } },
        data: { index: null },
      });
    }
  });
  await syncTeamChat(input.teamId);
  return mustView(input.userId, input.teamId);
}

/** Add somebody from the owner's close circle, or a typed name; on the bench unless `index` is free. */
export async function addTeamPlayer(input: {
  userId: string;
  teamId: string;
  playerUserId?: string | null;
  name?: string | null;
  index?: number | null;
}): Promise<TeamView> {
  if (!input.playerUserId === !input.name) {
    throw new TeamInvalidError('Either a player from your circle or a name.');
  }
  await owned(input.userId, input.teamId, async (db, t) => {
    if (t.members.length >= MAX_MEMBERS) throw new TeamLimitError('members');
    if (input.playerUserId) {
      const circle = await circleMemberIds(db, input.userId);
      if (!circle.includes(input.playerUserId) && input.playerUserId !== input.userId) {
        throw new TeamPlayerNotInCircleError();
      }
      if (t.members.some((m) => m.userId === input.playerUserId)) return;
    }
    const index = freeIndex(t, input.index);
    // guardrail-allow: cross-tenant — the caller's own team (RLS: its owner).
    await db.teamMember.create({
      data: {
        teamId: t.id,
        userId: input.playerUserId ?? null,
        name: input.playerUserId ? null : cleanName(input.name!),
        index,
      },
    });
  });
  await syncTeamChat(input.teamId);
  return mustView(input.userId, input.teamId);
}

function freeIndex(t: OwnedTeam, wanted: number | null | undefined): number | null {
  if (wanted === null || wanted === undefined) return null;
  if (wanted < 0 || wanted >= t.format) throw new TeamInvalidError('No such position.');
  return t.members.some((m) => m.index === wanted) ? null : wanted;
}

/**
 * Change one player: their position (whoever stood there takes theirs, or the
 * bench), benched, the number (0 takes it off), the captain (one a team).
 */
export async function updateTeamPlayer(input: {
  userId: string;
  teamId: string;
  memberId: string;
  index?: number;
  bench?: boolean;
  number?: number | null;
  captain?: boolean;
}): Promise<TeamView> {
  await owned(input.userId, input.teamId, async (db, t) => {
    const m = t.members.find((x) => x.id === input.memberId);
    if (!m) throw new TeamNotFoundError();
    if (input.bench) {
      // guardrail-allow: cross-tenant — the caller's own team's player.
      await db.teamMember.update({ where: { id: m.id }, data: { index: null } });
    } else if (input.index !== undefined) {
      if (input.index < 0 || input.index >= t.format)
        throw new TeamInvalidError('No such position.');
      const there = t.members.find((x) => x.index === input.index && x.id !== m.id);
      if (there) {
        // guardrail-allow: cross-tenant — the caller's own team's players.
        await db.teamMember.update({ where: { id: there.id }, data: { index: null } });
      }
      // guardrail-allow: cross-tenant — the caller's own team's player.
      await db.teamMember.update({ where: { id: m.id }, data: { index: input.index } });
      if (there && m.index !== null) {
        // guardrail-allow: cross-tenant — the caller's own team's player.
        await db.teamMember.update({ where: { id: there.id }, data: { index: m.index } });
      }
    }
    if (input.number !== undefined) {
      const n = input.number === 0 ? null : input.number;
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 99)) {
        throw new TeamInvalidError('A number is 1–99.');
      }
      // guardrail-allow: cross-tenant — the caller's own team's player.
      await db.teamMember.update({ where: { id: m.id }, data: { number: n } });
    }
    if (input.captain !== undefined) {
      if (input.captain) {
        // guardrail-allow: cross-tenant — the caller's own team's players.
        await db.teamMember.updateMany({
          where: { teamId: t.id, captain: true },
          data: { captain: false },
        });
      }
      // guardrail-allow: cross-tenant — the caller's own team's player.
      await db.teamMember.update({ where: { id: m.id }, data: { captain: input.captain } });
    }
  });
  return mustView(input.userId, input.teamId);
}

/** Take a player off the team; they leave the team chat. */
export async function removeTeamPlayer(input: {
  userId: string;
  teamId: string;
  memberId: string;
}): Promise<TeamView> {
  await owned(input.userId, input.teamId, async (db, t) => {
    // guardrail-allow: cross-tenant — the caller's own team's player.
    await db.teamMember.deleteMany({ where: { id: input.memberId, teamId: t.id } });
  });
  await syncTeamChat(input.teamId);
  return mustView(input.userId, input.teamId);
}

/** A player leaves a team they are in (the owner deletes the team instead). */
export async function leaveTeam(input: { userId: string; teamId: string }): Promise<void> {
  await runAsUserOnly(input.userId, (db) =>
    // guardrail-allow: cross-tenant — the caller's own membership (RLS: their row).
    db.teamMember.deleteMany({ where: { teamId: input.teamId, userId: input.userId } }),
  );
  await syncTeamChat(input.teamId);
}

/** The owner deletes the team. Its chat stays for the people in it, as a game's does. */
export async function deleteTeam(input: { userId: string; teamId: string }): Promise<void> {
  await owned(input.userId, input.teamId, async (db, t) => {
    // guardrail-allow: cross-tenant — the caller's own team.
    await db.team.delete({ where: { id: t.id } });
  });
}

type OwnedTeam = {
  id: string;
  format: number;
  formation: string;
  members: Array<{ id: string; userId: string | null; index: number | null }>;
};

/** The team, if the caller owns it (RLS); else not found. */
async function owned(
  userId: string,
  teamId: string,
  fn: (db: PrismaClient, t: OwnedTeam) => Promise<void>,
): Promise<void> {
  await runAsUserOnly(userId, async (db) => {
    // guardrail-allow: cross-tenant — the caller's own team (RLS: its owner).
    const t = await db.team.findFirst({
      where: { id: teamId, ownerUserId: userId },
      select: {
        id: true,
        format: true,
        formation: true,
        members: { select: { id: true, userId: true, index: true }, take: MAX_MEMBERS },
      },
    });
    if (!t) throw new TeamNotFoundError();
    await fn(db, t);
  });
}

async function mustView(userId: string, teamId: string): Promise<TeamView> {
  const v = await getTeam(userId, teamId);
  if (!v) throw new TeamNotFoundError();
  return v;
}

// ─── The team chat ──────────────────────────────────────────────────────

/** The chat's pair key: one chat per team, whoever races to make it. */
export function teamChatKey(teamId: string): string {
  return `team:${teamId}`;
}

function newConversationId(): string {
  let out = 'c';
  for (let i = 0; i < 24; i++) out += randomInt(36).toString(36);
  return out;
}

/**
 * Make the team chat's members the team's people on playerz: the owner and
 * every member with an account. Made once there are two; its title follows the
 * team's name. Never throws: the next change syncs it again.
 */
export async function syncTeamChat(teamId: string): Promise<string | null> {
  try {
    // guardrail-allow: cross-tenant — the team chat has no club; its roster is
    // the team's, read by the team's own id.
    return await runAsSuperuser(async (db) => {
      const t = await db.team.findUnique({
        where: { id: teamId },
        select: {
          ownerUserId: true,
          name: true,
          conversationId: true,
          members: {
            where: { userId: { not: null } },
            select: { userId: true },
            take: MAX_MEMBERS,
          },
        },
      });
      if (!t) return null;
      const roster = new Set([t.ownerUserId, ...t.members.map((m) => m.userId!)]);

      let conversationId = t.conversationId;
      if (!conversationId) {
        if (roster.size < 2) return null;
        const key = teamChatKey(teamId);
        const now = new Date();
        await db.conversation.createMany({
          data: [
            {
              id: newConversationId(),
              type: 'GROUP',
              tenantId: null,
              pairKey: key,
              title: t.name,
              createdById: t.ownerUserId,
              acceptedAt: now,
              lastMessageAt: now,
            },
          ],
          skipDuplicates: true,
        });
        const chat = await db.conversation.findFirst({
          where: { pairKey: key },
          select: { id: true },
        });
        if (!chat) return null;
        conversationId = chat.id;
        await db.team.updateMany({
          where: { id: teamId, conversationId: null },
          data: { conversationId },
        });
      } else {
        await db.conversation.updateMany({
          where: { id: conversationId },
          data: { title: t.name },
        });
      }

      const rows = await db.conversationParticipant.findMany({
        where: { conversationId },
        select: { userId: true, leftAt: true },
        take: MAX_MEMBERS * 2,
      });
      const present = new Map(rows.map((r) => [r.userId, r.leftAt]));
      const joining = [...roster].filter((u) => !present.has(u));
      if (joining.length > 0) {
        await db.conversationParticipant.createMany({
          data: joining.map((userId) => ({
            conversationId: conversationId!,
            userId,
            role: 'MEMBER',
          })),
          skipDuplicates: true,
        });
      }
      const back = [...roster].filter((u) => present.has(u) && present.get(u) !== null);
      if (back.length > 0) {
        await db.conversationParticipant.updateMany({
          where: { conversationId, userId: { in: back } },
          data: { leftAt: null },
        });
      }
      const gone = rows
        .filter((r) => r.leftAt === null && !roster.has(r.userId))
        .map((r) => r.userId);
      if (gone.length > 0) {
        await db.conversationParticipant.updateMany({
          where: { conversationId, userId: { in: gone }, leftAt: null },
          data: { leftAt: new Date() },
        });
      }
      return conversationId;
    });
  } catch (err) {
    logger.warn('team chat sync failed', {
      component: 'teams',
      teamId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
