/**
 * @jest-environment node
 */

// Nothing here may reach Redis: these are the in-memory FALLBACK's lifetimes,
// and the fallback is what runs when Redis is not there. With `REDIS_URL`
// unset below the limiter never asks for a client, and the mock makes sure a
// regression that did would not quietly open a socket to the test Redis.
jest.mock('@/lib/redis', () => ({
  redis: () => {
    throw new Error('the fallback must not reach Redis');
  },
  closeRedis: async () => {},
}));

import {
  checkRateLimit,
  checkRateLimitInMemory,
  clearAllRateLimits,
  evaluateProgressiveRateLimit,
  inMemoryRateLimitKeyCount,
  recordProgressiveFailure,
  type ProgressiveRateLimitPolicy,
  type RateLimitConfig,
} from '@/lib/security/rate-limit';

/**
 * THE FALLBACK KEEPS EACH KEY AS LONG AS REDIS WOULD, AND NO LONGER (#801).
 *
 * The privacy policy says how long the limiter's keys live — the IP
 * fingerprint "2 hours at most", the notice form's 1 hour and 1 day after the
 * last notice. Redis makes that true with a `PEXPIRE` of `windowMs + lockoutMs`
 * on every recorded attempt. The in-memory fallback used to prune on a timer
 * that filtered EVERY key by the window of whichever limiter started it, so a
 * key's lifetime depended on which limiter happened to be called first after
 * boot.
 *
 * These tests pin the per-entry expiry: a key goes at its own expiry, a
 * recorded attempt moves it on, a refused one does not, and gone means gone
 * from the Map — the count is the thing the policy talks about.
 *
 * The Redis-up half of "the same decisions either way" is in
 * tests/integration/rate-limit-shared-store.test.ts, against a real Redis:
 * the Lua cannot be run here, and a mocked client would only agree with
 * whatever the mock says.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

describe('the in-memory fallback expires each key on its own clock', () => {
  const savedRedisUrl = process.env.REDIS_URL;

  beforeAll(() => {
    delete process.env.REDIS_URL;
  });

  afterAll(() => {
    process.env.REDIS_URL = savedRedisUrl;
  });

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-28T10:00:00Z'));
    // Resets the Map AND the sweep timer, so each test starts the timer under
    // its own fake clock.
    await clearAllRateLimits();
  });

  afterEach(async () => {
    await clearAllRateLimits();
    jest.useRealTimers();
  });

  it('two limiters with different windows each keep their own window', () => {
    // THE bug. The one-minute limiter is called first, so under the old code it
    // started the timer with ITS window, and the first sweep five minutes later
    // filtered the two-hour key's attempt away with it.
    const perMinute: RateLimitConfig = { maxAttempts: 1, windowMs: MINUTE };
    const perTwoHours: RateLimitConfig = { maxAttempts: 1, windowMs: 2 * HOUR };

    expect(checkRateLimitInMemory('short', perMinute).allowed).toBe(true);
    expect(checkRateLimitInMemory('long', perTwoHours).allowed).toBe(true);
    expect(inMemoryRateLimitKeyCount()).toBe(2);

    // Past the short window, and past the first sweep: the short key is gone
    // from memory, the long one still counts.
    jest.advanceTimersByTime(10 * MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(1);
    expect(checkRateLimitInMemory('long', perTwoHours).allowed).toBe(false);
    expect(checkRateLimitInMemory('short', perMinute).allowed).toBe(true);
  });

  it('a key is gone from memory at its own expiry: window + lockout after the last attempt', () => {
    // The 2-hour IP figure: a one-hour window and a one-hour lockout, as
    // API_KEY_CREATE_LIMIT — the Redis key's PEXPIRE is window + lockout.
    const hourWithLockout: RateLimitConfig = {
      maxAttempts: 2,
      windowMs: HOUR,
      lockoutMs: HOUR,
    };

    expect(checkRateLimitInMemory('ip', hourWithLockout).allowed).toBe(true);

    // Nobody asks about the key again; only the timer can drop it.
    jest.advanceTimersByTime(2 * HOUR - MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(1);

    jest.advanceTimersByTime(MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(0);
  });

  it('a recorded attempt moves the expiry on; a refused one does not', () => {
    const twoPerHour: RateLimitConfig = { maxAttempts: 2, windowMs: HOUR };

    expect(checkRateLimitInMemory('refreshed', twoPerHour).allowed).toBe(true);
    jest.advanceTimersByTime(50 * MINUTE);
    expect(checkRateLimitInMemory('refreshed', twoPerHour).allowed).toBe(true);

    // An hour after the FIRST attempt: still in memory, because the second one
    // set the expiry again, exactly as Redis's PEXPIRE on each recorded attempt.
    jest.advanceTimersByTime(30 * MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(1);
    // The first attempt has left the window, the second has not.
    expect(checkRateLimitInMemory('refreshed', twoPerHour).remaining).toBe(0);

    // A refused attempt records nothing on either path, so it cannot keep a key
    // alive: the Lua returns before its ZADD and PEXPIRE.
    const oncePerHour: RateLimitConfig = { maxAttempts: 1, windowMs: HOUR };
    expect(checkRateLimitInMemory('refused', oncePerHour).allowed).toBe(true);
    jest.advanceTimersByTime(40 * MINUTE);
    expect(checkRateLimitInMemory('refused', oncePerHour).allowed).toBe(false);
    jest.advanceTimersByTime(20 * MINUTE);
    // An hour after its one recorded attempt the key is gone; so is the
    // refreshed one, an hour after ITS last attempt.
    expect(inMemoryRateLimitKeyCount()).toBe(0);
    expect(checkRateLimitInMemory('refused', oncePerHour).allowed).toBe(true);
  });

  it('any access sweeps the whole Map, without waiting for the timer', () => {
    const perMinute: RateLimitConfig = { maxAttempts: 5, windowMs: MINUTE };

    checkRateLimitInMemory('a', perMinute);
    checkRateLimitInMemory('b', perMinute);
    expect(inMemoryRateLimitKeyCount()).toBe(2);

    // Moves the clock WITHOUT firing timers, so only the access can prune.
    jest.setSystemTime(Date.now() + 2 * MINUTE);
    checkRateLimitInMemory('c', perMinute);

    // `a` and `b` expired and nobody asked about them; `c` is the only key.
    expect(inMemoryRateLimitKeyCount()).toBe(1);
  });

  it('an expired key is dropped when it is asked about, and starts fresh', () => {
    // Thirty seconds, so the whole-Map sweep (once a minute) is not due yet and
    // only the key's own check can see that it expired.
    const once: RateLimitConfig = { maxAttempts: 1, windowMs: 30_000 };

    expect(checkRateLimitInMemory('again', once).allowed).toBe(true);
    jest.setSystemTime(Date.now() + 30_000);

    const next = checkRateLimitInMemory('again', once);
    expect(next).toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });
    expect(inMemoryRateLimitKeyCount()).toBe(1);
  });

  it('a refusal stores nothing for a key that was never recorded', () => {
    // A zero budget refuses everything. The fresh entry must not be kept, or a
    // key nobody was ever allowed would sit in memory with no expiry.
    checkRateLimitInMemory('never', { maxAttempts: 0, windowMs: HOUR });
    expect(inMemoryRateLimitKeyCount()).toBe(0);
  });

  it('decides the same as before: budget, then lockout, then a fresh start', async () => {
    // Through `checkRateLimit`, as callers reach it when Redis is down. The
    // decisions are the ones the Lua makes; see the parity test for Redis-up.
    const limit: RateLimitConfig = {
      maxAttempts: 2,
      windowMs: 15 * MINUTE,
      lockoutMs: 15 * MINUTE,
    };

    expect(await checkRateLimit('flow', limit)).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterMs: 0,
    });
    expect(await checkRateLimit('flow', limit)).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterMs: 0,
    });

    jest.advanceTimersByTime(MINUTE);
    expect(await checkRateLimit('flow', limit)).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterMs: 14 * MINUTE,
    });

    // Past the lockout (and the window): a fresh budget, and a fresh expiry.
    jest.advanceTimersByTime(15 * MINUTE);
    expect(await checkRateLimit('flow', limit)).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterMs: 0,
    });
    jest.advanceTimersByTime(30 * MINUTE - MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(1);
    jest.advanceTimersByTime(MINUTE);
    expect(inMemoryRateLimitKeyCount()).toBe(0);
  });

  describe('the progressive limiter shares the Map and the same expiry', () => {
    const policy: ProgressiveRateLimitPolicy = {
      tiers: [{ atFailures: 2, delayMs: 5_000 }],
      lockoutAtFailures: 3,
      lockoutMs: 15 * MINUTE,
      windowMs: HOUR,
    };

    it('evaluating a key with no failures stores nothing', () => {
      expect(evaluateProgressiveRateLimit('quiet', policy).allowed).toBe(true);
      expect(inMemoryRateLimitKeyCount()).toBe(0);
    });

    it('a failure lives window + lockout after the last one', () => {
      recordProgressiveFailure('fails', policy);
      recordProgressiveFailure('fails', policy);
      expect(recordProgressiveFailure('fails', policy).allowed).toBe(false);

      jest.advanceTimersByTime(HOUR + 15 * MINUTE - MINUTE);
      expect(inMemoryRateLimitKeyCount()).toBe(1);
      jest.advanceTimersByTime(MINUTE);
      expect(inMemoryRateLimitKeyCount()).toBe(0);
    });

    it('an ended lockout drops the key rather than keeping an empty one', () => {
      for (let i = 0; i < 3; i++) recordProgressiveFailure('locked', policy);

      jest.setSystemTime(Date.now() + 15 * MINUTE);
      expect(evaluateProgressiveRateLimit('locked', policy)).toMatchObject({
        allowed: true,
        failureCount: 0,
      });
      expect(inMemoryRateLimitKeyCount()).toBe(0);
    });
  });
});
