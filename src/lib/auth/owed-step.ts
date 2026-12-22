import { PHONE_STEP_PATH } from '@/lib/auth/landing';
import { phoneStillToAsk } from '@/lib/auth/phone-ask';
import { LEGAL_HREF } from '@/lib/legal/slugs';
import {
  LEGAL_STEP_PATH,
  currentLegalVersions,
  decodeLegalVersions,
  legalDocumentsDue,
  type LegalVersions,
} from '@/lib/legal/versions';

/**
 * A step a signed-in account owes before anything else (#462, #500).
 *
 * Two today. The terms or the privacy policy changed, and the account accepts
 * the new version once: that one cannot be skipped. And, once the phone rule
 * is on, a player or coach with no confirmed number is asked for one, once,
 * and may say «Не сега» (src/lib/auth/phone-ask.ts). The middleware asks this
 * on every page it is about to serve and redirects to the step, with the way
 * back.
 *
 * ═══ A HINT, NOT A DECISION ═══
 *
 * It reads the token and the versions bundled with the build, never the
 * database. A token that says "accepted" may be stale the other way too (the
 * person accepted in another browser), so the step page (`/start/terms`)
 * reads the database first: with nothing due it refreshes the session and
 * sends the person on, without asking them anything.
 *
 * ═══ WHAT IS NEVER HELD BACK ═══
 *
 *   - the API (`/api/**`): a page that is not shown calls nothing, and a
 *     native client reads `GET /api/v1/me/legal-acceptance` and shows its own
 *     step;
 *   - the step itself and the rest of `/start`, `/login`;
 *   - the texts being accepted and the cookie policy;
 *   - `/me/profile` and `/delete-account`: a person who will not accept can
 *     still download their data and delete the account;
 *   - `/email/**`: an email's unsubscribe link (#528);
 *   - `/report`: a notice of illegal content (#715), open to anyone;
 *   - anything that is not a page: only a request for HTML, or the router's
 *     own fetch of a page, is redirected.
 */

const FREE_PREFIXES = [
  '/api/',
  '/start',
  '/login',
  ...Object.values(LEGAL_HREF),
  '/delete-account',
  '/me/profile',
  '/offline',
  // An email's unsubscribe link (#528) works signed out, so it works with a
  // step owed too: stopping an email must never wait on accepting terms.
  '/email',
  // A notice of illegal content (#715) is open to anyone, account or not, so
  // it never waits on a step the account owes either.
  '/report',
];

function isFree(pathname: string): boolean {
  return FREE_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`),
  );
}

export interface OwedStepRequest {
  pathname: string;
  /** The query string, with its `?`, or empty. */
  search: string;
  method: string;
  /** The request's `Accept` header. */
  accept: string | null;
  /** True for the App Router's own page fetch (the `RSC` request header). */
  rsc: boolean;
}

export interface OwedStepOptions {
  /** The versions in force; the tests pass their own. */
  current?: LegalVersions;
  /** Is the phone rule on (REQUIRE_PHONE=1)? */
  phoneRequired?: boolean;
  /** Did this browser say «Не сега» to the phone step? */
  phoneLater?: boolean;
}

/**
 * Where to send this request instead, or null to let it through. New terms
 * come first: they are not skippable. Then the phone number, once, unless the
 * person said «Не сега» (#500).
 */
export function owedStep(
  req: OwedStepRequest,
  token: { sub?: string | null; legal?: string; phone?: string } | null,
  opts: OwedStepOptions = {},
): string | null {
  if (!token?.sub) return null;
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  if (isFree(req.pathname)) return null;
  if (!req.rsc && !(req.accept ?? '').includes('text/html')) return null;

  const next = encodeURIComponent(`${req.pathname}${req.search}`);
  const current = opts.current ?? currentLegalVersions();
  if (legalDocumentsDue(current, decodeLegalVersions(token.legal)).length > 0) {
    return `${LEGAL_STEP_PATH}?next=${next}`;
  }
  if (opts.phoneRequired && !opts.phoneLater && phoneStillToAsk(token.phone)) {
    return `${PHONE_STEP_PATH}?next=${next}`;
  }
  return null;
}
