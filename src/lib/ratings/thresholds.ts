/**
 * The two numbers a level's place on a club's leaderboard turns on, apart
 * from the engines (`levels.ts` imports OpenSkill and Glicko-2), so a client
 * component can say them without shipping either (#690: «Прогрес» tells a
 * player when they join the standing, and how far down it goes).
 */

/** A level is provisional until this many confirmed matches (decision 47). */
export const PROVISIONAL_MATCHES = 5;

/**
 * Counted results in a sport before a player is in its national ranking
 * (#795, owner 2026-12-23: "5 or more"): the settled level's five.
 */
export const NATIONAL_MIN_RESULTS = PROVISIONAL_MATCHES;

/** The rows a club's leaderboard lists in one sport (#578). */
export const LEADERBOARD_MAX = 100;
