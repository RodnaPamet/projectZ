/**
 * Letters and soft-sign uses that do not exist in Bulgarian but do in Russian
 * (owner 2026-10-31: an AI draft once slipped Russianisms in). «ьо» is the one
 * Bulgarian use of «ь». Either case: «Это» starts a sentence.
 *
 * Every Bulgarian text the server reads from a file is held to it: the
 * sports' facts (src/lib/sports/facts.ts) and the drills
 * (src/lib/drills/content.ts). Pure, with no imports, so the drills' rules
 * stay browser-safe.
 */
export const RUSSIANISM = /[ыэё]|ь(?!о)/iu;
