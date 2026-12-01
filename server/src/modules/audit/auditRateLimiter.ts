/**
 * Exact Sliding-Window Audit Write Limiter.
 * Guarantees that at most 60 non-critical audit writes occur in any rolling 60-second window.
 * Implemented via an exact millisecond circular ring buffer of size 60.
 * Operates on strictly monotonic time (performance.now()).
 */
import { performance } from 'perf_hooks';

export type BurstLimiterType = 'AUTH_IP' | 'AUTH_ACCOUNT' | 'REGISTRATION' | 'GENERAL';

export interface BurstStatsSnapshot {
  suppressedCount: number;
  authIpSuppressed: number;
  authAccountSuppressed: number;
  registrationSuppressed: number;
  generalSuppressed: number;
  criticalBypassed: number;
  firstSuppressedAt: string;
  lastSuppressedAt: string;
}

export function validateSafeSuppressedCount(count: unknown): number {
  if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) {
    return count;
  }
  return 0;
}

export class ExactSlidingWindowLimiter {
  private readonly capacity = 60; // Max allowed non-critical writes per 60s
  private readonly windowMs = 60_000; // 60 seconds in milliseconds
  private readonly timestamps = new Float64Array(60);
  private head = 0;
  private tail = 0;
  private size = 0;

  // In-memory atomic burst counters
  private authIpSuppressed = 0;
  private authAccountSuppressed = 0;
  private registrationSuppressed = 0;
  private generalSuppressed = 0;
  private criticalBypassed = 0;
  private firstSuppressedAt: string | null = null;
  private lastSuppressedAt: string | null = null;

  /**
   * Attempts to acquire write quota for an incoming non-critical audit log.
   * Evicts expired timestamps where: nowMs - oldestTimestamp >= 60,000 ms.
   * Half-open interval: (nowMs - 60,000, nowMs].
   * @param nowMs Monotonic timestamp in ms (defaults to performance.now())
   * @returns true if admitted; false if rate-limit ceiling (60) is reached.
   */
  public tryAcquire(nowMs: number = performance.now()): boolean {
    // 1. Evict expired timestamps from the ring buffer
    while (this.size > 0) {
      const oldestTimestamp = this.timestamps[this.head];
      if (oldestTimestamp !== undefined && nowMs - oldestTimestamp >= this.windowMs) {
        this.head = (this.head + 1) % this.capacity;
        this.size--;
      } else {
        break; // Oldest remaining timestamp is still inside (nowMs - 60,000, nowMs]
      }
    }

    // 2. Strict ceiling check
    if (this.size >= this.capacity) {
      return false; // Suppressed: window currently holds 60 writes
    }

    // 3. Admit write and store exact monotonic timestamp
    this.timestamps[this.tail] = nowMs;
    this.tail = (this.tail + 1) % this.capacity;
    this.size++;
    return true;
  }

  /**
   * Records a suppressed write into bounded atomic counters.
   */
  public recordSuppression(limiter: BurstLimiterType): void {
    const isoNow = new Date().toISOString();
    if (!this.firstSuppressedAt) {
      this.firstSuppressedAt = isoNow;
    }
    this.lastSuppressedAt = isoNow;

    switch (limiter) {
      case 'AUTH_IP':
        this.authIpSuppressed++;
        break;
      case 'AUTH_ACCOUNT':
        this.authAccountSuppressed++;
        break;
      case 'REGISTRATION':
        this.registrationSuppressed++;
        break;
      case 'GENERAL':
        this.generalSuppressed++;
        break;
    }
  }

  /**
   * Records an emergency/critical bypass (for observability metrics).
   */
  public recordCriticalBypass(): void {
    this.criticalBypassed++;
  }

  /**
   * Checks if there are pending suppressed events that require summary emission.
   */
  public hasPendingSuppressed(): boolean {
    return this.getTotalSuppressedCount() > 0;
  }

  public getTotalSuppressedCount(): number {
    return (
      this.authIpSuppressed +
      this.authAccountSuppressed +
      this.registrationSuppressed +
      this.generalSuppressed
    );
  }

  /**
   * Flushes current burst statistics snapshot and resets in-memory counters.
   */
  public flushBurstStats(): BurstStatsSnapshot | null {
    const total = this.getTotalSuppressedCount();
    if (total === 0) {
      return null;
    }

    const snapshot: BurstStatsSnapshot = {
      suppressedCount: total,
      authIpSuppressed: this.authIpSuppressed,
      authAccountSuppressed: this.authAccountSuppressed,
      registrationSuppressed: this.registrationSuppressed,
      generalSuppressed: this.generalSuppressed,
      criticalBypassed: this.criticalBypassed,
      firstSuppressedAt: this.firstSuppressedAt ?? new Date().toISOString(),
      lastSuppressedAt: this.lastSuppressedAt ?? new Date().toISOString(),
    };

    // Reset counters
    this.authIpSuppressed = 0;
    this.authAccountSuppressed = 0;
    this.registrationSuppressed = 0;
    this.generalSuppressed = 0;
    this.criticalBypassed = 0;
    this.firstSuppressedAt = null;
    this.lastSuppressedAt = null;

    return snapshot;
  }

  public getStats() {
    return {
      currentActiveInWindow: this.size,
      capacity: this.capacity,
      totalSuppressedPending: this.getTotalSuppressedCount(),
      criticalBypassedTotal: this.criticalBypassed,
    };
  }

  /**
   * Test helper to reset internal ring buffer.
   */
  public _resetForTesting(): void {
    this.head = 0;
    this.tail = 0;
    this.size = 0;
    this.timestamps.fill(0);
    this.authIpSuppressed = 0;
    this.authAccountSuppressed = 0;
    this.registrationSuppressed = 0;
    this.generalSuppressed = 0;
    this.criticalBypassed = 0;
    this.firstSuppressedAt = null;
    this.lastSuppressedAt = null;
  }
}

// Singleton process limiter instance
export const auditRateLimiter = new ExactSlidingWindowLimiter();
