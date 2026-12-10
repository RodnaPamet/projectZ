import { z } from 'zod';

/**
 * Request bodies for saved teams (#751). All `.strict()`: an unknown property
 * is a 400 naming it. The use case trims and bounds the names again.
 */

const format = z.union([z.literal(5), z.literal(8), z.literal(11)]);
const kit = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const createTeamBodySchema = z
  .object({
    name: z.string().min(1).max(80),
    format,
    formation: z.string().max(16).nullish(),
    kit: kit.nullish(),
  })
  .strict();

export const updateTeamBodySchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    format: format.optional(),
    formation: z.string().max(16).optional(),
    kit: kit.optional(),
  })
  .strict();

/** Somebody from the owner's close circle, or a typed name; on a position or the bench. */
export const addTeamPlayerBodySchema = z
  .object({
    userId: z.string().min(1).max(64).optional(),
    name: z.string().min(1).max(80).optional(),
    index: z.number().int().min(0).max(10).optional(),
  })
  .strict();

/**
 * One player: `index` moves them (whoever stood there swaps), `bench: true`
 * benches them, `number` 0 takes it off, `captain` (one a team).
 */
export const updateTeamPlayerBodySchema = z
  .object({
    index: z.number().int().min(0).max(10).optional(),
    bench: z.boolean().optional(),
    number: z.number().int().min(0).max(99).optional(),
    captain: z.boolean().optional(),
  })
  .strict();
