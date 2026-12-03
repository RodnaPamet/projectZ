import { type NextRequest } from 'next/server';

import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { requestLocale } from '@/app/api/v1/_lib/locale';
import { sportParam } from '@/app/api/v1/_lib/sport-param';
import { ValidationError } from '@/lib/errors/types';
import { drillsFor } from '@/lib/sports/drills';

/**
 * An hour. The drills change only with a deploy (they are files), so this is
 * how long a phone or a shared cache may keep showing the previous deploy's.
 */
const MAX_AGE_SECONDS = 3600;

/**
 * GET /api/v1/sports/{sport}/drills?locale= (owner 2026-12-03): a sport's
 * drills, for «Тренировка» in Профил (docs/drills.md, "API").
 *
 *   { sport, sports, drills: [{ id, title, goal, steps, tips, safety, level,
 *                               minutes, equipment, partner, animation }] }
 *
 * `sports` is every sport that has drills, in the registry's order: the
 * choices the phone offers. `drills` is the sport's, in the request's
 * language (`requestLocale`), each with its playerz-figure/1 animation, which
 * the phone draws itself. Public: a drill is the same for everyone and says
 * nothing about anyone. It touches no database: the drills are files
 * (src/lib/sports/drills.ts).
 *
 * 400 BAD_REQUEST for a sport this server does not know; 200 with no drills
 * for one that has none yet, so the phone shows an empty list, not an error.
 *
 * Cached publicly for an hour. `Vary`, because without `?locale=` the
 * language comes from the cookie or the token, and a shared cache must not
 * hand one person's Bulgarian to another's English.
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ sport: string }> }) {
  const { sport: raw } = await params;
  const sport = sportParam(raw);
  if (!sport) throw new ValidationError('sport is required', { field: 'sport' });
  return ok(drillsFor(sport, await requestLocale(req)), {
    headers: {
      'cache-control': `public, max-age=${MAX_AGE_SECONDS}`,
      vary: 'Cookie, Authorization',
    },
  });
}

export const GET = defineV1Route(handler);
