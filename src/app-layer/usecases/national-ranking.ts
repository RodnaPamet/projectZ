import { Prisma, type PrismaClient, type SportType } from '@prisma/client';

import { firstName } from '@/app-layer/usecases/booking-players';
import { blockedEitherWay } from '@/app-layer/usecases/messaging-directory';
import { PLAYING_KINDS, playsAsPlayer } from '@/lib/auth/account-kind';
import { runAsSuperuser } from '@/lib/db/rls-middleware';
import { avatarUrlOf } from '@/lib/media/avatar-url';
import { levelOfMean } from '@/lib/ratings/levels';
import { NATIONAL_MIN_RESULTS } from '@/lib/ratings/thresholds';

/**
 * ONE NATIONAL RANKING PER SPORT (#795; owner 2026-12-23, from #668).
 *
 *   whose        every player rated in the sport: the rating playerz already
 *                keeps per sport (`skill_rating_history`, its newest row)
 *   who is in    a public rating («Показвай нивото ми» on, decision 36) and
 *                5 or more counted results in the sport; an account that
 *                plays (`playsAsPlayer`: a PLAYER, or a COACH, who "can do
 *                everything a player can", #377); never a deleted one
 *   in order     the club leaderboard's (#578): the engine's mean, highest
 *                first; more matches, then the id, break a tie. Every row a
 *                place of its own, so «12-и» is one person
 *   rounding     the level shown is the leaderboard's, one decimal on 1–7
 *                (`levelOfMean`); the order is the unrounded mean, so two
 *                players both shown 4,3 still have an order
 *   to whom      the player's own place on their profile («12-и в България ·
 *                тенис»), or why they are not in it; the list itself to
 *                signed-in players, by first name, nobody in a block with
 *                the viewer (the leaderboard's privacy, decision 49)
 *
 * The threshold is the count alone, as the owner put it ("5 or more reported
 * results"). The club leaderboard also drops a level six months old (decision
 * 48); the national one does not, so a player who stopped is still placed
 * where their results left them.
 *
 * ═══ ONE WINDOW, NOT A SORT IN NODE ═══
 *
 * The leaderboard reads one club's few hundred players and sorts them here.
 * The country's players are every rated player, so the ranking is one query:
 * each player's newest row in the sport (`DISTINCT ON`, along P105's index,
 * sport first), the filters, and `ROW_NUMBER()` over the order above. A
 * place is the same number for every viewer: a block hides a row from the
 * list, it does not move anyone up.
 *
 * The cost is one pass over the sport's history rows, not over its players:
 * `DISTINCT ON` reads every row to keep each player's newest. A page of the
 * list is one such pass (the total rides on its rows); a profile's place is
 * another, on every `GET /me/stats`. Fine while the history is a pilot's; a
 * table of each player's current rating would make it a read of the players
 * alone, should it grow.
 *
 * Nothing here looks at the ranking module's switch: as every results API,
 * it answers either way (docs/ranking.md), and the pages ask only while it
 * is on. So `GET /me/stats` pays for the place while the module is off too,
 * as it does for the club standing beside it.
 */

export { NATIONAL_MIN_RESULTS };
/** Rows in one page of the list. */
export const RANKING_PAGE_DEFAULT = 20;
export const RANKING_PAGE_MAX = 50;

/**
 * Why a player is not in a sport's ranking:
 *
 *   HIDDEN        their rating is not public: they switched «Показвай нивото
 *                 ми» off
 *   FEW_RESULTS   fewer than 5 counted results in the sport (`matchesPlayed`
 *                 says how many)
 *   NOT_PLAYING   an account that does not play: a club's, or one not yet
 *                 decided (#263)
 *
 * Hidden comes first: it is the one the player can change today.
 */
export type NationalAbsence = 'HIDDEN' | 'FEW_RESULTS' | 'NOT_PLAYING';

export interface NationalStanding {
  sport: SportType;
  /** 1 for the top. Null while not ranked: `absent` says why. */
  position: number | null;
  /** Everyone ranked in the sport. */
  total: number;
  /** The level everyone sees, 1–7, one decimal; null before a first counted result. */
  level: number | null;
  /** Counted results in the sport. */
  matchesPlayed: number;
  absent: NationalAbsence | null;
}

export interface NationalRow {
  position: number;
  userId: string;
  /** The first word of the name, as an invitation shows a booker; null without one. */
  firstName: string | null;
  avatarUrl: string | null;
  /** 1–7, one decimal. */
  level: number;
  matchesPlayed: number;
}

export interface NationalRankingPage {
  sport: SportType;
  total: number;
  items: NationalRow[];
  /** The last place on this page; null at the end. */
  nextCursor: string | null;
}

/**
 * The ranked players of `sports`, as a SQL fragment for a `WITH`: their
 * newest rating row in each, filtered, numbered within the sport. Columns:
 * sport, userId, engine, mu, matchesPlayed, position, total.
 */
function rankedSql(sports: readonly SportType[]): Prisma.Sql {
  return Prisma.sql`
    latest AS (
      SELECT DISTINCT ON (h."sport", h."userId")
             h."sport", h."userId", h."engine", h."mu", h."matchesPlayed"
        FROM "skill_rating_history" h
       WHERE h."sport" = ANY(${[...sports]}::"SportType"[])
       -- Two rows in the same instant are the leaderboard's tie too
       -- (\`latestRows\`); the later count is the newer row.
       ORDER BY h."sport", h."userId", h."computedAt" DESC, h."matchesPlayed" DESC
    ),
    ranked AS (
      SELECT l."sport", l."userId", l."engine", l."mu", l."matchesPlayed",
             ROW_NUMBER() OVER (
               PARTITION BY l."sport"
               ORDER BY l."mu" DESC, l."matchesPlayed" DESC, l."userId" COLLATE "C" ASC
             )::int AS "position",
             COUNT(*) OVER (PARTITION BY l."sport")::int AS "total"
        FROM latest l
        JOIN "app_user" u ON u."id" = l."userId"
       WHERE u."deletedAt" IS NULL
         AND u."ratingPublic" = true
         AND u."accountKind"::text IN (${Prisma.join([...PLAYING_KINDS])})
         AND l."matchesPlayed" >= ${NATIONAL_MIN_RESULTS}
    )`;
}

/** `nationalStandings` on a handle that reads every player's rows. */
export async function nationalStandingsIn(
  db: PrismaClient,
  userId: string,
  sports: readonly SportType[],
): Promise<NationalStanding[]> {
  const wanted = [...new Set(sports)];
  if (wanted.length === 0) return [];

  const [user, mine, ranked] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { ratingPublic: true, accountKind: true, deletedAt: true },
    }),
    db.$queryRaw<
      Array<{
        sport: SportType;
        engine: 'OPENSKILL' | 'GLICKO2';
        mu: unknown;
        matchesPlayed: number;
      }>
    >`
      SELECT DISTINCT ON (h."sport") h."sport", h."engine", h."mu", h."matchesPlayed"
        FROM "skill_rating_history" h
       WHERE h."userId" = ${userId}
         AND h."sport" = ANY(${wanted}::"SportType"[])
       ORDER BY h."sport", h."computedAt" DESC, h."matchesPlayed" DESC`,
    db.$queryRaw<Array<{ sport: SportType; total: number; position: number | null }>>`
      WITH ${rankedSql(wanted)}
      SELECT r."sport", MAX(r."total")::int AS "total",
             MAX(CASE WHEN r."userId" = ${userId} THEN r."position" END)::int AS "position"
        FROM ranked r
       GROUP BY r."sport"`,
  ]);

  const rating = new Map(mine.map((m) => [m.sport, m]));
  const board = new Map(ranked.map((r) => [r.sport, r]));
  return wanted.map((sport) => {
    const r = rating.get(sport);
    const b = board.get(sport);
    const matchesPlayed = r?.matchesPlayed ?? 0;
    const position = b?.position ?? null;
    const absent: NationalAbsence | null =
      position !== null
        ? null
        : !user || user.deletedAt || !playsAsPlayer(user.accountKind)
          ? 'NOT_PLAYING'
          : !user.ratingPublic
            ? 'HIDDEN'
            : 'FEW_RESULTS';
    return {
      sport,
      position,
      total: b?.total ?? 0,
      level: r ? levelOfMean(r.engine, Number(r.mu)) : null,
      matchesPlayed,
      absent,
    };
  });
}

/**
 * The caller's place in each of `sports`, or why they have none: for their
 * own profile. One entry a sport, in the order asked.
 */
export async function nationalStandings(
  userId: string,
  sports: readonly SportType[],
): Promise<NationalStanding[]> {
  // guardrail-allow: cross-tenant — the ratings are global rows with no RLS,
  // and a place is counted among every ranked player's; nothing of theirs is
  // returned but the count. The caller's own rows otherwise.
  return runAsSuperuser((db) => nationalStandingsIn(db, userId, sports));
}

/**
 * One page of `sport`'s ranking for `viewerId`: from the top, or after the
 * place `cursor` names. Nobody in a block with the viewer is listed; their
 * place stays theirs, so the numbers may skip one.
 */
export async function nationalRanking(
  sport: SportType,
  viewerId: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<NationalRankingPage> {
  const limit = Math.min(Math.max(opts.limit ?? RANKING_PAGE_DEFAULT, 1), RANKING_PAGE_MAX);
  const after = opts.cursor ? Number(opts.cursor) : 0;

  // guardrail-allow: cross-tenant — app_user and the ratings are global; the
  // rows are the public card (first name, picture, level) of players whose
  // rating is public, without anyone in a block with the viewer.
  return runAsSuperuser(async (db) => {
    const blocked = await blockedEitherWay(db, viewerId);
    // `total` rides on every row (the window's COUNT), so a page is one pass
    // over the sport's history. Only a page with no rows, past the end or
    // every row left in a block, asks for the count on its own.
    const rows = await db.$queryRaw<
      Array<{
        userId: string;
        engine: 'OPENSKILL' | 'GLICKO2';
        mu: unknown;
        matchesPlayed: number;
        position: number;
        total: number;
        name: string | null;
        avatarUrl: string | null;
      }>
    >`
      WITH ${rankedSql([sport])}
      SELECT r."userId", r."engine", r."mu", r."matchesPlayed", r."position", r."total",
             u."name", u."avatarUrl"
        FROM ranked r
        JOIN "app_user" u ON u."id" = r."userId"
       WHERE r."position" > ${after}
         ${blocked.length > 0 ? Prisma.sql`AND r."userId" NOT IN (${Prisma.join(blocked)})` : Prisma.empty}
       ORDER BY r."position"
       LIMIT ${limit + 1}`;
    const total =
      rows[0]?.total ??
      (
        await db.$queryRaw<Array<{ total: number }>>`
          WITH ${rankedSql([sport])}
          SELECT COUNT(*)::int AS "total" FROM ranked`
      )[0]?.total ??
      0;

    const page = rows.slice(0, limit);
    return {
      sport,
      total,
      items: page.map((r) => ({
        position: r.position,
        userId: r.userId,
        firstName: firstName(r.name),
        avatarUrl: avatarUrlOf(r.avatarUrl),
        level: levelOfMean(r.engine, Number(r.mu)),
        matchesPlayed: r.matchesPlayed,
      })),
      nextCursor: rows.length > limit ? String(page.at(-1)!.position) : null,
    };
  });
}
