-- P100 (#715): notices of illegal content from anyone, with or without an
-- account (the Digital Services Act, Regulation (EU) 2022/2065, Art. 16), into
-- the platform moderation queue; and the two emails the Act asks for, a
-- receipt and the decision, to the address the sender gave.
--
-- ADDITIVE for every reader: one table, three enum values, and the outbox's
-- two CHECKs widened by one category.
--
-- The previous image never names `illegal_content_notice`. It cannot read a
-- moderation_case or an email_outbox row that uses a value added here, so
-- rolling back past P100 runs deploy/rollback/p100-park.sql first
-- (docs/deploy-gcp.md, "Rolling back past p100").
SET lock_timeout = '5s';

-- ─── Enums ───────────────────────────────────────────────────────────

-- AlterEnum: a case about a notice. ADD VALUE runs inside a transaction on
-- Postgres 12+; the values are not used in this migration.
ALTER TYPE "ModerationSubject" ADD VALUE 'ILLEGAL_CONTENT_NOTICE';

-- AlterEnum: the receipt and the decision, email only.
ALTER TYPE "NotificationKind" ADD VALUE 'NOTICE_RECEIVED';
ALTER TYPE "NotificationKind" ADD VALUE 'NOTICE_DECIDED';

-- ─── The notices ─────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "illegal_content_notice" (
    "id" TEXT NOT NULL,
    "contentUrl" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "notifierName" TEXT,
    "notifierEmail" TEXT,
    "goodFaith" BOOLEAN NOT NULL,
    "locale" "Locale" NOT NULL,
    "contactErasedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "illegal_content_notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: the retention sweep, oldest first.
CREATE INDEX "illegal_content_notice_createdAt_idx" ON "illegal_content_notice"("createdAt");

-- The form validates all of this with zod; these are the guarantee that
-- nothing else can store a notice the Act would not count as one.
ALTER TABLE "illegal_content_notice" ADD CONSTRAINT illegal_content_notice_category
  CHECK ("category" IN (
    'csam', 'terrorism', 'hate', 'violence', 'privacy', 'intellectualProperty', 'fraud', 'other'
  ));

ALTER TABLE "illegal_content_notice" ADD CONSTRAINT illegal_content_notice_good_faith
  CHECK ("goodFaith");

ALTER TABLE "illegal_content_notice" ADD CONSTRAINT illegal_content_notice_url
  CHECK ("contentUrl" ~ '^https?://' AND char_length("contentUrl") <= 2048);

ALTER TABLE "illegal_content_notice" ADD CONSTRAINT illegal_content_notice_lengths
  CHECK (
    char_length("explanation") BETWEEN 1 AND 5000
    AND ("notifierName" IS NULL OR char_length("notifierName") BETWEEN 1 AND 120)
    AND ("notifierEmail" IS NULL OR char_length("notifierEmail") BETWEEN 3 AND 254)
  );

-- Name and address are required (Art. 16(2)(c)) except for child sexual abuse
-- material, and after the retention sweep has cleared them.
ALTER TABLE "illegal_content_notice" ADD CONSTRAINT illegal_content_notice_contact
  CHECK (
    "category" = 'csam'
    OR "contactErasedAt" IS NOT NULL
    OR ("notifierName" IS NOT NULL AND "notifierEmail" IS NOT NULL)
  );

-- ─── RLS ─────────────────────────────────────────────────────────────
--
-- Nobody's row, as `contact_request` (P50): an anonymous sender writes it and
-- the platform reads it. `app_user` gets nothing; the form's Server Action
-- writes BYPASSRLS, the queue reads through `asPlatformAdmin` (BYPASSRLS,
-- audited), and the retention sweep is machine work.
ALTER TABLE "illegal_content_notice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "illegal_content_notice" FORCE ROW LEVEL SECURITY;

CREATE POLICY illegal_content_notice_deny_all ON "illegal_content_notice"
  USING (false)
  WITH CHECK (false);

CREATE POLICY superuser_bypass ON "illegal_content_notice" TO app_superuser
  USING (true) WITH CHECK (true);

REVOKE ALL ON "illegal_content_notice" FROM app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "illegal_content_notice" TO app_superuser;

-- ─── The outbox learns a second row with no user ─────────────────────
--
-- The receipt and the decision go to the sender of a notice, who may have no
-- account. No address is stored: the drain reads the notice's own at send
-- time, by `refId`, and skips the row once the sweep has cleared it.
ALTER TABLE "email_outbox" DROP CONSTRAINT email_outbox_user_or_contact;
ALTER TABLE "email_outbox" ADD CONSTRAINT email_outbox_user_or_contact
  CHECK ("userId" IS NOT NULL OR "category" IN ('contact', 'notice'));

ALTER TABLE "email_outbox" DROP CONSTRAINT email_outbox_category_known;
ALTER TABLE "email_outbox" ADD CONSTRAINT email_outbox_category_known
  CHECK ("category" IN (
    'confirmation', 'reminder', 'clubChanges', 'messages', 'openPlay', 'contact', 'account',
    'lessonsTaught', 'notice'
  ));
