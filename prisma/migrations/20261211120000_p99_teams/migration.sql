-- P99: saved teams and their chats (#751, owner 2026-12-10).
--
-- Additive: a new pair of tables the previous image never names. Rolling back
-- past P99 parks nothing.
SET lock_timeout = '5s';

CREATE TABLE "team" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "format" SMALLINT NOT NULL,
    "formation" TEXT NOT NULL,
    "kit" TEXT NOT NULL,
    "conversationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_name" CHECK (char_length(btrim("name")) BETWEEN 1 AND 40),
    CONSTRAINT "team_format" CHECK ("format" IN (5, 8, 11)),
    CONSTRAINT "team_kit" CHECK ("kit" ~ '^#[0-9A-F]{6}$')
);
CREATE UNIQUE INDEX "team_conversationId_key" ON "team"("conversationId");
CREATE INDEX "team_ownerUserId_idx" ON "team"("ownerUserId");

CREATE TABLE "team_member" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT,
    "index" SMALLINT,
    "number" SMALLINT,
    "captain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_member_pkey" PRIMARY KEY ("id"),
    -- Somebody on playerz, or a typed name: exactly one.
    CONSTRAINT "team_member_who" CHECK (("userId" IS NULL) <> ("name" IS NULL)),
    CONSTRAINT "team_member_name" CHECK ("name" IS NULL OR char_length(btrim("name")) BETWEEN 1 AND 40),
    CONSTRAINT "team_member_index" CHECK ("index" IS NULL OR ("index" >= 0 AND "index" < 11)),
    CONSTRAINT "team_member_number" CHECK ("number" IS NULL OR "number" BETWEEN 1 AND 99)
);
CREATE UNIQUE INDEX "team_member_teamId_userId_key" ON "team_member"("teamId", "userId");
-- One player a position, one captain a team.
CREATE UNIQUE INDEX "team_member_position_key" ON "team_member"("teamId", "index") WHERE "index" IS NOT NULL;
CREATE UNIQUE INDEX "team_member_captain_key" ON "team_member"("teamId") WHERE "captain";
CREATE INDEX "team_member_userId_idx" ON "team_member"("userId");
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_teamId_fkey"
  FOREIGN KEY ("teamId") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The owner's (P96's shape for the circle): the team row by its owner, a
-- member row by its team's owner, and a member's own row, which they may
-- delete (leaving the team). Reading a team one plays in is the use case's.
ALTER TABLE "team" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team" FORCE ROW LEVEL SECURITY;
CREATE POLICY team_owner ON "team"
  USING ("ownerUserId" = current_setting('app.user_id', true))
  WITH CHECK ("ownerUserId" = current_setting('app.user_id', true));
CREATE POLICY superuser_bypass ON "team" TO app_superuser USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "team" TO app_user, app_superuser;

ALTER TABLE "team_member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_member" FORCE ROW LEVEL SECURITY;
CREATE POLICY team_member_owner ON "team_member"
  USING (EXISTS (SELECT 1 FROM "team" t WHERE t."id" = "teamId"))
  WITH CHECK (EXISTS (SELECT 1 FROM "team" t WHERE t."id" = "teamId"));
CREATE POLICY team_member_self ON "team_member" FOR SELECT
  USING ("userId" = current_setting('app.user_id', true));
CREATE POLICY team_member_leave ON "team_member" FOR DELETE
  USING ("userId" = current_setting('app.user_id', true));
CREATE POLICY superuser_bypass ON "team_member" TO app_superuser USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "team_member" TO app_user, app_superuser;

-- A deleted account owns no new team and joins none (P69, #465).
DROP TRIGGER IF EXISTS team_owner_user_account_not_deleted_trg ON "team";
CREATE TRIGGER team_owner_user_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "ownerUserId" ON "team"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('ownerUserId');
DROP TRIGGER IF EXISTS team_member_user_account_not_deleted_trg ON "team_member";
CREATE TRIGGER team_member_user_account_not_deleted_trg
  BEFORE INSERT OR UPDATE OF "userId" ON "team_member"
  FOR EACH ROW EXECUTE FUNCTION account_not_deleted('userId');
