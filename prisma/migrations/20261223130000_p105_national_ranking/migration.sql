-- P105 (#795): the national ranking per sport reads every player's latest
-- rating in ONE sport.
--
-- `skill_rating_history` was indexed for one player at a time: ("userId",
-- "sport", "computedAt"), the profile's and the club leaderboard's read. The
-- national ranking asks the other way round: in this sport, each player's
-- newest row (`DISTINCT ON ("userId")`), then a window over them. With the
-- sport leading, that is one range of the index read in order; without it,
-- the whole table for every sport.
--
-- Rollback: additive. The previous image never names the index, and the
-- planner simply stops choosing it.
SET lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS "skill_rating_history_sport_userId_computedAt_idx"
  ON "skill_rating_history"("sport", "userId", "computedAt");
