/**
 * Exact Sliding-Window Audit Limiter Boundary and Unit Tests.
 */
import { ExactSlidingWindowLimiter, validateSafeSuppressedCount } from './auditRateLimiter';

describe('ExactSlidingWindowLimiter Unit Tests', () => {
  let limiter: ExactSlidingWindowLimiter;

  beforeEach(() => {
    limiter = new ExactSlidingWindowLimiter();
  });

  it('admits exactly 60 writes in the same window, then rejects the 61st', () => {
    const baseTime = 10_000.0;

    for (let i = 0; i < 60; i++) {
      expect(limiter.tryAcquire(baseTime + i)).toBe(true);
    }

    // 61st write at baseTime + 100ms is rejected
    expect(limiter.tryAcquire(baseTime + 100)).toBe(false);
    expect(limiter.getStats().currentActiveInWindow).toBe(60);
  });

  it('strictly handles the 40.9s and 100.5s counterexample from Phase 0F', () => {
    // 60 events arrive at t = 40.9s (40,900 ms)
    const tBurst = 40_900.0;
    for (let i = 0; i < 60; i++) {
      expect(limiter.tryAcquire(tBurst)).toBe(true);
    }
    expect(limiter.getStats().currentActiveInWindow).toBe(60);

    // At t = 100.5s (100,500 ms): elapsed is 59,600 ms (< 60,000 ms)
    // MUST BE REJECTED (proves Phase 0F bucket flaw is resolved)
    expect(limiter.tryAcquire(100_500.0)).toBe(false);

    // At t = 100.899s (100,899 ms): elapsed is 59,999 ms (< 60,000 ms)
    // MUST BE REJECTED
    expect(limiter.tryAcquire(100_899.0)).toBe(false);

    // At t = 100.900s (100,900 ms): elapsed is exactly 60,000 ms (>= 60,000 ms)
    // Half-open interval boundary: old events at 40,900 ms have expired and are evicted
    expect(limiter.tryAcquire(100_900.0)).toBe(true);
    expect(limiter.getStats().currentActiveInWindow).toBe(1);

    // Subsequent write immediately after at 100,901 ms is admitted
    expect(limiter.tryAcquire(100_901.0)).toBe(true);
    expect(limiter.getStats().currentActiveInWindow).toBe(2);
  });

  it('handles rapid sub-second bursts (100 events in 5ms) by admitting 60 and suppressing 40', () => {
    const burstStart = 50_000.0;
    let admittedCount = 0;
    let rejectedCount = 0;

    for (let i = 0; i < 100; i++) {
      const nowMs = burstStart + i * 0.05; // 50 microseconds apart
      if (limiter.tryAcquire(nowMs)) {
        admittedCount++;
      } else {
        rejectedCount++;
        limiter.recordSuppression('GENERAL');
      }
    }

    expect(admittedCount).toBe(60);
    expect(rejectedCount).toBe(40);
    expect(limiter.getTotalSuppressedCount()).toBe(40);
  });

  it('cleanly resets and evicts all entries upon large forward time jumps', () => {
    const t0 = 10_000.0;
    for (let i = 0; i < 60; i++) {
      limiter.tryAcquire(t0);
    }
    expect(limiter.getStats().currentActiveInWindow).toBe(60);

    // Jump 120 seconds into the future
    const tJump = t0 + 120_000.0;
    expect(limiter.tryAcquire(tJump)).toBe(true);
    expect(limiter.getStats().currentActiveInWindow).toBe(1);
  });

  it('correctly tracks and flushes burst statistics', () => {
    limiter.recordSuppression('AUTH_IP');
    limiter.recordSuppression('AUTH_IP');
    limiter.recordSuppression('AUTH_ACCOUNT');
    limiter.recordSuppression('REGISTRATION');
    limiter.recordSuppression('GENERAL');
    limiter.recordCriticalBypass();

    expect(limiter.hasPendingSuppressed()).toBe(true);
    expect(limiter.getTotalSuppressedCount()).toBe(5);

    const snapshot = limiter.flushBurstStats();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.suppressedCount).toBe(5);
    expect(snapshot?.authIpSuppressed).toBe(2);
    expect(snapshot?.authAccountSuppressed).toBe(1);
    expect(snapshot?.registrationSuppressed).toBe(1);
    expect(snapshot?.generalSuppressed).toBe(1);
    expect(snapshot?.criticalBypassed).toBe(1);

    // Counters reset after flush
    expect(limiter.hasPendingSuppressed()).toBe(false);
    expect(limiter.flushBurstStats()).toBeNull();
  });

  it('validates safe non-negative integer suppressed counts', () => {
    expect(validateSafeSuppressedCount(10)).toBe(10);
    expect(validateSafeSuppressedCount(0)).toBe(0);
    expect(validateSafeSuppressedCount(-5)).toBe(0);
    expect(validateSafeSuppressedCount(1.5)).toBe(0);
    expect(validateSafeSuppressedCount('10')).toBe(0);
    expect(validateSafeSuppressedCount(null)).toBe(0);
    expect(validateSafeSuppressedCount(undefined)).toBe(0);
    expect(validateSafeSuppressedCount(NaN)).toBe(0);
    expect(validateSafeSuppressedCount(Infinity)).toBe(0);
  });
});
