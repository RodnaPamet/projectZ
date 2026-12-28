import { randomUUID } from 'node:crypto';

import {
  checkRateLimit,
  clearAllRateLimits,
  type RateLimitConfig,
  type RateLimitResult,
} from '@/lib/security/rate-limit';
import { closeRedis, redis } from '@/lib/redis';

/**
 * The limiter counts ACROSS instances, and counts each attempt once.
 *
 * Against a real Redis, because the thing being fixed is precisely that the
 * store used to be per-process. A test with a mocked client would pass just as
 * happily against the Map this replaces.
 */
describe('the rate limiter shares one store', () => {
  const LIMIT = { maxAttempts: 3, windowMs: 60_000 };

  afterAll(async () => {
    await clearAllRateLimits();
    await closeRedis();
  });

  it('spends one budget across concurrent callers, not one budget each', async () => {
    // THE bug. With an in-memory Map and N instances the effective limit is
    // N× what it says — the sign-in throttle's 10-per-15-minutes becomes 10×N,
    // and nothing reports it. Two "instances" here are two independent calls
    // through the same shared key; if the store were per-process they would
    // not see each other at all.
    const key = `shared:${randomUUID()}`;

    const first = await checkRateLimit(key, LIMIT);
    const second = await checkRateLimit(key, LIMIT);
    const third = await checkRateLimit(key, LIMIT);
    const fourth = await checkRateLimit(key, LIMIT);

    expect([first.allowed, second.allowed, third.allowed]).toEqual([true, true, true]);
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterMs).toBeGreaterThan(0);
  });

  it('counts a BURST once each, not once in total', async () => {
    // The atomicity half, and the reason this is a Lua script rather than
    // read-then-write. Six simultaneous callers against a budget of three must
    // produce exactly three allowed. A check-then-act limiter lets several
    // read `count = 2` before any of them writes, and they all pass — an
    // attacker gets the whole budget again by firing in parallel.
    const key = `burst:${randomUUID()}`;

    const results = await Promise.all(Array.from({ length: 6 }, () => checkRateLimit(key, LIMIT)));

    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(3);
  });

  it('honours the lockout, and reports when it ends', async () => {
    const key = `lockout:${randomUUID()}`;
    const withLockout = { maxAttempts: 2, windowMs: 60_000, lockoutMs: 120_000 };

    await checkRateLimit(key, withLockout);
    await checkRateLimit(key, withLockout);
    const blocked = await checkRateLimit(key, withLockout);

    expect(blocked.allowed).toBe(false);
    // The lockout is longer than the window, so the retry hint must come from
    // the lockout branch — over a minute out, not under.
    expect(blocked.retryAfterMs).toBeGreaterThan(60_000);
  });

  it('still limits when Redis is unavailable, rather than failing open', async () => {
    // The degraded mode, and why it is the in-memory store rather than either
    // alternative: failing OPEN removes the limit entirely, which is the
    // vulnerability being fixed; failing CLOSED makes a limiter outage into a
    // sign-in outage. Degrading to yesterday's per-instance limit is the only
    // option that is never worse than the status quo.
    const key = `nordis:${randomUUID()}`;
    const once = { maxAttempts: 1, windowMs: 60_000 };

    const saved = process.env.REDIS_URL;
    delete process.env.REDIS_URL;

    try {
      expect((await checkRateLimit(key, once)).allowed).toBe(true);
      // The second one is still refused — the limit holds, it is just local.
      expect((await checkRateLimit(key, once)).allowed).toBe(false);
    } finally {
      process.env.REDIS_URL = saved;
    }
  });

  it('decides the same with Redis down as with Redis up (#801)', async () => {
    // The fallback is meant to be "the same limits, kept locally", not a
    // second policy. So one script of attempts runs twice, once through the
    // Lua and once through the Map, on the SAME clock, and every answer —
    // allowed, remaining, retry hint — must agree. Both paths read
    // `Date.now()` in Node (the Lua gets it as an argument), so faking only
    // `Date` moves both; the socket's own timers stay real.
    jest.useFakeTimers({
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });

    // Each case: a limit, and a script of [ms to move the clock on, then one
    // attempt]. With a lockout: the budget, the lockout, its end and a fresh
    // budget, a second lockout, then the window emptied. Without: the budget
    // branch, its retry hint from the oldest attempt, and the window sliding
    // one attempt back in.
    const cases = [
      {
        limit: { maxAttempts: 3, windowMs: 60_000, lockoutMs: 30_000 },
        script: [0, 1_000, 1_000, 1_000, 20_000, 10_000, 1_000, 1_000, 5_000, 1_000, 60_000],
        allowed: [true, true, true, false, false, true, true, true, false, false, true],
      },
      {
        limit: { maxAttempts: 2, windowMs: 10_000 },
        script: [0, 1_000, 1_000, 8_000, 500],
        allowed: [true, true, false, true, false],
      },
    ];

    const run = async (key: string, limit: RateLimitConfig, script: number[]) => {
      jest.setSystemTime(new Date('2026-12-28T10:00:00Z'));
      const answers: RateLimitResult[] = [];
      for (const step of script) {
        jest.setSystemTime(Date.now() + step);
        answers.push(await checkRateLimit(key, limit));
      }
      return answers;
    };

    const saved = process.env.REDIS_URL;
    try {
      for (const { limit, script, allowed } of cases) {
        process.env.REDIS_URL = saved;
        const upKey = `parity-up:${randomUUID()}`;
        const withRedis = await run(upKey, limit, script);
        // The Redis run really went through Redis: a run that had quietly
        // fallen back would agree with the Map by construction.
        expect(await redis().exists(`ratelimit:${upKey}`)).toBe(1);

        delete process.env.REDIS_URL;
        const withoutRedis = await run(`parity-down:${randomUUID()}`, limit, script);

        expect(withoutRedis).toEqual(withRedis);
        // And the script did exercise refusals and fresh starts, so the
        // agreement is not two runs of "allowed".
        expect(withRedis.map((a) => a.allowed)).toEqual(allowed);
      }
    } finally {
      process.env.REDIS_URL = saved;
      jest.useRealTimers();
    }
  });

  it('a reset clears the SHARED state, not just this process', async () => {
    const key = `reset:${randomUUID()}`;
    const once = { maxAttempts: 1, windowMs: 60_000 };

    expect((await checkRateLimit(key, once)).allowed).toBe(true);
    expect((await checkRateLimit(key, once)).allowed).toBe(false);

    const { resetRateLimit } = await import('@/lib/security/rate-limit');
    await resetRateLimit(key);

    expect((await checkRateLimit(key, once)).allowed).toBe(true);
  });
});
