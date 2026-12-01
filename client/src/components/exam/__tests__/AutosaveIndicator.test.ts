import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  resolveAutosaveIndicatorState,
  formatSavedTimestamp,
  AutosaveIndicator,
  type AutosaveIndicatorProps,
} from '../AutosaveIndicator';

describe('AutosaveIndicator utilities', () => {
  describe('resolveAutosaveIndicatorState', () => {
    it('returns "ended" when session is concluded regardless of other flags', () => {
      const state = resolveAutosaveIndicatorState({
        status: 'saved',
        hasUnsavedChanges: false,
        lastSavedAt: '2026-11-04T10:00:00.000Z',
        isSessionEnded: true,
      });
      expect(state).toBe('ended');
    });

    it('returns "unconfirmed" when submissionUnconfirmed is true or status is error', () => {
      expect(
        resolveAutosaveIndicatorState({
          status: 'saved',
          hasUnsavedChanges: false,
          lastSavedAt: '2026-11-04T10:00:00.000Z',
          submissionUnconfirmed: true,
        }),
      ).toBe('unconfirmed');

      expect(
        resolveAutosaveIndicatorState({
          status: 'error',
          hasUnsavedChanges: false,
          lastSavedAt: null,
        }),
      ).toBe('unconfirmed');
    });

    it('returns "offline" when network is disconnected or status is offline', () => {
      expect(
        resolveAutosaveIndicatorState({
          status: 'saved',
          hasUnsavedChanges: true,
          lastSavedAt: '2026-11-04T10:00:00.000Z',
          isOnline: false,
        }),
      ).toBe('offline');

      expect(
        resolveAutosaveIndicatorState({
          status: 'offline',
          hasUnsavedChanges: true,
          lastSavedAt: null,
          isOnline: true,
        }),
      ).toBe('offline');
    });

    it('returns "reconciling" when status is conflict', () => {
      expect(
        resolveAutosaveIndicatorState({
          status: 'conflict',
          hasUnsavedChanges: false,
          lastSavedAt: '2026-11-04T10:00:00.000Z',
        }),
      ).toBe('reconciling');
    });

    it('returns "saving" when status is saving or isSubmitting is true', () => {
      expect(
        resolveAutosaveIndicatorState({
          status: 'saving',
          hasUnsavedChanges: false,
          lastSavedAt: null,
        }),
      ).toBe('saving');

      expect(
        resolveAutosaveIndicatorState({
          status: 'saved',
          hasUnsavedChanges: false,
          lastSavedAt: '2026-11-04T10:00:00.000Z',
          isSubmitting: true,
        }),
      ).toBe('saving');
    });

    it('NEVER reports "saved" before server confirmation (lastSavedAt is null)', () => {
      const state = resolveAutosaveIndicatorState({
        status: 'saved',
        hasUnsavedChanges: false,
        lastSavedAt: null, // No confirmed timestamp
      });
      expect(state).not.toBe('saved');
      expect(state).toBe('unsaved');
    });

    it('returns "saved" only after server confirmation and when no unsaved changes exist', () => {
      const state = resolveAutosaveIndicatorState({
        status: 'saved',
        hasUnsavedChanges: false,
        lastSavedAt: '2026-11-04T10:00:00.000Z',
      });
      expect(state).toBe('saved');
    });

    it('returns "unsaved" if local changes exist even if previous save succeeded', () => {
      const state = resolveAutosaveIndicatorState({
        status: 'saved',
        hasUnsavedChanges: true, // student typed a new character
        lastSavedAt: '2026-11-04T10:00:00.000Z',
      });
      expect(state).toBe('unsaved');
    });

    it('returns "unsaved" on initial idle state before first edit', () => {
      const state = resolveAutosaveIndicatorState({
        status: 'idle',
        hasUnsavedChanges: false,
        lastSavedAt: null,
      });
      expect(state).toBe('unsaved');
    });
  });

  describe('formatSavedTimestamp', () => {
    it('returns empty string for null or undefined', () => {
      expect(formatSavedTimestamp(null)).toBe('');
    });

    it('formats valid ISO string to HH:MM:SS', () => {
      const timeStr = formatSavedTimestamp('2026-11-04T14:35:12.000Z');
      expect(timeStr).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    });

    it('handles malformed date string gracefully without throwing', () => {
      expect(formatSavedTimestamp('invalid-date-format')).toBe('');
    });
  });
});

describe('AutosaveIndicator Component SSR rendering', () => {
  const baseProps: AutosaveIndicatorProps = {
    status: 'saved',
    hasUnsavedChanges: false,
    lastSavedAt: '2026-11-04T12:00:00.000Z',
    isSubmitting: false,
    submissionUnconfirmed: false,
    isSessionEnded: false,
    isOnline: true,
  };

  it('renders "Saved" status with formatted timestamp and checkmark', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, baseProps),
    );

    expect(html).toContain('exam-indicator__pill--saved');
    expect(html).toContain('Saved');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });

  it('renders "Saving…" status with spinner when in-flight', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        status: 'saving',
      }),
    );

    expect(html).toContain('exam-indicator__pill--saving');
    expect(html).toContain('Saving…');
    expect(html).toContain('exam-indicator__spinner');
  });

  it('renders "Unsaved Changes" when drafts are pending', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        hasUnsavedChanges: true,
      }),
    );

    expect(html).toContain('exam-indicator__pill--unsaved');
    expect(html).toContain('Unsaved Changes');
  });

  it('renders "Offline" badge when disconnected', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        isOnline: false,
      }),
    );

    expect(html).toContain('exam-indicator__pill--offline');
    expect(html).toContain('Offline — changes saved locally');
  });

  it('renders "Reconciling with server…" during conflict recovery', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        status: 'conflict',
      }),
    );

    expect(html).toContain('exam-indicator__pill--reconciling');
    expect(html).toContain('Reconciling with server…');
  });

  it('renders "Save unconfirmed" on uncertain network error', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        submissionUnconfirmed: true,
        errorMessage: 'Connection dropped while submitting',
      }),
    );

    expect(html).toContain('exam-indicator__pill--unconfirmed');
    expect(html).toContain('Connection dropped while submitting');
  });

  it('renders "Session ended" when session is submitted or expired', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(AutosaveIndicator, {
        ...baseProps,
        isSessionEnded: true,
      }),
    );

    expect(html).toContain('exam-indicator__pill--ended');
    expect(html).toContain('Session ended');
  });
});

