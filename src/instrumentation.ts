import type { Instrumentation } from 'next';

/**
 * Runs once per server instance, before the first request is served.
 *
 * Next calls `register` in EVERY runtime, so anything that cannot run on the
 * edge must be behind a `NEXT_RUNTIME` check and a dynamic import — the check
 * alone is not enough, because a static import is bundled for both runtimes
 * regardless of which branch executes. This repo has already been bitten twice
 * by that shape: `next-intl/server` behind a `react-server` condition, and
 * `pg` reaching jsdom through `context.ts`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}

/**
 * A server error Next caught (#711): a page, a server action, the proxy. The
 * v1 API answers its own errors and reports a 5xx itself (`toApiErrorResponse`),
 * so those never reach here twice. Only the route's FILE path goes with it,
 * never the request path, whose query may carry what the scrubber strips.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { captureError } = await import('./lib/observability/sentry');
  captureError(error, { route: context.routePath, method: request.method, status: 500 });
};
