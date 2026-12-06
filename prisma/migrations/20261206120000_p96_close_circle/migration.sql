-- P96: «Близък кръг», the close circle (owner decisions 2026-12-06).
--
-- Players connect by a request the other accepts. A host then adds a circle
-- member to a game straight away, and invites a player found by name (the
-- GAME_INVITED notice; the invitation itself comes in a later migration).
--
-- Additive: a new type, a new table the previous image never names, and three
-- NotificationKind values. Rolling back past P96 parks the rows that use them
-- (deploy/rollback/p96-park.sql, docs/deploy-gcp.md "Rolling back past p96").
SET lock_timeout = '5s';

-- ADD VALUE cannot be used in the transaction that adds it, and nothing below
-- uses it.
ALTER TYPE "NotificationKind" ADD VALUE 'CIRCLE_REQUESTED';
ALTER TYPE "NotificationKind" ADD VALUE 'CIRCLE_ACCEPTED';
ALTER TYPE "NotificationKind" ADD VALUE 'GAME_INVITED';

CREATE TYPE "CircleLinkStatus" AS ENUM ('PENDING', 'ACCEPTED');

CREATE TABLE "circle_link" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "addresseeId" TEXT NOT NULL,
    "status" "CircleLinkStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "circle_link_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "circle_link_not_self" CHECK ("requesterId" <> "addresseeId"),
    CONSTRAINT "circle_link_accepted_at" CHECK (("status" = 'ACCEPTED') = ("acceptedAt" IS NOT NULL))
);

CREATE UNIQUE INDEX "circle_link_requesterId_addresseeId_key" ON "circle_link"("requesterId", "addresseeId");
-- One row per pair, whichever way it was asked: A asking B while B's request
-- to A waits is answered by accepting B's, never by a second row.
CREATE UNIQUE INDEX "circle_link_pair_key"
  ON "circle_link"(LEAST("requesterId", "addresseeId"), GREATEST("requesterId", "addresseeId"));
CREATE INDEX "circle_link_addresseeId_status_idx" ON "circle_link"("addresseeId", "status");

-- The two people it names, as for user_block (P54); fails closed when
-- app.user_id is unset.
ALTER TABLE "circle_link" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "circle_link" FORCE ROW LEVEL SECURITY;

CREATE POLICY circle_link_select ON "circle_link" FOR SELECT
  USING (
    "requesterId" = current_setting('app.user_id', true)
    OR "addresseeId" = current_setting('app.user_id', true)
  );

-- Only the requester asks, and a request starts unanswered.
CREATE POLICY circle_link_insert ON "circle_link" FOR INSERT
  WITH CHECK (
    "requesterId" = current_setting('app.user_id', true)
    AND "status" = 'PENDING'
    AND "acceptedAt" IS NULL
  );

-- Only the addressee answers.
CREATE POLICY circle_link_update ON "circle_link" FOR UPDATE
  USING ("addresseeId" = current_setting('app.user_id', true))
  WITH CHECK ("addresseeId" = current_setting('app.user_id', true));

-- Either may end it: decline, cancel, remove.
CREATE POLICY circle_link_delete ON "circle_link" FOR DELETE
  USING (
    "requesterId" = current_setting('app.user_id', true)
    OR "addresseeId" = current_setting('app.user_id', true)
  );

CREATE POLICY superuser_bypass ON "circle_link" TO app_superuser USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON "circle_link" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "circle_link" TO app_superuser;

-- A deleted account gains nothing new (P69, #465).
DROP TRIGGER IF EXISTS circle_link_requester_account_not_deleted_trg ON "circle_link";
CREATE TRIGGER circle_link_requester_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "requesterId" ON "circle_link"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('requesterId');

DROP TRIGGER IF EXISTS circle_link_addressee_account_not_deleted_trg ON "circle_link";
CREATE TRIGGER circle_link_addressee_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "addresseeId" ON "circle_link"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('addresseeId');
