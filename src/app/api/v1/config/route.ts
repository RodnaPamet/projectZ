import { type NextRequest } from 'next/server';

import { assistantAvailableTo } from '@/app-layer/usecases/assistant-ask';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { readModules } from '@/lib/modules';
import { getRequestId } from '@/lib/observability/context';
import { logger } from '@/lib/observability/logger';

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
 * It is decided from the bearer or session the call carries, and from nothing
 * else: no bearer, or a dead one, reads as signed out and answers false. So a
 * client learns the real value only by SENDING its token, and the phone does
 * not yet: playerz-ios lists `getAppConfig` as unauthenticated and calls it on
 * its anonymous client, so today every phone reads false. Until it sends the
 * bearer (playerz-ios#151) the phone must keep its GET /me/assistant-memory
 * probe; switching to this flag first would hide the launcher from everyone.
 * The key was added only after the phone stopped rejecting keys it does not
 * know (playerz-ios#148): an older build decoding this strictly would have
 * failed the whole /config read.
 *
 * ═══ THE SWITCHES NEVER WAIT ON THE FLAG ═══
 *
 * `modules` needs no database; `assistant`, signed in, needs two indexed reads
 * (the session check in `contextFromRequest`, then `prepareAsk`'s user row).
 * `assistantAvailableTo` rethrows a real fault on purpose, but letting it
 * reach the handler would turn a database blip into a 5xx for the whole call,
 * and a phone that gets no /config shows every module, the switched-off ones
 * too. So a fault here is logged and answered as `assistant: false`: the
 * launcher stays hidden for one read, and the module switches still arrive.
 *
 * Public: a signed-out visitor sees module content too (a venue's coaches).
 * The default `private, no-store` stays, and now for two reasons: a cached
 * answer would keep a module shown, or hidden, after the switch; and
 * `assistant` is per caller, so no shared cache may hand one account's answer
 * to another.
 */
async function handler(req: NextRequest) {
  return ok({ modules: readModules(), assistant: await assistantForCaller(req) });
}

async function assistantForCaller(req: NextRequest): Promise<boolean> {
  try {
    const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
    return await assistantAvailableTo(ctx.userId);
  } catch (err) {
    logger.error('config: the assistant flag could not be decided; answered false', {
      component: 'config',
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

export const GET = defineV1Route(handler);
