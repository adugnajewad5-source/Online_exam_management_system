import React from 'react';
import { type AutosaveStatus } from '../../hooks/useAutosave';
import './ExamComponents.css';

export type AutosaveVisualState =
  | 'saved'
  | 'saving'
  | 'unsaved'
  | 'offline'
  | 'reconciling'
  | 'unconfirmed'
  | 'ended';

export interface ResolveIndicatorParams {
  status: AutosaveStatus;
  hasUnsavedChanges: boolean;
  lastSavedAt: string | null;
  isSubmitting?: boolean;
  submissionUnconfirmed?: boolean;
  isSessionEnded?: boolean;
  isOnline?: boolean;
}

/**
 * Pure state-resolution function for the autosave status indicator.
 * Strict Invariants:
 * 1. Never report 'saved' before authoritative server confirmation (lastSavedAt must not be null).
 * 2. Unconfirmed submission or save failure immediately escalates to 'unconfirmed'.
 * 3. Offline connectivity takes precedence over in-memory unsaved indicators.
 * 4. Active saves ('saving' or isSubmitting) take precedence over general idle unsaved changes.
 */
export function resolveAutosaveIndicatorState(params: ResolveIndicatorParams): AutosaveVisualState {
  const {
    status,
    hasUnsavedChanges,
    lastSavedAt,
    isSubmitting = false,
    submissionUnconfirmed = false,
    isSessionEnded = false,
    isOnline = true,
  } = params;

  if (isSessionEnded) {
    return 'ended';
  }

  if (submissionUnconfirmed || status === 'error') {
    return 'unconfirmed';
  }

  if (status === 'offline' || !isOnline) {
    return 'offline';
  }

  if (status === 'conflict') {
    return 'reconciling';
  }

  if (status === 'saving' || isSubmitting) {
    return 'saving';
  }

  if (status === 'saved' && !hasUnsavedChanges && lastSavedAt !== null) {
    return 'saved';
  }

  // If there are unsaved local changes or idle state before first confirmed save
  if (hasUnsavedChanges || status === 'idle' || lastSavedAt === null) {
    return 'unsaved';
  }

  return 'unsaved';
}

/**
 * Formats ISO timestamp to HH:MM:SS format safely without throwing on invalid input.
 */
export function formatSavedTimestamp(isoString: string | null): string {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export interface AutosaveIndicatorProps {
  /** Autosave lifecycle status from useAutosave hook. */
  status: AutosaveStatus;
  /** True if local uncommitted drafts or queued edits exist. */
  hasUnsavedChanges: boolean;
  /** Authoritative server timestamp of last confirmed save. */
  lastSavedAt: string | null;
  /** True if session submission is actively in flight. */
  isSubmitting?: boolean;
  /** True if submission or save response was uncertain due to network dropout. */
  submissionUnconfirmed?: boolean;
  /** True if session is completed, expired, or submitted. */
  isSessionEnded?: boolean;
  /** Browser navigator.onLine connectivity state (defaults to true). */
  isOnline?: boolean;
  /** Optional error message details to surface in tooltip or accessibility copy. */
  errorMessage?: string | null;
}

export const AutosaveIndicator: React.FC<AutosaveIndicatorProps> = ({
  status,
  hasUnsavedChanges,
  lastSavedAt,
  isSubmitting = false,
  submissionUnconfirmed = false,
  isSessionEnded = false,
  isOnline = true,
  errorMessage,
}) => {
  const visualState = resolveAutosaveIndicatorState({
    status,
    hasUnsavedChanges,
    lastSavedAt,
    isSubmitting,
    submissionUnconfirmed,
    isSessionEnded,
    isOnline,
  });

  const formattedTime = formatSavedTimestamp(lastSavedAt);

  const renderContent = () => {
    switch (visualState) {
      case 'saved':
        return (
          <>
            <svg
              className="exam-indicator__icon"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                clipRule="evenodd"
              />
            </svg>
            <span className="exam-indicator__text">
              Saved {formattedTime && <span className="exam-indicator__timestamp">({formattedTime})</span>}
            </span>
          </>
        );

      case 'saving':
        return (
          <>
            <svg
              className="exam-indicator__icon exam-indicator__spinner"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
                className="opacity-25"
              />
              <path
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span className="exam-indicator__text">Saving…</span>
          </>
        );

      case 'unsaved':
        return (
          <>
            <svg
              className="exam-indicator__icon"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="4" />
            </svg>
            <span className="exam-indicator__text">Unsaved Changes</span>
          </>
        );

      case 'offline':
        return (
          <>
            <svg
              className="exam-indicator__icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
              <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
              <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
              <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
              <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
              <line x1="12" y1="20" x2="12.01" y2="20" />
            </svg>
            <span className="exam-indicator__text">Offline — changes saved locally</span>
          </>
        );

      case 'reconciling':
        return (
          <>
            <svg
              className="exam-indicator__icon exam-indicator__spinner"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span className="exam-indicator__text">Reconciling with server…</span>
          </>
        );

      case 'unconfirmed':
        return (
          <>
            <svg
              className="exam-indicator__icon"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                clipRule="evenodd"
              />
            </svg>
            <span className="exam-indicator__text">
              {errorMessage || 'Save unconfirmed — checking server…'}
            </span>
          </>
        );

      case 'ended':
        return (
          <>
            <svg
              className="exam-indicator__icon"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
                clipRule="evenodd"
              />
            </svg>
            <span className="exam-indicator__text">Session ended</span>
          </>
        );
    }
  };

  return (
    <div
      className="exam-indicator"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className={`exam-indicator__pill exam-indicator__pill--${visualState}`}>
        {renderContent()}
      </div>
    </div>
  );
};

