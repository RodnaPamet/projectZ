import { ApiClientError } from '@/lib/data/errors';

export type TeamErrorKey = 'notInCircle' | 'limit' | 'invalid' | 'gone' | 'other';

/** A saved team's refusal (#751), as a key under `teams.error`. */
export function teamErrorKey(e: unknown): TeamErrorKey {
  const code = e instanceof ApiClientError ? e.code : '';
  if (code === 'TEAM_PLAYER_NOT_IN_CIRCLE') return 'notInCircle';
  if (code === 'TEAM_LIMIT') return 'limit';
  if (code === 'TEAM_INVALID' || code === 'BAD_REQUEST') return 'invalid';
  if (code === 'TEAM_NOT_FOUND') return 'gone';
  return 'other';
}
