-- ROLLING FORWARD AGAIN AFTER p100-park.sql: put the parked rows back.
--
-- Run once the image with P100 is running again, never before: until then the
-- rows are unreadable to the running code, which is why they were parked.
-- Every moderation_case, content_report and email_outbox row p100-park.sql
-- moved aside goes back where it was, and the park tables are dropped. Safe
-- to run twice, and when nothing was parked; a row already back is skipped
-- (ON CONFLICT DO NOTHING).
--
--   docker exec -i playerz-db psql -U playerz -d playerz_production -v ON_ERROR_STOP=1 \
--     < /opt/playerz/repo/deploy/rollback/p100-unpark.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "p100_parked_moderation_case" (LIKE "moderation_case");
ALTER TABLE "p100_parked_moderation_case" ALTER COLUMN "subjectType" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p100_parked_content_report" (LIKE "content_report");
ALTER TABLE "p100_parked_content_report" ALTER COLUMN "subjectType" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p100_parked_email_outbox" (LIKE "email_outbox");
ALTER TABLE "p100_parked_email_outbox" ALTER COLUMN "kind" TYPE TEXT;

-- Column by column, in the tables' own order, through a cast: the park tables
-- hold the enum column as text.
DO $$
DECLARE
  t text;
  enum_col text;
  enum_type text;
  cols text;
  vals text;
BEGIN
  FOR t, enum_col, enum_type IN
    SELECT * FROM (VALUES
      ('moderation_case', 'subjectType', 'ModerationSubject'),
      ('content_report', 'subjectType', 'ModerationSubject'),
      ('email_outbox', 'kind', 'NotificationKind')) AS v(t, c, e)
  LOOP
    SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position),
           string_agg(
             CASE WHEN column_name = enum_col
                  THEN format('%I::%I', column_name, enum_type)
                  ELSE format('%I', column_name) END,
             ', ' ORDER BY ordinal_position)
    INTO cols, vals
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = t;
    EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM %I ON CONFLICT DO NOTHING',
      t, cols, vals, 'p100_parked_' || t);
  END LOOP;
END $$;

DROP TABLE "p100_parked_moderation_case";
DROP TABLE "p100_parked_content_report";
DROP TABLE "p100_parked_email_outbox";

COMMIT;
