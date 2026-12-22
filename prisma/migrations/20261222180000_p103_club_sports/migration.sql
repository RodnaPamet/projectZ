-- P103 (#724): the sports a club offers, stored on the club.
--
-- A club's admin names its places by what it has: «Писти» for a karting club,
-- «Игрища» for a football one. A club with no court yet had nothing to go on
-- but its tournaments and its coaches, so a new club read «място за игра»
-- until its first court. The owner (2026-12-22): the club's sports are set
-- when the club is created and edited in its admin, so the wording is right
-- from day one.
--
-- A list of the enum, as `player_profile."sports"` is: read and written as a
-- unit, never queried across clubs.
--
-- ═══ THE BACKFILL ═══
--
-- Every club that has courts gets their sports, archived courts included (the
-- admin's nouns count them too). Only a club whose list is still empty: run
-- again, it changes nothing, and a list a club has set is never overwritten.
-- `array_agg(DISTINCT … ORDER BY …)` orders by the enum's declaration order,
-- which is the order the application writes.
--
-- Rollback: additive. The previous image neither reads nor writes the column;
-- a club it creates gets the empty default, which reads as "nothing stored".
SET lock_timeout = '5s';

ALTER TABLE "venue_org" ADD COLUMN IF NOT EXISTS "sports" "SportType"[] DEFAULT ARRAY[]::"SportType"[];

UPDATE "venue_org" AS o
   SET "sports" = c."sports"
  FROM (
    SELECT "tenantId", array_agg(DISTINCT "sport" ORDER BY "sport") AS "sports"
      FROM "court"
     GROUP BY "tenantId"
  ) AS c
 WHERE c."tenantId" = o."id"
   AND cardinality(COALESCE(o."sports", ARRAY[]::"SportType"[])) = 0;
