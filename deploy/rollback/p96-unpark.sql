-- ROLLING FORWARD AGAIN AFTER p96-park.sql: put the parked rows back.
--
-- Run once the image with P96 is running again, never before: until then the
-- rows are unreadable to the running code, which is why they were parked.
-- Every notification and email_outbox row p96-park.sql moved aside goes back
-- where it was, and the park tables are dropped. Safe to run twice; a row
-- already back is skipped (ON CONFLICT DO NOTHING). A notice written again
-- while the rows were parked keeps the new row: the dedupe key is unique per
-- person, so the parked one is the row skipped.
--
--   docker exec -i playerz-db psql -U playerz -d playerz_production -v ON_ERROR_STOP=1 \
--     < /opt/playerz/repo/deploy/rollback/p96-unpark.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "p96_parked_notification" (LIKE "notification");
ALTER TABLE "p96_parked_notification" ALTER COLUMN "kind" TYPE TEXT;
CREATE TABLE IF NOT EXISTS "p96_parked_email_outbox" (LIKE "email_outbox");
ALTER TABLE "p96_parked_email_outbox" ALTER COLUMN "kind" TYPE TEXT;

-- Column by column, in the tables' own order, through a cast: the park tables
-- hold the kind as text.
DO $$
DECLARE
  t text;
  cols text;
  vals text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notification', 'email_outbox'] LOOP
    SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position),
           string_agg(
             CASE WHEN column_name = 'kind'
                  THEN format('%I::"NotificationKind"', column_name)
                  ELSE format('%I', column_name) END,
             ', ' ORDER BY ordinal_position)
    INTO cols, vals
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = t;
    EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM %I ON CONFLICT DO NOTHING',
      t, cols, vals, 'p96_parked_' || t);
  END LOOP;
END $$;

DROP TABLE "p96_parked_notification";
DROP TABLE "p96_parked_email_outbox";

COMMIT;
