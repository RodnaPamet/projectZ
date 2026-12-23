-- ROLLING BACK PAST P100: park every row the previous image cannot read.
--
-- P100 (#715, notices of illegal content under the DSA, Art. 16) added
-- `ILLEGAL_CONTENT_NOTICE` to "ModerationSubject" and `NOTICE_RECEIVED` and
-- `NOTICE_DECIDED` to "NotificationKind". An image built before P100 was
-- generated without them, and Prisma 7 REFUSES a whole query that reads one:
--
--     PrismaClientKnownRequestError: Value 'ILLEGAL_CONTENT_NOTICE' not found in enum 'ModerationSubject'
--
-- The previous image's moderation queue reads every OPEN case, whatever its
-- subject, so ONE notice would break the whole platform queue; and its outbox
-- drain claims every due email. Run this BEFORE starting the previous image,
-- and `p100-unpark.sql` after rolling forward again (docs/deploy-gcp.md,
-- "Rolling back past p100").
--
-- What it does, in one transaction: every moderation_case and content_report
-- row about a notice, and every email_outbox row of the two new kinds, is
-- copied to a park table and removed. Then every column of either enum type,
-- found from the catalogue, is checked; if any still holds a value P100
-- added, the transaction is rolled back. The illegal_content_notice table
-- stays: the previous image never names it.
--
-- Safe to run twice. Run as the database owner:
--
--   docker exec -i playerz-db psql -U playerz -d playerz_production -v ON_ERROR_STOP=1 \
--     < /opt/playerz/repo/deploy/rollback/p100-park.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "p100_parked_moderation_case" (LIKE "moderation_case");
ALTER TABLE "p100_parked_moderation_case" ALTER COLUMN "subjectType" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p100_parked_content_report" (LIKE "content_report");
ALTER TABLE "p100_parked_content_report" ALTER COLUMN "subjectType" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p100_parked_email_outbox" (LIKE "email_outbox");
ALTER TABLE "p100_parked_email_outbox" ALTER COLUMN "kind" TYPE TEXT;

INSERT INTO "p100_parked_moderation_case"
SELECT * FROM "moderation_case" WHERE "subjectType"::text = 'ILLEGAL_CONTENT_NOTICE';
DELETE FROM "moderation_case" WHERE "subjectType"::text = 'ILLEGAL_CONTENT_NOTICE';

INSERT INTO "p100_parked_content_report"
SELECT * FROM "content_report" WHERE "subjectType"::text = 'ILLEGAL_CONTENT_NOTICE';
DELETE FROM "content_report" WHERE "subjectType"::text = 'ILLEGAL_CONTENT_NOTICE';

INSERT INTO "p100_parked_email_outbox"
SELECT * FROM "email_outbox" WHERE "kind"::text IN ('NOTICE_RECEIVED', 'NOTICE_DECIDED');
DELETE FROM "email_outbox" WHERE "kind"::text IN ('NOTICE_RECEIVED', 'NOTICE_DECIDED');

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
      AND c.udt_name IN ('ModerationSubject', 'NotificationKind')
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM %I WHERE %I::text IN (''ILLEGAL_CONTENT_NOTICE'', ''NOTICE_RECEIVED'', ''NOTICE_DECIDED'')',
      col.table_name, col.column_name) INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION
        'p100 park: %.% still holds % row(s) of the values P100 added, which the previous image cannot read. Nothing was parked.',
        col.table_name, col.column_name, n;
    END IF;
  END LOOP;
END $$;

COMMIT;
