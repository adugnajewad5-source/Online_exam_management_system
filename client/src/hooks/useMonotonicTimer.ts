import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Calibration coordinates for server-authoritative monotonic timer.
 */
export interface TimerCalibration {
  /** Server timestamp in epoch milliseconds at the moment of response receipt. */
  serverAnchorMs: number;
  /** High-resolution monotonic timestamp from performance.now() at response receipt. */
  perfAnchorMs: number;
  /** Effective deadline in epoch milliseconds (min(startedAt + duration, availableTo)). */
  deadlineMs: number;
  /** Remaining time in milliseconds at the moment of calibration. */
  initialRemainingMs: number;
  /** Observed round-trip time of calibration request in milliseconds. */
  rttMs: number;
}

/**
 * Breakdown of remaining time for user display.
 */
export interface FormattedRemainingTime {
  hours: number;
  minutes: number;
  seconds: number;
  formatted: string;
  isUrgent: boolean;
  isWarning: boolean;
  isExpired: boolean;
}

/**
 * Computes timer calibration coordinates compensating for one-way network latency (half-RTT).
 * Returns null if timestamps are missing, invalid, or unparseable.
 *
 * @param serverTimeIso Authoritative cluster timestamp from MongoDB ($$NOW).
 * @param expiresAtIso Authoritative effective deadline timestamp.
 * @param rttMs Measured round-trip time in milliseconds (default: 0).
 * @param currentPerf High-resolution monotonic timestamp (default: performance.now()).
 */
export function computeTimerCalibration(
  serverTimeIso?: string | undefined,
  expiresAtIso?: string | undefined,
  rttMs = 0,
  currentPerf = performance.now(),
): TimerCalibration | null {
  if (!serverTimeIso || !expiresAtIso) return null;

  const serverBaseMs = Date.parse(serverTimeIso);
  const deadlineMs = Date.parse(expiresAtIso);

  if (Number.isNaN(serverBaseMs) || Number.isNaN(deadlineMs)) {
    return null;
  }

  const halfRtt = Math.max(0, Math.floor(rttMs / 2));
  const serverAnchorMs = serverBaseMs + halfRtt;
  const initialRemainingMs = Math.max(0, deadlineMs - serverAnchorMs);

  return {
    serverAnchorMs,
    perfAnchorMs: currentPerf,
    deadlineMs,
    initialRemainingMs,
    rttMs,
  };
}

/**
 * Calculates remaining time in milliseconds from a valid calibration and current monotonic time.
 * Never increases past the deadline; clamps at 0.
 */
export function calculateRemainingMs(
  calibration: TimerCalibration | null,
  currentPerf = performance.now(),
): number {
  if (!calibration) return 0;

  const elapsedMs = Math.max(0, currentPerf - calibration.perfAnchorMs);
  const estimatedServerNow = calibration.serverAnchorMs + elapsedMs;
  return Math.max(0, calibration.deadlineMs - estimatedServerNow);
}

/**
 * Formats milliseconds into human-readable hours, minutes, and seconds.
 * Flags urgent (<= 5 min) and warning (<= 15 min) thresholds.
 */
export function formatRemainingTime(remainingMs: number): FormattedRemainingTime {
  const clampedMs = Math.max(0, remainingMs);
  const totalSeconds = Math.floor(clampedMs / 1000);

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const formatted = [
    hours.toString().padStart(2, '0'),
    minutes.toString().padStart(2, '0'),
    seconds.toString().padStart(2, '0'),
  ].join(':');

  const isExpired = clampedMs <= 0;
  const isUrgent = clampedMs > 0 && clampedMs <= 5 * 60 * 1000;
  const isWarning = clampedMs > 5 * 60 * 1000 && clampedMs <= 15 * 60 * 1000;

  return {
    hours,
    minutes,
    seconds,
    formatted,
    isUrgent,
    isWarning,
    isExpired,
  };
}

/**
 * Checks if the elapsed monotonic time between ticks exceeds expected threshold,
 * indicating browser tab suspension, sleep/wake, or background throttling.
 */
export function checkSuspensionDrift(
  lastTickPerf: number,
  currentPerf = performance.now(),
  thresholdMs = 15000,
): boolean {
  if (lastTickPerf <= 0) return false;
  return currentPerf - lastTickPerf > thresholdMs;
}

export interface UseMonotonicTimerOptions {
  /** ISO string of cluster timestamp from server ($$NOW). */
  serverTime?: string | undefined;
  /** ISO string of effective deadline from server. */
  expiresAt?: string | undefined;
  /** Measured round-trip time in milliseconds. */
  rttMs?: number | undefined;
  /** Fired once when remaining time reaches 0. */
  onExpire?: (() => void) | undefined;
  /** Fired when tab suspension or sleep/wake is detected (> 15s drift). */
  onSyncNeeded?: (() => void) | undefined;
  /** Tick interval in milliseconds (default: 500ms). */
  tickIntervalMs?: number | undefined;
}

export interface UseMonotonicTimerResult {
  /** True once an authoritative server calibration has been successfully established. */
  isCalibrated: boolean;
  remainingMs: number;
  formatted: string;
  hours: number;
  minutes: number;
  seconds: number;
  isExpired: boolean;
  isUrgent: boolean;
  isWarning: boolean;
  isRunning: boolean;
  calibration: TimerCalibration | null;
  recalibrate: (serverTime: string, expiresAt: string, rttMs?: number) => void;
}

/**
 * React hook providing a server-authoritative monotonic countdown timer.
 * Uses performance.now() to prevent OS clock tampering and handles browser sleep/wake.
 */
export function useMonotonicTimer({
  serverTime,
  expiresAt,
  rttMs = 0,
  onExpire,
  onSyncNeeded,
  tickIntervalMs = 500,
}: UseMonotonicTimerOptions): UseMonotonicTimerResult {
  const [calibration, setCalibration] = useState<TimerCalibration | null>(() => {
    return computeTimerCalibration(serverTime, expiresAt, rttMs);
  });

  const [remainingMs, setRemainingMs] = useState<number>(() => {
    return calibration ? calibration.initialRemainingMs : 0;
  });

  const [isRunning, setIsRunning] = useState<boolean>(() => {
    return !!calibration && calibration.initialRemainingMs > 0;
  });

  const hasExpiredRef = useRef<boolean>(false);
  const lastTickPerfRef = useRef<number>(performance.now());
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const onSyncNeededRef = useRef(onSyncNeeded);
  onSyncNeededRef.current = onSyncNeeded;

  const recalibrate = useCallback(
    (newServerTime: string, newExpiresAt: string, newRttMs = 0) => {
      const newCal = computeTimerCalibration(newServerTime, newExpiresAt, newRttMs);
      if (!newCal) {
        setCalibration(null);
        setRemainingMs(0);
        setIsRunning(false);
        return;
      }

      setCalibration(newCal);
      setRemainingMs(newCal.initialRemainingMs);
      if (newCal.initialRemainingMs <= 0) {
        setIsRunning(false);
        if (!hasExpiredRef.current) {
          hasExpiredRef.current = true;
          onExpireRef.current?.();
        }
      } else {
        hasExpiredRef.current = false;
        setIsRunning(true);
      }
    },
    [],
  );

  // Synchronize when serverTime or expiresAt props change
  useEffect(() => {
    if (serverTime && expiresAt) {
      recalibrate(serverTime, expiresAt, rttMs);
    } else {
      setCalibration(null);
      setRemainingMs(0);
      setIsRunning(false);
    }
  }, [serverTime, expiresAt, rttMs, recalibrate]);

  // Main tick interval
  useEffect(() => {
    if (!calibration || !isRunning) return;

    const intervalId = setInterval(() => {
      const nowPerf = performance.now();

      // Check for tab suspension / sleep drift
      if (checkSuspensionDrift(lastTickPerfRef.current, nowPerf, 15000)) {
        onSyncNeededRef.current?.();
      }
      lastTickPerfRef.current = nowPerf;

      const rem = calculateRemainingMs(calibration, nowPerf);
      setRemainingMs(rem);

      if (rem <= 0) {
        setIsRunning(false);
        clearInterval(intervalId);
        if (!hasExpiredRef.current) {
          hasExpiredRef.current = true;
          onExpireRef.current?.();
        }
      }
    }, tickIntervalMs);

    return () => {
      clearInterval(intervalId);
    };
  }, [calibration, isRunning, tickIntervalMs]);

  // Visibility and focus change handlers for immediate sleep/wake recovery
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleWakeOrFocus = () => {
      if (!calibration) return;

      const nowPerf = performance.now();
      if (checkSuspensionDrift(lastTickPerfRef.current, nowPerf, 15000)) {
        onSyncNeededRef.current?.();
      }
      lastTickPerfRef.current = nowPerf;

      const rem = calculateRemainingMs(calibration, nowPerf);
      setRemainingMs(rem);

      if (rem <= 0 && isRunning) {
        setIsRunning(false);
        if (!hasExpiredRef.current) {
          hasExpiredRef.current = true;
          onExpireRef.current?.();
        }
      }
    };

    document.addEventListener('visibilitychange', handleWakeOrFocus);
    window.addEventListener('focus', handleWakeOrFocus);
    window.addEventListener('online', handleWakeOrFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleWakeOrFocus);
      window.removeEventListener('focus', handleWakeOrFocus);
      window.removeEventListener('online', handleWakeOrFocus);
    };
  }, [calibration, isRunning]);

  const isCalibrated = calibration !== null;
  const formattedData = isCalibrated
    ? formatRemainingTime(remainingMs)
    : {
        hours: 0,
        minutes: 0,
        seconds: 0,
        formatted: '--:--:--',
        isUrgent: false,
        isWarning: false,
        isExpired: false,
      };

  return {
    isCalibrated,
    remainingMs,
    ...formattedData,
    isExpired: isCalibrated && remainingMs <= 0,
    isRunning,
    calibration,
    recalibrate,
  };
}

