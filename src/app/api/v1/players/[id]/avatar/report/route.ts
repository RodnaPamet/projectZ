import { type NextRequest } from 'next/server';

import { reportBodySchema } from '@/app-layer/schemas/messaging';
import { reportPlayerAvatar } from '@/app-layer/usecases/my-avatar';
import { parseJsonBody } from '@/app/api/v1/_lib/body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { messagingId, playerActor } from '@/app/api/v1/_lib/messaging';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/players/{id}/avatar/report (#668): report a player's profile
 * picture to the platform's moderators. The body is a message report's: a
 * `reason`, and `details` in the person's own words if they want.
 *
 * The report names the picture the card shows now, by its key: one open case
 * per picture however many people report it, and reporting the same picture
 * twice is one report; a new picture is a new case. The player is not told,
 * and the moderator never learns who reported. A moderator can remove the
 * picture while the player still shows it.
 *
 * 400 REPORT_OWN_PICTURE; 401 UNAUTHORIZED; 403 PLAYER_ACCOUNT_REQUIRED; 404
 * PLAYER_NOT_FOUND (nobody whose card the caller is shown, as `GET
 * /players/{id}`), PICTURE_NOT_FOUND (they show no picture); 429 RATE_LIMITED
 * (10 a day per account).
 */
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  const actor = playerActor(ctx);
  const playerId = messagingId(id, 'id');
  const report = await parseJsonBody(req, reportBodySchema, 'report');
  // 201, as a message's report: a report was filed.
  return ok(await reportPlayerAvatar({ userId: actor.userId, playerId, report }), {
    status: 201,
  });
}

export const POST = defineV1Route(handler);
