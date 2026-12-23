import { z } from 'zod';

import { OPEN_PLAY_NOTE_MAX } from '@/lib/open-play/limits';
import { MAX_SPORT_LEVEL, MIN_SPORT_LEVEL } from '@/lib/profile/limits';

/**
 * Request bodies for open play (#376). All `.strict()`: an unknown property is
 * a 400 naming it, never silently ignored.
 *
 * A note is bounded here by its raw length and again by the use case after
 * sanitising, which is what the CHECK in P61 holds.
 */

const level = z.number().int().min(MIN_SPORT_LEVEL).max(MAX_SPORT_LEVEL).nullable().optional();
const note = z
  .string()
  .max(OPEN_PLAY_NOTE_MAX * 2)
  .nullable()
  .optional();

/**
 * `PUT /me/bookings/{id}/game`: open the booking to other players, change
 * what it asks for, or reopen it. `spots` is how many MORE players are wanted
 * now, at most the court's free places (the use case checks that).
 */
export const openGameBodySchema = z
  .object({
    spots: z.number().int().min(1).max(64),
    levelMin: level,
    levelMax: level,
    note,
  })
  .strict()
  .refine((b) => b.levelMin == null || b.levelMax == null || b.levelMin <= b.levelMax, {
    message: 'levelMin is above levelMax',
    path: ['levelMin'],
  });

/** `POST /games/{id}/requests`: ask to join, with an optional note to the booker. */
export const askToJoinBodySchema = z
  .object({
    note,
    /** A football game's free position (#750): `LineupMarker.slotId`. */
    slotId: z.string().min(1).max(64).nullish(),
    /** The half asked for, on a game with sides (#796). Left out: either. */
    side: z.enum(['A', 'B']).nullish(),
  })
  .strict();

/**
 * `PUT /games/{id}/side` (#796): put a player on a half. Without
 * `participantId`, the caller; with it, the player on that place
 * (`OpenGamePlayer.participantId`), which only the booker moves. With
 * `swapWith` (the booker only), a swap: the player named there (a place id,
 * or null for the booker's own seat) is on `side` and comes back the other way.
 */
export const moveSideBodySchema = z
  .object({
    side: z.enum(['A', 'B']),
    participantId: z.string().min(1).max(64).nullish(),
    swapWith: z.string().min(1).max(64).nullable().optional(),
  })
  .strict();

/** `PUT /me/bookings/{id}/lineup` (#750). */
export const lineupBodySchema = z
  .object({
    format: z.union([z.literal(5), z.literal(8), z.literal(11)]),
    formationA: z.string().max(16).nullish(),
    formationB: z.string().max(16).nullish(),
    kitA: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .nullish(),
    kitB: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .nullish(),
  })
  .strict();

/**
 * `PATCH /me/bookings/{id}/lineup/slots/{slotId}` (#750): any of these. A
 * generated client cannot send an explicit null for an optional field, so
 * clearing is spelled out: `free: true` empties the position, `number: 0`
 * takes the number off. `null` works too, for a client that can send it.
 */
/** Side A from a saved team (#757). */
export const lineupFromTeamBodySchema = z.object({ teamId: z.string().min(1).max(64) }).strict();

export const lineupSlotBodySchema = z
  .object({
    userId: z.string().min(1).max(64).nullable().optional(),
    free: z.boolean().optional(),
    number: z.number().int().min(0).max(99).nullable().optional(),
    captain: z.boolean().optional(),
  })
  .strict();
