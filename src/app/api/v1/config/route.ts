import { type NextRequest } from 'next/server';

import { assistantAvailableTo } from '@/app-layer/usecases/assistant-ask';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { readModules } from '@/lib/modules';
import { getRequestId } from '@/lib/observability/context';

/**
 * GET /api/v1/config — which product modules are switched on (#621), and
 * whether «Асистент» is open to the caller (#708), for the native app.
 *
 * The web hides a module that is off (`src/lib/modules.ts`), but hiding is
 * the whole effect: the module's routes answer either way. A native client
 * cannot read the switches, so without this it would show coaches, results
 * and tournaments on production, where only messaging and open play are on.
 * The app reads it at launch and when it comes back to the foreground, and
 * hides each module exactly as the web chrome does.
 *
 * `assistant` is the check a question meets (`assistantAvailableTo`, which
 * calls `prepareAsk`): the feature is on AND the caller is a playing account.
 * Signed out it is false. It saves the phone the GET /me/assistant-memory
 * probe it made on every launch and return to the foreground. The key was
 * added only after the phone stopped rejecting keys it does not know
 * (playerz-ios#148): an older build decoding this strictly would have failed
 * the whole /config read.
 *
 * Public: a signed-out visitor sees module content too (a venue's coaches).
 * A bearer or session is read when sent, and a dead one is simply signed out.
 * The default `private, no-store` stays, and now for two reasons: a cached
 * answer would keep a module shown, or hidden, after the switch; and
 * `assistant` is per caller, so no shared cache may hand one account's answer
 * to another. The call costs one indexed read when signed in.
 */
async function handler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  return ok({ modules: readModules(), assistant: await assistantAvailableTo(ctx.userId) });
}

export const GET = defineV1Route(handler);
