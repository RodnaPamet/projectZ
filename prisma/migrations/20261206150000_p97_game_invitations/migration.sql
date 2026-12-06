-- P97: invitations to a game for players found by name (#742, «Близък кръг»
-- part B, owner decisions 2026-12-06).
--
-- Additive: a new type and a new table the previous image never names. The
-- notice (GAME_INVITED) was added to NotificationKind in P96, with its park
-- script, so rolling back past P97 parks nothing new.
SET lock_timeout = '5s';

CREATE TYPE "GameInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'LAPSED');

CREATE TABLE "game_invitation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "inviteeId" TEXT NOT NULL,
    "status" "GameInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "position" INTEGER,
    "participantId" TEXT,
    "invitedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_invitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "game_invitation_not_self" CHECK ("inviterId" <> "inviteeId"),
    -- A waiting invitation holds a place; nothing else does.
    CONSTRAINT "game_invitation_position_held" CHECK (("status" = 'PENDING') = ("position" IS NOT NULL)),
    CONSTRAINT "game_invitation_position_range" CHECK ("position" IS NULL OR "position" >= 2)
);

CREATE UNIQUE INDEX "game_invitation_participantId_key" ON "game_invitation"("participantId");
CREATE UNIQUE INDEX "game_invitation_bookingId_inviteeId_key" ON "game_invitation"("bookingId", "inviteeId");
-- Two waiting invitations never hold the same place.
CREATE UNIQUE INDEX "game_invitation_held_position_key"
  ON "game_invitation"("bookingId", "position") WHERE "status" = 'PENDING';
CREATE INDEX "game_invitation_tenantId_idx" ON "game_invitation"("tenantId");
CREATE INDEX "game_invitation_inviteeId_status_idx" ON "game_invitation"("inviteeId", "status");
CREATE INDEX "game_invitation_status_idx" ON "game_invitation"("status");

ALTER TABLE "game_invitation" ADD CONSTRAINT "game_invitation_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The club's rows, as open_game_request (P61).
ALTER TABLE "game_invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "game_invitation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "game_invitation"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY superuser_bypass ON "game_invitation" TO app_superuser
  USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "game_invitation" TO app_user, app_superuser;

-- A deleted account gains nothing new (P69, #465).
DROP TRIGGER IF EXISTS game_invitation_inviter_account_not_deleted_trg ON "game_invitation";
CREATE TRIGGER game_invitation_inviter_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "inviterId" ON "game_invitation"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('inviterId');

DROP TRIGGER IF EXISTS game_invitation_invitee_account_not_deleted_trg ON "game_invitation";
CREATE TRIGGER game_invitation_invitee_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "inviteeId" ON "game_invitation"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('inviteeId');
