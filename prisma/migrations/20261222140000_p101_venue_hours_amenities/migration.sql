-- P101: a venue's opening hours and amenities (#667). Owner, 2026-12-22: the
-- club fills in both in the club admin; the venue page and the v1 venue cards
-- show them.
--
-- DISPLAY ONLY. Booking still reads each court's own `court_availability`;
-- nothing here changes what can be booked.

-- ─── Opening hours: one row per day the venue opens ─────────────────────────
--
-- A day without a row is closed; a venue without any row has not given its
-- hours. Minutes from the venue's local midnight, on the quarter hour, one
-- window a day; 1440 is "24:00", open until midnight.
CREATE TABLE "venue_hours" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "openMinute" INTEGER NOT NULL,
    "closeMinute" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "venue_hours_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "venue_hours_venueId_dayOfWeek_key" ON "venue_hours"("venueId", "dayOfWeek");
CREATE INDEX "venue_hours_tenantId_idx" ON "venue_hours"("tenantId");

ALTER TABLE "venue_hours" ADD CONSTRAINT "venue_hours_venueId_fkey"
  FOREIGN KEY ("venueId") REFERENCES "venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The same limits the use case checks (src/lib/venues/facilities.ts), so a
-- writer that skips it still cannot store a day that closes before it opens.
ALTER TABLE "venue_hours" ADD CONSTRAINT venue_hours_day
  CHECK ("dayOfWeek" BETWEEN 0 AND 6);
ALTER TABLE "venue_hours" ADD CONSTRAINT venue_hours_window
  CHECK ("openMinute" >= 0 AND "closeMinute" <= 1440 AND "openMinute" < "closeMinute");
ALTER TABLE "venue_hours" ADD CONSTRAINT venue_hours_quarter
  CHECK ("openMinute" % 15 = 0 AND "closeMinute" % 15 = 0);

-- A row's club is its venue's club. Row security checks the row's own
-- `tenantId` against the bound club, and nothing else would stop a club from
-- writing a row with its own tenantId and ANOTHER club's venueId, which the
-- public pages would then show as that venue's hours. As venue_photo (P47).
-- Run as the writer: under the club's binding another club's venue is not
-- visible, so it reads as missing and is refused the same way.
CREATE OR REPLACE FUNCTION venue_hours_tenant_matches_venue() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  venue_tenant TEXT;
BEGIN
  SELECT "tenantId" INTO venue_tenant FROM "venue" WHERE "id" = NEW."venueId";
  IF venue_tenant IS NULL OR venue_tenant <> NEW."tenantId" THEN
    RAISE EXCEPTION 'venue_hours.tenantId must match its venue''s tenantId'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS venue_hours_tenant_matches_venue ON "venue_hours";
CREATE TRIGGER venue_hours_tenant_matches_venue
  BEFORE INSERT OR UPDATE OF "tenantId", "venueId" ON "venue_hours"
  FOR EACH ROW EXECUTE FUNCTION venue_hours_tenant_matches_venue();

-- Like every venue table: the club's staff read and write their own rows under
-- the club's binding; the public pages read through BYPASSRLS, filtered to
-- public venues by `publicVenueFilter` (#298).
ALTER TABLE "venue_hours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "venue_hours" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "venue_hours"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

CREATE POLICY superuser_bypass ON "venue_hours" TO app_superuser
  USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON "venue_hours" TO app_user, app_superuser;

-- ─── Amenities: codes on the venue row ──────────────────────────────────────
--
-- `amenityIds` has existed since P05 and nothing ever wrote it. It now holds
-- codes of VENUE_AMENITIES (the list and its labels live in the code). On the
-- venue row, so a page of venue cards reads them with the venue and needs no
-- second query; the venue's own row security covers it.
UPDATE "venue" SET "amenityIds" = '{}' WHERE "amenityIds" IS NULL;
ALTER TABLE "venue" ALTER COLUMN "amenityIds" SET DEFAULT '{}';
ALTER TABLE "venue" ALTER COLUMN "amenityIds" SET NOT NULL;
-- The list is short (eight today); twenty is room to grow, not a quota. Codes
-- are the list's own spelling, so free text cannot be stored here.
ALTER TABLE "venue" ADD CONSTRAINT venue_amenity_ids_shape
  CHECK (
    cardinality("amenityIds") <= 20
    AND array_to_string("amenityIds", ',') ~ '^([A-Z][A-Z_]{0,39}(,[A-Z][A-Z_]{0,39})*)?$'
  );
