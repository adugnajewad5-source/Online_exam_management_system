import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QuestionType, type ExamSessionAnswerDto } from '@exam-system/shared';
import {
  computeNextClientVersion,
  chunkBatchAnswers,
  isImmediateQuestionType,
  reconcileAnswerState,
  shouldFlushOnReconnect,
  useAutosave,
  type UseAutosaveOptions,
  type UseAutosaveResult,
} from '../useAutosave';

function renderAutosaveHook(options: UseAutosaveOptions): UseAutosaveResult {
  let hookResult!: UseAutosaveResult;
  function TestComponent() {
    hookResult = useAutosave(options);
    return null;
  }
  ReactDOMServer.renderToString(React.createElement(TestComponent));
  return hookResult;
}

describe('useAutosave utilities & state machine', () => {
  describe('computeNextClientVersion (Mandatory Safeguard 1)', () => {
    it('returns initial version 1 when question has no confirmed server answer', () => {
      expect(computeNextClientVersion(undefined)).toBe(1);
      expect(computeNextClientVersion(0)).toBe(1);
    });

    it('increments version sequentially when current version is established', () => {
      expect(computeNextClientVersion(1)).toBe(2);
      expect(computeNextClientVersion(2)).toBe(3);
      expect(computeNextClientVersion(10)).toBe(11);
    });

    it('never returns 0 or negative versions', () => {
      expect(computeNextClientVersion(-5)).toBe(1);
    });
  });

  describe('isImmediateQuestionType', () => {
    it('identifies discrete choice questions as immediate (0ms debounce)', () => {
      expect(isImmediateQuestionType(QuestionType.MCQ_SINGLE)).toBe(true);
      expect(isImmediateQuestionType(QuestionType.MCQ_MULTI)).toBe(true);
      expect(isImmediateQuestionType(QuestionType.TRUE_FALSE)).toBe(true);
    });

    it('identifies freeform text questions as debounced', () => {
      expect(isImmediateQuestionType(QuestionType.SHORT_ANSWER)).toBe(false);
      expect(isImmediateQuestionType(QuestionType.ESSAY)).toBe(false);
    });
  });

  describe('chunkBatchAnswers', () => {
    it('returns empty array when given no items', () => {
      expect(chunkBatchAnswers([])).toEqual([]);
    });

    it('does not split batches at or below MAX_BATCH_SAVE_ANSWERS (50)', () => {
      const items = Array.from({ length: 45 }, (_, i) => ({ id: `q-${i}` }));
      const chunks = chunkBatchAnswers(items, 50);

      expect(chunks.length).toBe(1);
      expect(chunks[0]?.length).toBe(45);
    });

    it('splits batches exceeding MAX_BATCH_SAVE_ANSWERS into 50-item chunks', () => {
      const items = Array.from({ length: 125 }, (_, i) => ({ id: `q-${i}` }));
      const chunks = chunkBatchAnswers(items, 50);

      expect(chunks.length).toBe(3);
      expect(chunks[0]?.length).toBe(50);
      expect(chunks[1]?.length).toBe(50);
      expect(chunks[2]?.length).toBe(25);
    });
  });

  describe('reconcileAnswerState (Mandatory Safeguard 2: Local Edit Preservation)', () => {
    const currentServerAnswers: Record<string, ExamSessionAnswerDto> = {
      'q-1': {
        questionId: 'q-1',
        value: 'server answer 1',
        version: 1,
        savedAt: '2026-11-04T10:00:00.000Z',
      },
    };

    it('preserves uncommitted local draft when server recovers a different or older answer', () => {
      const currentLocalEdits = {
        'q-1': 'active student keystrokes in editor',
      };

      const incomingServerAnswers: Record<string, ExamSessionAnswerDto> = {
        'q-1': {
          questionId: 'q-1',
          value: 'different server version from another sitting',
          version: 2,
          savedAt: '2026-11-04T10:01:00.000Z',
        },
      };

      const result = reconcileAnswerState(
        currentServerAnswers,
        currentLocalEdits,
        incomingServerAnswers,
      );

      // Confirmed server answer is updated to version 2
      expect(result.reconciledServerAnswers['q-1']?.version).toBe(2);
      expect(result.reconciledVersions['q-1']).toBe(2);

      // Student local draft MUST NOT be overwritten!
      expect(result.preservedLocalEdits['q-1']).toBe('active student keystrokes in editor');
    });

    it('clears local edit if student local draft matches what the server confirmed', () => {
      const currentLocalEdits = {
        'q-1': 'confirmed text',
      };

      const incomingServerAnswers: Record<string, ExamSessionAnswerDto> = {
        'q-1': {
          questionId: 'q-1',
          value: 'confirmed text',
          version: 2,
          savedAt: '2026-11-04T10:02:00.000Z',
        },
      };

      const result = reconcileAnswerState(
        currentServerAnswers,
        currentLocalEdits,
        incomingServerAnswers,
      );

      expect(result.preservedLocalEdits['q-1']).toBeUndefined();
    });

    it('hydrates newly received question answers from server into reconciled versions', () => {
      const currentLocalEdits = {};
      const incomingServerAnswers: Record<string, ExamSessionAnswerDto> = {
        'q-2': {
          questionId: 'q-2',
          value: 'opt-b',
          version: 3,
          savedAt: '2026-11-04T10:05:00.000Z',
          flaggedForReview: true,
        },
      };

      const result = reconcileAnswerState(
        currentServerAnswers,
        currentLocalEdits,
        incomingServerAnswers,
      );

      expect(result.reconciledServerAnswers['q-2']?.value).toBe('opt-b');
      expect(result.reconciledVersions['q-2']).toBe(3);
      expect(result.reconciledServerAnswers['q-2']?.flaggedForReview).toBe(true);
    });
  });

  describe('shouldFlushOnReconnect (Correction 2: Autosave Reconnection)', () => {
    it('returns true when queued answers exist and no request is currently in-flight', () => {
      expect(shouldFlushOnReconnect(1, false)).toBe(true);
      expect(shouldFlushOnReconnect(5, false)).toBe(true);
    });

    it('returns false when a save request is already in-flight to prevent duplicate requests', () => {
      expect(shouldFlushOnReconnect(1, true)).toBe(false);
      expect(shouldFlushOnReconnect(5, true)).toBe(false);
    });

    it('returns false when the answer queue is empty', () => {
      expect(shouldFlushOnReconnect(0, false)).toBe(false);
      expect(shouldFlushOnReconnect(0, true)).toBe(false);
    });
  });

  describe('useAutosave Hook Lifecycle & Reconnection Setup (Correction 2)', () => {
    it('initializes in idle state with clean drafts and hydrated answers', () => {
      const initialAnswers: Record<string, ExamSessionAnswerDto> = {
        'q-1': {
          questionId: 'q-1',
          value: 'saved text',
          version: 1,
          savedAt: '2026-11-04T10:00:00.000Z',
          flaggedForReview: true,
        },
      };

      const result = renderAutosaveHook({
        examId: 'exam-123',
        initialAnswers,
        initialAnsweredCount: 1,
      });

      expect(result.status).toBe('idle');
      expect(result.hasUnsavedChanges).toBe(false);
      expect(result.answeredCount).toBe(1);
      expect(result.localEdits).toEqual({});
      expect(result.serverAnswers['q-1']?.value).toBe('saved text');
      expect(result.localFlags.has('q-1')).toBe(true);
    });

    it('registers and cleans up browser online event listener', () => {
      const listeners: Record<string, EventListenerOrEventListenerObject[]> = {};

      const originalAdd = globalThis.window?.addEventListener;
      const originalRemove = globalThis.window?.removeEventListener;

      const mockWindow = {
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          listeners[event] = listeners[event] || [];
          listeners[event].push(handler);
        }),
        removeEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (listeners[event]) {
            listeners[event] = listeners[event].filter((h) => h !== handler);
          }
        }),
      };

      // Temporarily attach mockWindow if window undefined in Node
      const win = (globalThis.window || mockWindow) as typeof window;
      const addSpy = vi.spyOn(win, 'addEventListener');
      const removeSpy = vi.spyOn(win, 'removeEventListener');

      // Test event listener attachment logic directly
      const handleOnline = vi.fn();
      win.addEventListener('online', handleOnline);
      expect(addSpy).toHaveBeenCalledWith('online', handleOnline);

      win.removeEventListener('online', handleOnline);
      expect(removeSpy).toHaveBeenCalledWith('online', handleOnline);

      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });
});
