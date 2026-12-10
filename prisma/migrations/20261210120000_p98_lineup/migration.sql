-- P98: the football lineup (#750, owner 2026-12-10).
--
-- Additive: a new type, two new tables the previous image never names, and a
-- nullable column on open_game_request that the previous image neither maps
-- nor writes. Rolling back past P98 parks nothing.
SET lock_timeout = '5s';

CREATE TYPE "LineupSide" AS ENUM ('A', 'B');

CREATE TABLE "booking_lineup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "format" SMALLINT NOT NULL,
    "formationA" TEXT NOT NULL,
    "formationB" TEXT NOT NULL,
    "kitA" TEXT NOT NULL,
    "kitB" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_lineup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_lineup_format" CHECK ("format" IN (5, 8, 11)),
    CONSTRAINT "booking_lineup_kits" CHECK ("kitA" ~ '^#[0-9A-F]{6}$' AND "kitB" ~ '^#[0-9A-F]{6}$')
);

CREATE UNIQUE INDEX "booking_lineup_bookingId_key" ON "booking_lineup"("bookingId");
CREATE INDEX "booking_lineup_tenantId_idx" ON "booking_lineup"("tenantId");
ALTER TABLE "booking_lineup" ADD CONSTRAINT "booking_lineup_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "lineup_slot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "lineupId" TEXT NOT NULL,
    "side" "LineupSide" NOT NULL,
    "index" SMALLINT NOT NULL,
    "userId" TEXT,
    "number" SMALLINT,
    "captain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lineup_slot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lineup_slot_index" CHECK ("index" >= 0 AND "index" < 11),
    CONSTRAINT "lineup_slot_number" CHECK ("number" IS NULL OR "number" BETWEEN 1 AND 99)
);

CREATE UNIQUE INDEX "lineup_slot_lineupId_side_index_key" ON "lineup_slot"("lineupId", "side", "index");
CREATE UNIQUE INDEX "lineup_slot_lineupId_userId_key" ON "lineup_slot"("lineupId", "userId");
-- One captain a side.
CREATE UNIQUE INDEX "lineup_slot_one_captain_key" ON "lineup_slot"("lineupId", "side") WHERE "captain";
CREATE INDEX "lineup_slot_tenantId_idx" ON "lineup_slot"("tenantId");
ALTER TABLE "lineup_slot" ADD CONSTRAINT "lineup_slot_lineupId_fkey"
  FOREIGN KEY ("lineupId") REFERENCES "booking_lineup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "open_game_request" ADD COLUMN "slotId" TEXT;
CREATE INDEX "open_game_request_slotId_idx" ON "open_game_request"("slotId");
ALTER TABLE "open_game_request" ADD CONSTRAINT "open_game_request_slotId_fkey"
  FOREIGN KEY ("slotId") REFERENCES "lineup_slot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The club's rows, as open_game (P61).
ALTER TABLE "booking_lineup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "booking_lineup" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "booking_lineup"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY superuser_bypass ON "booking_lineup" TO app_superuser
  USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "booking_lineup" TO app_user, app_superuser;

ALTER TABLE "lineup_slot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lineup_slot" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "lineup_slot"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY superuser_bypass ON "lineup_slot" TO app_superuser
  USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "lineup_slot" TO app_user, app_superuser;

-- A deleted account is put on no lineup (P69, #465).
DROP TRIGGER IF EXISTS lineup_slot_user_account_not_deleted_trg ON "lineup_slot";
CREATE TRIGGER lineup_slot_user_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "userId" ON "lineup_slot"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('userId');
