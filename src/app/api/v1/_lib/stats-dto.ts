import type { SportType } from '@prisma/client';

import type { MyMatch, MyStats, StatsPerson, StatsVenue } from '@/app-layer/usecases/my-stats';
import { cityNames } from '@/app/api/v1/_lib/city-names';
import type { CityKey } from '@/lib/geo/cities';
import { SURVEY_SPORTS, surveyFor } from '@/lib/ratings/skill-survey';

/** A partner, rival or opponent: no name for a blocked or deleted one. */
export const toStatsPersonDto = (p: StatsPerson) => ({
  userId: p.userId,
  name: p.name,
  avatarUrl: p.avatarUrl,
});

/** A venue, with its city in both languages (#667). */
export const toStatsVenueDto = (v: StatsVenue) => ({
  id: v.id,
  name: v.name,
  city: v.city,
  cityKey: v.cityKey,
  cityNames: cityNames(v.city, (v.cityKey as CityKey | null) ?? undefined),
});

/** One counted match, from the caller's side. */
export const toMyMatchDto = (m: MyMatch) => ({
  matchId: m.matchId,
  playedAt: m.playedAt.toISOString(),
  outcome: m.outcome,
  venue: m.venue ? toStatsVenueDto(m.venue) : null,
  partners: m.partners.map(toStatsPersonDto),
  opponents: m.opponents.map(toStatsPersonDto),
  score: m.score,
  levelBefore: m.levelBefore,
  levelAfter: m.levelAfter,
  tournament: m.tournament,
});

export type MyMatchDto = ReturnType<typeof toMyMatchDto>;

/**
 * `GET /me/stats` (#688), for `userId`: the instants as RFC 3339 strings, and
 * the caller's own row of the club standing marked. One mapper for the route
 * and the web's «Прогрес» (#690), which seeds its first paint with it, so the
 * first revalidation cannot swap one shape for another.
 */
export function toMyStatsDto(s: MyStats, userId: string) {
  return {
    sports: s.sports,
    sport: s.sport,
    rating: s.rating && {
      ...s.rating,
      series: s.rating.series.map((p) => ({ at: p.at.toISOString(), level: p.level })),
      peak: s.rating.peak && { level: s.rating.peak.level, at: s.rating.peak.at.toISOString() },
    },
    performance: s.performance,
    form: s.form.map((f) => ({ matchId: f.matchId, outcome: f.outcome, at: f.at.toISOString() })),
    sets: s.sets,
    partners: s.partners.map((p) => ({ ...p, person: toStatsPersonDto(p.person) })),
    rivals: s.rivals.map((p) => ({ ...p, person: toStatsPersonDto(p.person) })),
    activity: {
      ...s.activity,
      venues: s.activity.venues.map((v) => ({
        ...toStatsVenueDto(v),
        games: v.games,
        wins: v.wins,
      })),
    },
    standing: s.standing && {
      ...s.standing,
      rows: s.standing.rows.map((r) => ({ ...r, isYou: r.userId === userId })),
    },
    national: s.national,
    milestones: s.milestones.map((m) => ({
      kind: m.kind,
      value: m.value,
      at: m.at?.toISOString() ?? null,
      person: m.person && toStatsPersonDto(m.person),
    })),
  };
}

export type MyStatsDto = ReturnType<typeof toMyStatsDto>;

/**
 * `GET /skill-survey?sport=` (#689): the questions and their answers in both
 * languages, WITHOUT the level each answer suggests, which stays on the
 * server. Null for a sport with no questionnaire. The route and the web's
 * «Вземи начално ниво» (#690) share it.
 */
export function toSkillSurveyDto(sport: SportType) {
  const questions = surveyFor(sport);
  if (!questions) return null;
  return {
    sports: SURVEY_SPORTS,
    sport,
    questions: questions.map((q) => ({
      id: q.id,
      text: q.text,
      options: q.options.map((o) => ({ id: o.id, text: o.text })),
    })),
  };
}

export type SkillSurveyDto = NonNullable<ReturnType<typeof toSkillSurveyDto>>;
