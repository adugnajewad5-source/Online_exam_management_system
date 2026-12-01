import { useState, useRef, useCallback, useEffect } from 'react';
import {
  MAX_BATCH_SAVE_ANSWERS,
  QuestionType,
  type BatchSaveAnswersDto,
  type BatchSaveAnswersResponseDto,
  type ExamSessionAnswerDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../lib/axios';

export type AutosaveStatus =
  | 'idle'
  | 'saved'
  | 'saving'
  | 'conflict'
  | 'offline'
  | 'error';

export interface PendingAnswerItem {
  questionId: string;
  value: unknown;
  clientVersion: number;
  flaggedForReview?: boolean;
}

/**
 * Computes the next sequential client version for an answer.
 * - Initial contract: if question has no confirmed server answer, initial clientVersion is 1.
 * - Subsequent saves: clientVersion is confirmedVersion + 1.
 * Never guesses or resets a version silently.
 */
export function computeNextClientVersion(confirmedVersion?: number | undefined): number {
  if (confirmedVersion === undefined || confirmedVersion <= 0) {
    return 1;
  }
  return confirmedVersion + 1;
}

/**
 * Splits an array of answer items into batches that strictly obey MAX_BATCH_SAVE_ANSWERS (50).
 */
export function chunkBatchAnswers<T>(
  items: T[],
  maxBatchSize: number = MAX_BATCH_SAVE_ANSWERS,
): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += maxBatchSize) {
    chunks.push(items.slice(i, i + maxBatchSize));
  }
  return chunks;
}

/**
 * Distinguishes immediate option-selection question types (0ms debounce)
 * from text-entry question types that require debounce.
 */
export function isImmediateQuestionType(type: QuestionType): boolean {
  switch (type) {
    case QuestionType.MCQ_SINGLE:
    case QuestionType.MCQ_MULTI:
    case QuestionType.TRUE_FALSE:
      return true;
    case QuestionType.SHORT_ANSWER:
    case QuestionType.ESSAY:
      return false;
    default:
      return false;
  }
}

/**
 * Determines whether buffered answers should be automatically dispatched upon network reconnection.
 * Guards against duplicate requests while a save is already in-flight.
 */
export function shouldFlushOnReconnect(queueSize: number, isSaving: boolean): boolean {
  return queueSize > 0 && !isSaving;
}

/**
 * Pure state reconciliation function.
 * Given existing server answers, current uncommitted local edits, and newly recovered server answers:
 * - Updates confirmed server answers and versions.
 * - PRESERVES unsaved local edits if the student has actively modified them.
 * - Never silently overwrites newer local drafts.
 */
export function reconcileAnswerState(
  currentServerAnswers: Record<string, ExamSessionAnswerDto>,
  currentLocalEdits: Record<string, unknown>,
  incomingServerAnswers: Record<string, ExamSessionAnswerDto>,
): {
  reconciledServerAnswers: Record<string, ExamSessionAnswerDto>;
  preservedLocalEdits: Record<string, unknown>;
  reconciledVersions: Record<string, number>;
} {
  const reconciledServerAnswers = { ...currentServerAnswers, ...incomingServerAnswers };
  const preservedLocalEdits = { ...currentLocalEdits };
  const reconciledVersions: Record<string, number> = {};

  for (const [qid, ans] of Object.entries(reconciledServerAnswers)) {
    reconciledVersions[qid] = ans.version ?? 1;

    // If local edits match what the server already confirmed, local edit is clean
    if (qid in preservedLocalEdits && JSON.stringify(preservedLocalEdits[qid]) === JSON.stringify(ans.value)) {
      delete preservedLocalEdits[qid];
    }
  }

  return {
    reconciledServerAnswers,
    preservedLocalEdits,
    reconciledVersions,
  };
}

export interface UseAutosaveOptions {
  /** Examination ID used for the autosave endpoint route. */
  examId: string;
  /** Initial server-confirmed answers from session recovery or start. */
  initialAnswers?: Record<string, ExamSessionAnswerDto> | undefined;
  /** Initial answered count confirmed by server. */
  initialAnsweredCount?: number | undefined;
  /** Debounce delay for text inputs in milliseconds (default: 1500ms). */
  debounceMs?: number | undefined;
  /** Callback fired if server reports the session is EXPIRED during autosave. */
  onSessionExpired?: (() => void) | undefined;
  /** Callback fired when an OCC conflict or version gap requires full session recovery. */
  onReconcileNeeded?: ((conflictQuestionIds: string[]) => Promise<void>) | undefined;
}

export interface UseAutosaveResult {
  /** Confirmed answers stored on the backend. */
  serverAnswers: Record<string, ExamSessionAnswerDto>;
  /** Uncommitted local drafts currently in memory. */
  localEdits: Record<string, unknown>;
  /** Question IDs flagged for review locally. */
  localFlags: Set<string>;
  /** Current autosave status indicator. */
  status: AutosaveStatus;
  /** Server-authoritative count of answered questions. */
  answeredCount: number;
  /** Server timestamp of last successful batch save. */
  lastSavedAt: string | null;
  /** True if uncommitted local edits or in-flight saves exist. */
  hasUnsavedChanges: boolean;
  /** Array of question IDs currently experiencing an OCC conflict or rejection. */
  conflictQuestionIds: string[];
  /** Error message details, if any. */
  errorMessage: string | null;
  /** Set or update an answer for a question. */
  setAnswer: (questionId: string, value: unknown, isImmediate?: boolean) => void;
  /** Toggle review flag for a question locally. */
  toggleFlag: (questionId: string) => void;
  /** Immediately flush all pending in-memory answers to the backend. */
  flushNow: () => Promise<void>;
  /** Reconcile local state with authoritative answers retrieved from GET /my-session. */
  reconcileWithServer: (
    recoveredAnswers: Record<string, ExamSessionAnswerDto>,
    serverAnsweredCount?: number,
  ) => void;
}

/**
 * Headless hook managing examination answer batch autosave with OCC versioning,
 * debouncing, and local edit preservation.
 */
export function useAutosave({
  examId,
  initialAnswers = {},
  initialAnsweredCount = 0,
  debounceMs = 1500,
  onSessionExpired,
  onReconcileNeeded,
}: UseAutosaveOptions): UseAutosaveResult {
  const [serverAnswers, setServerAnswers] = useState<Record<string, ExamSessionAnswerDto>>(
    initialAnswers,
  );
  const [localEdits, setLocalEdits] = useState<Record<string, unknown>>({});
  const [localFlags, setLocalFlags] = useState<Set<string>>(() => {
    const flags = new Set<string>();
    for (const [qid, ans] of Object.entries(initialAnswers)) {
      if (ans.flaggedForReview) flags.add(qid);
    }
    return flags;
  });

  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [answeredCount, setAnsweredCount] = useState<number>(initialAnsweredCount);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [conflictQuestionIds, setConflictQuestionIds] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // References for mutable state without triggering unnecessary re-renders
  const confirmedVersionsRef = useRef<Record<string, number>>({});
  // Initialize once on mount
  if (Object.keys(confirmedVersionsRef.current).length === 0 && Object.keys(initialAnswers).length > 0) {
    for (const [qid, ans] of Object.entries(initialAnswers)) {
      confirmedVersionsRef.current[qid] = ans.version ?? 1;
    }
  }

  const queueRef = useRef<Map<string, PendingAnswerItem>>(new Map());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  const serverAnswersRef = useRef(serverAnswers);
  serverAnswersRef.current = serverAnswers;
  const localEditsRef = useRef(localEdits);
  localEditsRef.current = localEdits;
  const localFlagsRef = useRef(localFlags);
  localFlagsRef.current = localFlags;
  const statusRef = useRef<AutosaveStatus>(status);
  statusRef.current = status;

  const updateStatus = useCallback((nextStatus: AutosaveStatus) => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;
  const onReconcileNeededRef = useRef(onReconcileNeeded);
  onReconcileNeededRef.current = onReconcileNeeded;

  const flushQueue = useCallback(async () => {
    if (!isMountedRef.current || isSavingRef.current || queueRef.current.size === 0) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const itemsToSave = Array.from(queueRef.current.values());
    queueRef.current.clear();

    const batches = chunkBatchAnswers(itemsToSave, MAX_BATCH_SAVE_ANSWERS);
    isSavingRef.current = true;
    updateStatus('saving');
    setErrorMessage(null);

    let currentBatchIdx = 0;
    const allConflictedIds: string[] = [];

    try {
      for (let i = 0; i < batches.length; i++) {
        currentBatchIdx = i;
        const batch = batches[i]!;
        const payload: BatchSaveAnswersDto = {
          answers: batch.map((item) => ({
            questionId: item.questionId,
            value: item.value,
            clientVersion: item.clientVersion,
            flaggedForReview: item.flaggedForReview,
          })),
        };

        const response = await apiClient.post<ApiSuccess<BatchSaveAnswersResponseDto>>(
          `/exams/${examId}/my-session/answers`,
          payload,
        );

        if (!isMountedRef.current) return;

        const data = response.data.data;
        const newlySavedAnswers: Record<string, ExamSessionAnswerDto> = {};
        const nextLocalEdits = { ...localEditsRef.current };
        let localEditsChanged = false;

        for (const resItem of data.results) {
          if (resItem.status === 'saved') {
            const confirmedVer = resItem.version ?? 1;
            confirmedVersionsRef.current[resItem.questionId] = confirmedVer;

            const savedItem = batch.find((b) => b.questionId === resItem.questionId);
            newlySavedAnswers[resItem.questionId] = {
              questionId: resItem.questionId,
              value: savedItem ? savedItem.value : null,
              savedAt: resItem.savedAt ?? data.serverTime,
              version: confirmedVer,
              flaggedForReview: savedItem?.flaggedForReview,
            };

            // Clear confirmed local edit if not altered since dispatch
            if (savedItem && nextLocalEdits[resItem.questionId] === savedItem.value) {
              delete nextLocalEdits[resItem.questionId];
              localEditsChanged = true;
            }
          } else if (resItem.status === 'conflict' || resItem.status === 'rejected') {
            allConflictedIds.push(resItem.questionId);
            if (resItem.currentVersion !== undefined) {
              confirmedVersionsRef.current[resItem.questionId] = resItem.currentVersion;
            }
          }
        }

        if (localEditsChanged) {
          localEditsRef.current = nextLocalEdits;
          setLocalEdits(nextLocalEdits);
        }

        if (Object.keys(newlySavedAnswers).length > 0) {
          const nextServerAnswers = { ...serverAnswersRef.current, ...newlySavedAnswers };
          serverAnswersRef.current = nextServerAnswers;
          setServerAnswers(nextServerAnswers);
        }

        setAnsweredCount(data.answeredCount);
        setLastSavedAt(data.serverTime);
      }

      if (!isMountedRef.current) return;

      if (allConflictedIds.length > 0) {
        setConflictQuestionIds(allConflictedIds);
        updateStatus('conflict');
        setErrorMessage(
          `Concurrency conflict detected on ${allConflictedIds.length} question(s). Reconciling with server…`,
        );
        await onReconcileNeededRef.current?.(allConflictedIds);
      } else {
        setConflictQuestionIds([]);
        updateStatus('saved');
      }
    } catch (err: unknown) {
      // Re-queue unsaved items from the failed batch onward so they are not lost
      const remainingItems = batches.slice(currentBatchIdx).flat();
      for (const item of remainingItems) {
        if (!queueRef.current.has(item.questionId)) {
          queueRef.current.set(item.questionId, item);
        }
      }

      const axiosError = err as {
        response?: {
          status?: number;
          data?: { error?: { message?: string }; message?: string };
        };
      };
      if (axiosError?.response?.status === 403) {
        const msg =
          axiosError.response.data?.error?.message ?? axiosError.response.data?.message ?? '';
        if (msg.toLowerCase().includes('expired')) {
          if (isMountedRef.current) {
            updateStatus('error');
            setErrorMessage('Examination session has expired.');
          }
          onSessionExpiredRef.current?.();
          return;
        }
      }

      if (isMountedRef.current) {
        // Network error, timeout, or server error: transition to offline/error state
        updateStatus('offline');
        setErrorMessage(
          'Could not reach the examination server. Answers are buffered locally and will be saved when reconnected.',
        );
      }
    } finally {
      isSavingRef.current = false;
      // If new items accumulated while saving, schedule next flush using live statusRef
      if (
        isMountedRef.current &&
        queueRef.current.size > 0 &&
        statusRef.current !== 'offline' &&
        statusRef.current !== 'error'
      ) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
          void flushQueueRef.current();
        }, debounceMs);
      }
    }
  }, [examId, debounceMs, updateStatus]);

  const setAnswer = useCallback(
    (questionId: string, value: unknown, isImmediate = false) => {
      // 1. Preserve in local uncommitted drafts
      const nextLocalEdits = { ...localEditsRef.current, [questionId]: value };
      localEditsRef.current = nextLocalEdits;
      setLocalEdits(nextLocalEdits);

      // 2. Compute next sequential client version (C = confirmedVersion + 1, or 1 if new)
      const confirmedVer = confirmedVersionsRef.current[questionId];
      const clientVersion = computeNextClientVersion(confirmedVer);

      // 3. Queue item using latest flag ref (avoids stale Set closures)
      queueRef.current.set(questionId, {
        questionId,
        value,
        clientVersion,
        flaggedForReview: localFlagsRef.current.has(questionId),
      });

      // 4. Dispatch immediately or debounce
      if (isImmediate) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void flushQueue();
      } else {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
          void flushQueue();
        }, debounceMs);
      }
    },
    [flushQueue, debounceMs],
  );

  const toggleFlag = useCallback((questionId: string) => {
    const nextFlags = new Set(localFlagsRef.current);
    if (nextFlags.has(questionId)) {
      nextFlags.delete(questionId);
    } else {
      nextFlags.add(questionId);
    }
    localFlagsRef.current = nextFlags;
    setLocalFlags(nextFlags);
  }, []);

  const flushNow = useCallback(async () => {
    await flushQueue();
  }, [flushQueue]);

  const reconcileWithServer = useCallback(
    (
      recoveredAnswers: Record<string, ExamSessionAnswerDto>,
      serverAnsweredCount?: number,
    ) => {
      const { reconciledServerAnswers, preservedLocalEdits, reconciledVersions } =
        reconcileAnswerState(serverAnswersRef.current, localEditsRef.current, recoveredAnswers);

      serverAnswersRef.current = reconciledServerAnswers;
      localEditsRef.current = preservedLocalEdits;
      confirmedVersionsRef.current = reconciledVersions;

      const nextFlags = new Set(localFlagsRef.current);
      let flagsChanged = false;
      for (const [qid, ans] of Object.entries(recoveredAnswers)) {
        if (ans.flaggedForReview && !nextFlags.has(qid)) {
          nextFlags.add(qid);
          flagsChanged = true;
        }
      }
      if (flagsChanged) {
        localFlagsRef.current = nextFlags;
        setLocalFlags(nextFlags);
      }

      setServerAnswers(reconciledServerAnswers);
      setLocalEdits(preservedLocalEdits);

      if (serverAnsweredCount !== undefined) {
        setAnsweredCount(serverAnsweredCount);
      }
      setConflictQuestionIds([]);
      updateStatus('saved');
      setErrorMessage(null);
    },
    [updateStatus],
  );

  // Track mount status & clean up debounce timer on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, []);

  // Browser online event listener to automatically flush buffered answers upon network restoration.
  // Uses ref to avoid re-registering event listener on every render or creating stale closures.
  const flushQueueRef = useRef(flushQueue);
  flushQueueRef.current = flushQueue;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      if (shouldFlushOnReconnect(queueRef.current.size, isSavingRef.current)) {
        void flushQueueRef.current();
      }
    };

    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const hasUnsavedChanges = Object.keys(localEdits).length > 0 || isSavingRef.current;

  return {
    serverAnswers,
    localEdits,
    localFlags,
    status,
    answeredCount,
    lastSavedAt,
    hasUnsavedChanges,
    conflictQuestionIds,
    errorMessage,
    setAnswer,
    toggleFlag,
    flushNow,
    reconcileWithServer,
  };
}
