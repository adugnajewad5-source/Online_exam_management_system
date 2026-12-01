import React, { useEffect, useRef, useState } from 'react';
import { ProfilePhotoControl } from './ProfilePhotoControl';

export interface ProfilePhotoModalProps {
  isOpen: boolean;
  onClose: () => void;
  restoreFocusRef?: { readonly current: FocusableElementLike | null } | undefined;
}

export interface FocusableElementLike {
  focus: () => void;
  hasAttribute?: (name: string) => boolean;
  getAttribute?: (name: string) => string | null;
  tabIndex?: number;
  disabled?: boolean;
  isConnected?: boolean;
}

export interface DialogContainerLike {
  contains(node: unknown): boolean;
  focus(): void;
  querySelectorAll(selector: string): ArrayLike<FocusableElementLike>;
}

export const FOCUSABLE_DIALOG_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function getFocusableDialogElements(
  container: DialogContainerLike,
): FocusableElementLike[] {
  const raw = Array.from(container.querySelectorAll(FOCUSABLE_DIALOG_SELECTOR));
  return raw.filter((el) => {
    if (el.disabled) return false;
    if (typeof el.hasAttribute === 'function' && el.hasAttribute('disabled')) return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.tabIndex === -1) return false;
    return typeof el.focus === 'function';
  });
}

export function focusDialogEntry(container: DialogContainerLike | null): void {
  if (!container) return;
  const focusables = getFocusableDialogElements(container);
  if (focusables.length > 0) {
    focusables[0]!.focus();
  } else {
    container.focus();
  }
}

export function restorePreviousFocus(
  previousEl: FocusableElementLike | null,
  preferredTarget?: FocusableElementLike | null,
): void {
  const target =
    preferredTarget && preferredTarget.isConnected !== false ? preferredTarget : previousEl;
  if (!target) return;
  if (target.isConnected === false) return;
  if (typeof target.focus === 'function') {
    target.focus();
  }
}

export function handleDialogKeyDown(
  event: { key: string; shiftKey?: boolean; preventDefault: () => void },
  options: {
    isBusy: boolean;
    dialogEl: DialogContainerLike | null;
    activeElement: unknown;
    onClose: () => void;
  },
): void {
  if (event.key === 'Escape') {
    if (!options.isBusy) {
      event.preventDefault();
      options.onClose();
    }
    return;
  }

  if (event.key === 'Tab' && options.dialogEl) {
    const focusables = getFocusableDialogElements(options.dialogEl);
    if (focusables.length === 0) {
      event.preventDefault();
      options.dialogEl.focus();
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const isInside = options.dialogEl.contains(options.activeElement);

    if (event.shiftKey) {
      if (!isInside || options.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (!isInside || options.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}

/**
 * Accessible modal dialog wrapping `ProfilePhotoControl`.
 * Manages initial focus, Tab/Shift+Tab focus containment, Escape handling, and focus restoration.
 */
export function ProfilePhotoModal({
  isOpen,
  onClose,
  restoreFocusRef,
}: ProfilePhotoModalProps): React.JSX.Element | null {
  const [isBusy, setIsBusy] = useState(false);
  const [hasPendingPreview, setHasPendingPreview] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<FocusableElementLike | null>(null);
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const hasPendingRef = useRef(hasPendingPreview);
  hasPendingRef.current = hasPendingPreview;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const restoreFocusRefLatest = useRef(restoreFocusRef);
  restoreFocusRefLatest.current = restoreFocusRef;

  const attemptClose = () => {
    if (isBusyRef.current) return;
    if (hasPendingRef.current) {
      setShowDiscardConfirm(true);
      return;
    }
    setShowDiscardConfirm(false);
    onCloseRef.current();
  };

  useEffect(() => {
    if (!isOpen || !hasPendingPreview) {
      setShowDiscardConfirm(false);
    }
  }, [isOpen, hasPendingPreview]);

  // Move focus into dialog ONLY on open, and restore focus on close or unmount.
  // Keeping dependency strictly [isOpen] prevents rerenders/state updates from stealing focus.
  useEffect(() => {
    if (!isOpen) return;

    if (typeof document !== 'undefined') {
      const active = document.activeElement as FocusableElementLike | null;
      previousFocusRef.current =
        active && typeof active.focus === 'function' ? active : null;
    }

    focusDialogEntry(dialogRef.current);

    return () => {
      const toRestore = previousFocusRef.current;
      previousFocusRef.current = null;
      restorePreviousFocus(toRestore, restoreFocusRefLatest.current?.current);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      handleDialogKeyDown(event, {
        isBusy: isBusyRef.current,
        dialogEl: dialogRef.current,
        activeElement: typeof document !== 'undefined' ? document.activeElement : null,
        onClose: () => {
          if (hasPendingRef.current) {
            setShowDiscardConfirm(true);
            return;
          }
          onCloseRef.current();
        },
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-photo-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          attemptClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          width: '100%',
          maxWidth: '520px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid #e2e8f0',
          outline: 'none',
        }}
      >
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#f8fafc',
          }}
        >
          <div>
            <h2
              id="profile-photo-modal-title"
              style={{
                margin: 0,
                fontSize: '1.125rem',
                fontWeight: 600,
                color: '#0f172a',
              }}
            >
              Profile Photograph
            </h2>
            <p
              style={{
                margin: '0.25rem 0 0 0',
                fontSize: '0.8125rem',
                color: '#64748b',
              }}
            >
              Upload, preview, replace, or remove your account avatar.
            </p>
          </div>
          <button
            type="button"
            onClick={attemptClose}
            disabled={isBusy}
            aria-label="Close profile photo dialog"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: isBusy ? 'not-allowed' : 'pointer',
              fontSize: '1.25rem',
              color: '#94a3b8',
              padding: '0.25rem',
              borderRadius: '6px',
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: '1.5rem' }}>
          <ProfilePhotoControl
            onBusyChange={setIsBusy}
            onPendingChange={setHasPendingPreview}
          />

          {showDiscardConfirm && hasPendingPreview && (
            <div
              role="alertdialog"
              aria-labelledby="profile-photo-unsaved-title"
              aria-describedby="profile-photo-unsaved-desc"
              style={{
                marginTop: '1rem',
                padding: '0.875rem 1rem',
                borderRadius: '8px',
                border: '1px solid #f59e0b',
                background: '#fffbeb',
                color: '#78350f',
              }}
            >
              <strong
                id="profile-photo-unsaved-title"
                style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}
              >
                Unsaved photo preview
              </strong>
              <p
                id="profile-photo-unsaved-desc"
                style={{ margin: 0, fontSize: '0.8125rem', lineHeight: 1.45 }}
              >
                Your selected photo has not been uploaded or saved yet. Closing this dialog will
                discard the preview and keep your previous profile photo.
              </p>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '0.5rem',
                  marginTop: '0.75rem',
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowDiscardConfirm(false)}
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid #d97706',
                    background: '#ffffff',
                    color: '#92400e',
                    fontWeight: 600,
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                  }}
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDiscardConfirm(false);
                    onClose();
                  }}
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: '6px',
                    border: 'none',
                    background: '#b45309',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                  }}
                >
                  Discard Preview &amp; Close
                </button>
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              marginTop: '1.25rem',
            }}
          >
            <button
              type="button"
              onClick={attemptClose}
              disabled={isBusy}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#1e293b',
                fontWeight: 600,
                fontSize: '0.875rem',
                cursor: isBusy ? 'not-allowed' : 'pointer',
              }}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
