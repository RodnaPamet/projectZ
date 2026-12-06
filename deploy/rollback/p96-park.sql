-- ROLLING BACK PAST P96: park every row the previous image cannot read.
--
-- P96 («Близък кръг», owner 2026-12-06) added three values to
-- "NotificationKind": CIRCLE_REQUESTED, CIRCLE_ACCEPTED and GAME_INVITED. An
-- image built before P96 was generated without them, and Prisma 7 REFUSES a
-- whole query that reads one:
--
--     PrismaClientKnownRequestError: Value 'CIRCLE_REQUESTED' not found in enum 'NotificationKind'
--
-- The bell reads a person's notifications on every page, so one circle request
-- would break the previous image's bell for the person asked. Run this BEFORE
-- starting the previous image, and `p96-unpark.sql` after rolling forward
-- again (docs/deploy-gcp.md, "Rolling back past p96").
--
-- What it does, in one transaction: every notification and email_outbox row
-- of those kinds is copied to a park table and removed. Then every column of
-- type NotificationKind, found from the catalogue, is checked, and if any
-- still holds one the transaction is rolled back. The circle_link table stays:
-- the previous image never names it.
--
-- Safe to run twice. Run as the database owner:
--
--   docker exec -i playerz-db psql -U playerz -d playerz_production -v ON_ERROR_STOP=1 \
--     < /opt/playerz/repo/deploy/rollback/p96-park.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "p96_parked_notification" (LIKE "notification");
ALTER TABLE "p96_parked_notification" ALTER COLUMN "kind" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p96_parked_email_outbox" (LIKE "email_outbox");
ALTER TABLE "p96_parked_email_outbox" ALTER COLUMN "kind" TYPE TEXT;

INSERT INTO "p96_parked_notification"
SELECT * FROM "notification" WHERE "kind"::text IN ('CIRCLE_REQUESTED', 'CIRCLE_ACCEPTED', 'GAME_INVITED');
DELETE FROM "notification" WHERE "kind"::text IN ('CIRCLE_REQUESTED', 'CIRCLE_ACCEPTED', 'GAME_INVITED');

INSERT INTO "p96_parked_email_outbox"
SELECT * FROM "email_outbox" WHERE "kind"::text IN ('CIRCLE_REQUESTED', 'CIRCLE_ACCEPTED', 'GAME_INVITED');
DELETE FROM "email_outbox" WHERE "kind"::text IN ('CIRCLE_REQUESTED', 'CIRCLE_ACCEPTED', 'GAME_INVITED');

DO $$
DECLARE
  col record;
  n bigint;
BEGIN
  FOR col IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND c.udt_name = 'NotificationKind'
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM %I WHERE %I::text IN (''CIRCLE_REQUESTED'', ''CIRCLE_ACCEPTED'', ''GAME_INVITED'')',
      col.table_name, col.column_name) INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION
        'p96 park: %.% still holds % row(s) of the kinds P96 added, which the previous image cannot read. Nothing was parked.',
        col.table_name, col.column_name, n;
    END IF;
  END LOOP;
END $$;

COMMIT;
