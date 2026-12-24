-- P104: players pick a side in an open game (#796, owner 2026-12-23).
--
-- A game of a sport played in teams or pairs (football, padel, doubles tennis
-- and the like), for four players or more, has two halves. Each player is on
-- one: they pick it when they ask to join, switch while the other half has
-- room, and the booker moves anybody. Singles has nothing to choose.
--
-- Three nullable columns of the type P98 made for the lineup's halves:
--
--   booking_participant."side"   the half of everybody on the booking but the
--                                booker (a link, an invitation, open play);
--   open_game."bookerSide"       the booker's, who has no participant row;
--   open_game_request."side"     the half asked for, put into effect when the
--                                booker accepts.
--
-- ═══ THE BACKFILL ═══
--
-- The games that have sides today, by the rule the application applies
-- (`src/lib/open-play/sides.ts`): the court's sport plays in teams (the
-- registry's `perSide` above one; `tests/unit/open-play/sides.test.ts` checks
-- this list against it) and the game is for four or more, the players on it,
-- the places invitations hold and the spots still wanted. Their players get
-- halves by join order, as a read of a game with no sides written fills them:
-- the booker on A, then each player on the half with more room, which with
-- two equal halves alternates B, A, B, A. So the halves come out balanced.
-- Without a booker (a deleted account), the first player is on A.
--
-- Only NULL sides are written, and the columns are added only when missing,
-- so running it again changes nothing.
--
-- Rollback: additive. The previous image neither maps nor writes the columns;
-- a player it adds has no side, which reads as the half with more room.
SET lock_timeout = '5s';

ALTER TABLE "booking_participant" ADD COLUMN IF NOT EXISTS "side" "LineupSide";
ALTER TABLE "open_game" ADD COLUMN IF NOT EXISTS "bookerSide" "LineupSide";
ALTER TABLE "open_game_request" ADD COLUMN IF NOT EXISTS "side" "LineupSide";

-- The same games twice: the booker's half first, then everybody else's. The
-- first statement writes no participant row, so the second sees the games
-- exactly as the first did.
WITH sided AS (
  SELECT g.id AS "gameId", b.id AS "bookingId", (b."bookedByUserId" IS NOT NULL) AS "hasBooker"
    FROM "open_game" g
    JOIN "booking" b ON b.id = g."bookingId"
    JOIN "court" r ON r.id = b."resourceId"
    CROSS JOIN LATERAL (
      SELECT (SELECT count(*) FROM "booking_participant" p WHERE p."bookingId" = b.id) AS "on",
             (SELECT count(*) FROM "game_invitation" i
               WHERE i."bookingId" = b.id AND i.status = 'PENDING' AND i.position IS NOT NULL) AS "held",
             (SELECT count(*) FROM "open_game_request" q
               WHERE q."gameId" = g.id AND q.status = 'ACCEPTED') AS "accepted"
    ) AS c
   WHERE r.sport IN (
           'TENNIS', 'PADEL', 'BADMINTON', 'TABLE_TENNIS', 'BEACH_TENNIS', 'PICKLEBALL',
           'FOOTBALL', 'FOOTBALL5', 'BASKETBALL', 'VOLLEYBALL', 'BEACH_VOLLEYBALL', 'HANDBALL',
           'ESPORTS'
         )
     AND (b."bookedByUserId" IS NOT NULL)::int + c."on" + c."held"
         + greatest(0, least(g."spotsWanted" - c."accepted", r.capacity - 1 - c."on" - c."held"))
         >= 4
)
UPDATE "open_game" AS g
   SET "bookerSide" = 'A'
  FROM sided s
 WHERE s."gameId" = g.id
   AND s."hasBooker"
   AND g."bookerSide" IS NULL;

WITH sided AS (
  SELECT g.id AS "gameId", b.id AS "bookingId", (b."bookedByUserId" IS NOT NULL) AS "hasBooker"
    FROM "open_game" g
    JOIN "booking" b ON b.id = g."bookingId"
    JOIN "court" r ON r.id = b."resourceId"
    CROSS JOIN LATERAL (
      SELECT (SELECT count(*) FROM "booking_participant" p WHERE p."bookingId" = b.id) AS "on",
             (SELECT count(*) FROM "game_invitation" i
               WHERE i."bookingId" = b.id AND i.status = 'PENDING' AND i.position IS NOT NULL) AS "held",
             (SELECT count(*) FROM "open_game_request" q
               WHERE q."gameId" = g.id AND q.status = 'ACCEPTED') AS "accepted"
    ) AS c
   WHERE r.sport IN (
           'TENNIS', 'PADEL', 'BADMINTON', 'TABLE_TENNIS', 'BEACH_TENNIS', 'PICKLEBALL',
           'FOOTBALL', 'FOOTBALL5', 'BASKETBALL', 'VOLLEYBALL', 'BEACH_VOLLEYBALL', 'HANDBALL',
           'ESPORTS'
         )
     AND (b."bookedByUserId" IS NOT NULL)::int + c."on" + c."held"
         + greatest(0, least(g."spotsWanted" - c."accepted", r.capacity - 1 - c."on" - c."held"))
         >= 4
)
UPDATE "booking_participant" AS p
   SET "side" = CASE WHEN (o.n + CASE WHEN o."hasBooker" THEN 0 ELSE 1 END) % 2 = 1
                     THEN 'B'::"LineupSide" ELSE 'A'::"LineupSide" END
  FROM (
    SELECT p2.id, s."hasBooker",
           row_number() OVER (PARTITION BY p2."bookingId" ORDER BY p2."joinedAt", p2.position) AS n
      FROM "booking_participant" p2
      JOIN sided s ON s."bookingId" = p2."bookingId"
  ) AS o
 WHERE o.id = p.id
   AND p."side" IS NULL;
