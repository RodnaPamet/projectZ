-- P100: a profile picture the player uploads themselves (#668, owner 2026-12-22).
--
-- The picture itself needs no column: it is an object in the media bucket and
-- `app_user."avatarUrl"` already holds its key (#458). What is new is the
-- person's choice outliving the next sign-in: once they upload or remove a
-- picture, or a moderator removes a reported one, a Google or Facebook sign-in
-- must not copy the provider's picture over it. This column says so.
--
-- One nullable column, no default, no backfill: every account keeps today's
-- behaviour. Additive; the previous image does not map it, so rolling back
-- past P100 parks nothing. It waits five seconds at most for its lock on
-- app_user, then fails, and the deploy is run again.
SET lock_timeout = '5s';

ALTER TABLE "app_user" ADD COLUMN "providerPictureOffAt" TIMESTAMPTZ(3);
