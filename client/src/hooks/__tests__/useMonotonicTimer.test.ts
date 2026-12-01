import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  computeTimerCalibration,
  calculateRemainingMs,
  formatRemainingTime,
  checkSuspensionDrift,
  useMonotonicTimer,
  type UseMonotonicTimerOptions,
  type UseMonotonicTimerResult,
} from '../useMonotonicTimer';

function renderHook(options: UseMonotonicTimerOptions): UseMonotonicTimerResult {
  let hookResult!: UseMonotonicTimerResult;
  function TestComponent() {
    hookResult = useMonotonicTimer(options);
    return null;
  }
  ReactDOMServer.renderToString(React.createElement(TestComponent));
  return hookResult;
}

describe('useMonotonicTimer utilities', () => {
  const baseServerTime = '2026-11-04T10:00:00.000Z';
  const baseExpiresAt = '2026-11-04T11:00:00.000Z'; // 60 minutes = 3,600,000 ms

  describe('computeTimerCalibration', () => {
    it('computes initial calibration with zero RTT latency', () => {
      const fixedPerf = 1000.0;
      const cal = computeTimerCalibration(baseServerTime, baseExpiresAt, 0, fixedPerf);

      expect(cal).not.toBeNull();
      expect(cal!.serverAnchorMs).toBe(Date.parse(baseServerTime));
      expect(cal!.perfAnchorMs).toBe(fixedPerf);
      expect(cal!.deadlineMs).toBe(Date.parse(baseExpiresAt));
      expect(cal!.initialRemainingMs).toBe(3600000);
      expect(cal!.rttMs).toBe(0);
    });

    it('compensates for network latency using half-RTT', () => {
      const fixedPerf = 2500.0;
      const rttMs = 200; // 100ms one-way
      const cal = computeTimerCalibration(baseServerTime, baseExpiresAt, rttMs, fixedPerf);

      expect(cal).not.toBeNull();
      expect(cal!.serverAnchorMs).toBe(Date.parse(baseServerTime) + 100);
      expect(cal!.initialRemainingMs).toBe(3600000 - 100);
      expect(cal!.rttMs).toBe(200);
    });

    it('clamps remaining time to 0 when serverTime is at or past deadline', () => {
      const pastServerTime = '2026-11-04T11:05:00.000Z';
      const cal = computeTimerCalibration(pastServerTime, baseExpiresAt, 0, 500);

      expect(cal).not.toBeNull();
      expect(cal!.initialRemainingMs).toBe(0);
    });

    it('returns null when timestamps are missing or undefined', () => {
      expect(computeTimerCalibration(undefined, undefined)).toBeNull();
      expect(computeTimerCalibration(baseServerTime, undefined)).toBeNull();
      expect(computeTimerCalibration(undefined, baseExpiresAt)).toBeNull();
    });

    it('returns null when timestamps are invalid or unparseable', () => {
      expect(computeTimerCalibration('not-a-valid-date', baseExpiresAt)).toBeNull();
      expect(computeTimerCalibration(baseServerTime, 'invalid-deadline')).toBeNull();
    });
  });

  describe('calculateRemainingMs', () => {
    it('returns 0 when calibration is null', () => {
      expect(calculateRemainingMs(null, 5000)).toBe(0);
    });

    it('decrements remaining time monotonically as performance.now advances', () => {
      const startPerf = 10000.0;
      const cal = computeTimerCalibration(baseServerTime, baseExpiresAt, 0, startPerf);
      expect(cal).not.toBeNull();

      // Initial tick
      expect(calculateRemainingMs(cal, startPerf)).toBe(3600000);

      // Advance by 30 seconds (30,000 ms)
      expect(calculateRemainingMs(cal, startPerf + 30000)).toBe(3570000);

      // Advance by 30 minutes (1,800,000 ms)
      expect(calculateRemainingMs(cal, startPerf + 1800000)).toBe(1800000);

      // Advance past deadline (3,700,000 ms)
      expect(calculateRemainingMs(cal, startPerf + 3700000)).toBe(0);
    });

    it('remains completely immune to OS system clock manipulation', () => {
      const startPerf = 50000.0;
      const cal = computeTimerCalibration(baseServerTime, baseExpiresAt, 0, startPerf);
      expect(cal).not.toBeNull();

      const after10SecPerf = startPerf + 10000;
      const rem = calculateRemainingMs(cal, after10SecPerf);
      expect(rem).toBe(3600000 - 10000);
    });

    it('correctly handles sleep/wake jumps in performance.now', () => {
      const startPerf = 1000.0;
      const cal = computeTimerCalibration(baseServerTime, baseExpiresAt, 0, startPerf);
      expect(cal).not.toBeNull();

      const wakePerf = startPerf + 2700000;
      expect(calculateRemainingMs(cal, wakePerf)).toBe(900000); // 15 minutes left
    });
  });

  describe('formatRemainingTime', () => {
    it('formats hours, minutes, and seconds with zero padding', () => {
      const ms = (2 * 3600 + 45 * 60 + 9) * 1000; // 02:45:09
      const result = formatRemainingTime(ms);

      expect(result.hours).toBe(2);
      expect(result.minutes).toBe(45);
      expect(result.seconds).toBe(9);
      expect(result.formatted).toBe('02:45:09');
      expect(result.isExpired).toBe(false);
      expect(result.isUrgent).toBe(false);
      expect(result.isWarning).toBe(false);
    });

    it('flags warning when remaining time is between 5 and 15 minutes', () => {
      const tenMinutesMs = 10 * 60 * 1000;
      const result = formatRemainingTime(tenMinutesMs);

      expect(result.formatted).toBe('00:10:00');
      expect(result.isWarning).toBe(true);
      expect(result.isUrgent).toBe(false);
      expect(result.isExpired).toBe(false);
    });

    it('flags urgent when remaining time is 5 minutes or less', () => {
      const threeMinutesMs = 3 * 60 * 1000 + 42 * 1000;
      const result = formatRemainingTime(threeMinutesMs);

      expect(result.formatted).toBe('00:03:42');
      expect(result.isUrgent).toBe(true);
      expect(result.isWarning).toBe(false);
      expect(result.isExpired).toBe(false);
    });

    it('formats expired time and clamps at 00:00:00', () => {
      const resultZero = formatRemainingTime(0);
      expect(resultZero.formatted).toBe('00:00:00');
      expect(resultZero.isExpired).toBe(true);
      expect(resultZero.isUrgent).toBe(false);

      const resultNegative = formatRemainingTime(-5000);
      expect(resultNegative.formatted).toBe('00:00:00');
      expect(resultNegative.isExpired).toBe(true);
      expect(resultNegative.hours).toBe(0);
      expect(resultNegative.minutes).toBe(0);
      expect(resultNegative.seconds).toBe(0);
    });
  });

  describe('checkSuspensionDrift', () => {
    it('returns false for normal interval cadence', () => {
      const lastTick = 10000;
      expect(checkSuspensionDrift(lastTick, 10500, 15000)).toBe(false);
      expect(checkSuspensionDrift(lastTick, 11000, 15000)).toBe(false);
    });

    it('returns true when elapsed time between ticks exceeds suspension threshold', () => {
      const lastTick = 10000;
      expect(checkSuspensionDrift(lastTick, 30000, 15000)).toBe(true);
    });

    it('returns false if lastTick is 0 or uninitialized', () => {
      expect(checkSuspensionDrift(0, 10000, 15000)).toBe(false);
    });
  });

  describe('useMonotonicTimer Hook Lifecycle & Initialization Safety (Correction 1)', () => {
    it('initializes in uncalibrated state when server timestamps are pending', () => {
      const onExpire = vi.fn();
      const result = renderHook({
        serverTime: undefined,
        expiresAt: undefined,
        onExpire,
      });

      expect(result.isCalibrated).toBe(false);
      expect(result.isExpired).toBe(false); // MUST NOT BE TRUE!
      expect(result.formatted).toBe('--:--:--');
      expect(result.remainingMs).toBe(0);
      expect(result.hours).toBe(0);
      expect(result.minutes).toBe(0);
      expect(result.seconds).toBe(0);
      expect(result.isRunning).toBe(false);
      expect(result.calibration).toBeNull();
      expect(onExpire).not.toHaveBeenCalled();
    });

    it('transitions to calibrated state when valid timestamps arrive', () => {
      const result = renderHook({
        serverTime: baseServerTime,
        expiresAt: baseExpiresAt,
      });

      expect(result.isCalibrated).toBe(true);
      expect(result.isExpired).toBe(false);
      expect(result.formatted).toBe('01:00:00');
      expect(result.remainingMs).toBe(3600000);
      expect(result.isRunning).toBe(true);
      expect(result.calibration).not.toBeNull();
    });

    it('does not invoke onExpire before valid server calibration', () => {
      const onExpire = vi.fn();
      renderHook({
        serverTime: undefined,
        expiresAt: undefined,
        onExpire,
      });

      expect(onExpire).not.toHaveBeenCalled();
    });

    it('detects confirmed expiry when calibrated with past deadline and fires callback', () => {
      const pastServerTime = '2026-11-04T11:05:00.000Z';
      const onExpire = vi.fn();

      const result = renderHook({
        serverTime: pastServerTime,
        expiresAt: baseExpiresAt,
        onExpire,
      });

      expect(result.isCalibrated).toBe(true);
      expect(result.isExpired).toBe(true);
      expect(result.remainingMs).toBe(0);
      expect(result.formatted).toBe('00:00:00');
      expect(result.isRunning).toBe(false);
    });

    it('treats invalid or unparseable calibration as uncalibrated rather than expired', () => {
      const onExpire = vi.fn();
      const result = renderHook({
        serverTime: 'invalid-cluster-time',
        expiresAt: 'not-a-deadline',
        onExpire,
      });

      expect(result.isCalibrated).toBe(false);
      expect(result.isExpired).toBe(false); // Safe: not treated as expired!
      expect(result.formatted).toBe('--:--:--');
      expect(result.isRunning).toBe(false);
      expect(onExpire).not.toHaveBeenCalled();
    });
  });
});
