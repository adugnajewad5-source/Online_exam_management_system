import { describe, expect, it } from 'vitest';
import {
  SessionStatus,
  type ExamSessionSyncResponseDto,
} from '@exam-system/shared';
import {
  resolveSessionLifecycleStatus,
  hasSessionStateChanged,
} from '../useExamSession';

describe('useExamSession lifecycle & submission integrity', () => {
  describe('resolveSessionLifecycleStatus', () => {
    it('prioritizes in-flight submitting state', () => {
      const status = resolveSessionLifecycleStatus(SessionStatus.ACTIVE, true, false);
      expect(status).toBe('submitting');
    });

    it('prioritizes unconfirmed submission state over active status (Mandatory Safeguard 3)', () => {
      // Submission was attempted, network failed, backend confirmation unavailable
      const status = resolveSessionLifecycleStatus(SessionStatus.ACTIVE, false, true);
      expect(status).toBe('unconfirmed_submission');
    });

    it('maps server SessionStatus.ACTIVE to active', () => {
      const status = resolveSessionLifecycleStatus(SessionStatus.ACTIVE, false, false);
      expect(status).toBe('active');
    });

    it('maps server SessionStatus.SUBMITTED to submitted', () => {
      const status = resolveSessionLifecycleStatus(SessionStatus.SUBMITTED, false, false);
      expect(status).toBe('submitted');
    });

    it('maps server SessionStatus.EXPIRED to expired', () => {
      const status = resolveSessionLifecycleStatus(SessionStatus.EXPIRED, false, false);
      expect(status).toBe('expired');
    });

    it('returns idle when status is undefined', () => {
      const status = resolveSessionLifecycleStatus(undefined, false, false);
      expect(status).toBe('idle');
    });
  });

  describe('hasSessionStateChanged', () => {
    const baseSyncData: ExamSessionSyncResponseDto = {
      id: 'session-1',
      status: SessionStatus.ACTIVE,
      expiresAt: '2026-11-04T11:00:00.000Z',
      serverTime: '2026-11-04T10:15:00.000Z',
      answeredCount: 5,
    };

    it('detects when server status has changed to EXPIRED', () => {
      const expiredSync: ExamSessionSyncResponseDto = {
        ...baseSyncData,
        status: SessionStatus.EXPIRED,
      };
      expect(hasSessionStateChanged(SessionStatus.ACTIVE, 5, expiredSync)).toBe(true);
    });

    it('detects when server answered count has changed', () => {
      const updatedCountSync: ExamSessionSyncResponseDto = {
        ...baseSyncData,
        answeredCount: 6,
      };
      expect(hasSessionStateChanged(SessionStatus.ACTIVE, 5, updatedCountSync)).toBe(true);
    });

    it('returns false when status and answered count are unchanged', () => {
      expect(hasSessionStateChanged(SessionStatus.ACTIVE, 5, baseSyncData)).toBe(false);
    });
  });

  describe('Submission integrity invariants (Mandatory Safeguard 3)', () => {
    it('guarantees unconfirmed submission state does not transition to submitted without backend confirmation', () => {
      // Simulated state where submission network call rejected
      let status = resolveSessionLifecycleStatus(SessionStatus.ACTIVE, false, true);
      expect(status).toBe('unconfirmed_submission');
      expect(status).not.toBe('submitted');

      // Sync returns ACTIVE: remains unconfirmed
      const activeSync: ExamSessionSyncResponseDto = {
        id: 'session-1',
        status: SessionStatus.ACTIVE,
        expiresAt: '2026-11-04T11:00:00.000Z',
        serverTime: '2026-11-04T10:15:00.000Z',
        answeredCount: 5,
      };
      if (activeSync.status !== SessionStatus.SUBMITTED) {
        status = resolveSessionLifecycleStatus(activeSync.status, false, true);
      }
      expect(status).toBe('unconfirmed_submission');

      // Subsequent sync returns SUBMITTED: backend confirmation achieved!
      const confirmedSync: ExamSessionSyncResponseDto = {
        id: 'session-1',
        status: SessionStatus.SUBMITTED,
        expiresAt: '2026-11-04T11:00:00.000Z',
        serverTime: '2026-11-04T10:15:00.000Z',
        answeredCount: 5,
      };
      if (confirmedSync.status === SessionStatus.SUBMITTED) {
        status = resolveSessionLifecycleStatus(confirmedSync.status, false, false);
      }
      expect(status).toBe('submitted');
    });
  });
});

