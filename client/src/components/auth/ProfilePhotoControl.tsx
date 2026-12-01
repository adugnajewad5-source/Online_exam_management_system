import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ProfilePhotoDto } from '@exam-system/shared';
import { useAuthStore } from '../../store/authStore';
import {
  PROFILE_PHOTO_ACCEPT,
  deleteProfilePhoto,
  extractProfilePhotoError,
  formatProfilePhotoBytes,
  readFileAsDataUri,
  syncAuthUserProfilePhoto,
  uploadProfilePhoto,
  validateProfilePhotoFile,
} from '../../lib/profilePhotoApi';
import { UserAvatar } from './UserAvatar';
import './ProfilePhotoControl.css';

export interface ProfilePhotoControlProps {
  userId?: string | undefined;
  userName?: string | undefined;
  fallbackInitial?: string | undefined;
  currentPhoto?: ProfilePhotoDto | undefined;
  onSuccess?: (photo: ProfilePhotoDto | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
  onPendingChange?: (hasPending: boolean) => void;
}

export interface PendingSelection {
  file: File;
  previewUrl: string;
  objectUrlCreated: boolean;
  dataUri: string;
}

export interface AsyncLifecycleContext {
  isMountedRef: { current: boolean };
  activeUserIdRef: { current: string | undefined };
  operationSeqRef: { current: number };
  activeObjectUrlRef: { current: string | null };
  createObjectUrl: (file: File) => string;
  revokeObjectUrl: (url: string) => void;
}

function defaultCreateObjectUrl(file: File): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(file);
  }
  throw new Error('URL.createObjectURL unavailable');
}

function defaultRevokeObjectUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function revokeManagedObjectUrl(ctx: Pick<AsyncLifecycleContext, 'activeObjectUrlRef' | 'revokeObjectUrl'>): void {
  const url = ctx.activeObjectUrlRef.current;
  if (!url) return;
  ctx.activeObjectUrlRef.current = null;
  ctx.revokeObjectUrl(url);
}

export function isOperationStillCurrent(
  ctx: Pick<AsyncLifecycleContext, 'isMountedRef' | 'activeUserIdRef' | 'operationSeqRef'>,
  startedUserId: string | undefined,
  startedSeq: number,
): boolean {
  return (
    ctx.isMountedRef.current &&
    ctx.activeUserIdRef.current === startedUserId &&
    ctx.operationSeqRef.current === startedSeq
  );
}

export async function runProfilePhotoFileSelection(params: {
  file: File;
  startedUserId: string | undefined;
  ctx: AsyncLifecycleContext;
  readDataUri?: (file: File) => Promise<string>;
  setIsReadingFile: (v: boolean) => void;
  setPending: (p: PendingSelection | null) => void;
  setErrorMessage: (m: string | null) => void;
  setSuccessMessage: (m: string | null) => void;
  resetFileInput: () => void;
}): Promise<void> {
  const {
    file,
    startedUserId,
    ctx,
    readDataUri = readFileAsDataUri,
    setIsReadingFile,
    setPending,
    setErrorMessage,
    setSuccessMessage,
    resetFileInput,
  } = params;

  setErrorMessage(null);
  setSuccessMessage(null);

  const validation = validateProfilePhotoFile(file);
  if (!validation.valid) {
    setErrorMessage(validation.error ?? 'Selected image file is not valid.');
    resetFileInput();
    return;
  }

  const startedSeq = ++ctx.operationSeqRef.current;
  setIsReadingFile(true);

  try {
    const dataUri = await readDataUri(file);

    // Abort cleanly if unmounted, account switched, or superseded before object URL creation
    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }

    let previewUrl = dataUri;
    let objectUrlCreated = false;

    try {
      const created = ctx.createObjectUrl(file);
      // Guard even if environment or concurrent state transitioned synchronously
      if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
        ctx.revokeObjectUrl(created);
        return;
      }
      previewUrl = created;
      objectUrlCreated = true;
    } catch {
      previewUrl = dataUri;
      objectUrlCreated = false;
    }

    // Revoke any previous preview object URL exactly once before storing the replacement
    revokeManagedObjectUrl(ctx);
    if (objectUrlCreated) {
      ctx.activeObjectUrlRef.current = previewUrl;
    }

    setPending({
      file,
      previewUrl,
      objectUrlCreated,
      dataUri,
    });
  } catch (readErr: unknown) {
    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }
    setErrorMessage(extractProfilePhotoError(readErr, 'Failed to load selected image preview.'));
    resetFileInput();
  } finally {
    if (isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      setIsReadingFile(false);
    }
  }
}

export async function runProfilePhotoUpload(params: {
  pending: PendingSelection;
  startedUserId: string | undefined;
  ctx: AsyncLifecycleContext;
  uploadFn?: typeof uploadProfilePhoto;
  syncFn?: typeof syncAuthUserProfilePhoto;
  setIsUploading: (v: boolean) => void;
  setUploadProgress: (pct: number) => void;
  setErrorMessage: (m: string | null) => void;
  setSuccessMessage: (m: string | null) => void;
  setUploadFailed?: (v: boolean) => void;
  clearPendingSelection: () => void;
  onSuccess?: (photo: ProfilePhotoDto | undefined) => void;
}): Promise<void> {
  const {
    pending,
    startedUserId,
    ctx,
    uploadFn = uploadProfilePhoto,
    syncFn = syncAuthUserProfilePhoto,
    setIsUploading,
    setUploadProgress,
    setErrorMessage,
    setSuccessMessage,
    setUploadFailed,
    clearPendingSelection,
    onSuccess,
  } = params;

  const startedSeq = ++ctx.operationSeqRef.current;
  setErrorMessage(null);
  setSuccessMessage(null);
  setUploadFailed?.(false);
  setIsUploading(true);
  setUploadProgress(15);

  try {
    const uploadedPhoto = await uploadFn(
      {
        dataUri: pending.dataUri,
        filename: pending.file.name,
      },
      {
        onProgress: (pct) => {
          if (isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
            setUploadProgress(Math.max(15, pct));
          }
        },
      },
    );

    if (
      !uploadedPhoto ||
      typeof uploadedPhoto.url !== 'string' ||
      !/^https?:\/\//i.test(uploadedPhoto.url.trim())
    ) {
      throw new Error('Server did not return a saved photo URL. Your profile photo was not saved.');
    }

    // Sync global store/cache safely (syncFn itself rejects if active account != startedUserId)
    syncFn(startedUserId, uploadedPhoto);

    // Prevent UI state updates or callbacks if unmounted or account switched during upload
    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }

    setUploadProgress(100);
    setUploadFailed?.(false);
    clearPendingSelection();
    setSuccessMessage('Profile photo updated successfully.');
    onSuccess?.(uploadedPhoto);
  } catch (err: unknown) {
    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }
    setUploadFailed?.(true);
    setErrorMessage(
      extractProfilePhotoError(
        err,
        'Failed to upload profile photo. Your photo has not been saved.',
      ),
    );
  } finally {
    if (isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      setIsUploading(false);
      setUploadProgress(0);
    }
  }
}

export async function runProfilePhotoRemoval(params: {
  startedUserId: string | undefined;
  ctx: AsyncLifecycleContext;
  deleteFn?: typeof deleteProfilePhoto;
  syncFn?: typeof syncAuthUserProfilePhoto;
  setIsRemoving: (v: boolean) => void;
  setErrorMessage: (m: string | null) => void;
  setSuccessMessage: (m: string | null) => void;
  clearPendingSelection: () => void;
  onSuccess?: (photo: ProfilePhotoDto | undefined) => void;
}): Promise<void> {
  const {
    startedUserId,
    ctx,
    deleteFn = deleteProfilePhoto,
    syncFn = syncAuthUserProfilePhoto,
    setIsRemoving,
    setErrorMessage,
    setSuccessMessage,
    clearPendingSelection,
    onSuccess,
  } = params;

  const startedSeq = ++ctx.operationSeqRef.current;
  setErrorMessage(null);
  setSuccessMessage(null);
  setIsRemoving(true);

  try {
    await deleteFn();

    // Sync global store/cache safely (syncFn rejects if active account changed)
    syncFn(startedUserId, undefined);

    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }

    clearPendingSelection();
    setSuccessMessage('Profile photo removed.');
    onSuccess?.(undefined);
  } catch (err: unknown) {
    if (!isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      return;
    }
    setErrorMessage(extractProfilePhotoError(err, 'Failed to remove profile photo.'));
  } finally {
    if (isOperationStillCurrent(ctx, startedUserId, startedSeq)) {
      setIsRemoving(false);
    }
  }
}

/**
 * Reusable self-service profile photograph control.
 * Supports desktop & mobile selection, strict client pre-validation,
 * local preview before upload, explicit upload confirmation, replacement, and removal.
 */
export function ProfilePhotoControl({
  userId,
  userName,
  fallbackInitial = 'U',
  currentPhoto,
  onSuccess,
  onBusyChange,
  onPendingChange,
}: ProfilePhotoControlProps): React.JSX.Element {
  const authUser = useAuthStore((s) => s.user);
  const effectiveUserId = userId ?? authUser?.id;
  const effectiveName = userName ?? authUser?.name;
  const effectivePhoto = currentPhoto !== undefined ? currentPhoto : authUser?.profilePhoto;

  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isMountedRef = useRef(true);
  const activeUserIdRef = useRef(effectiveUserId);
  activeUserIdRef.current = effectiveUserId;
  const operationSeqRef = useRef(0);
  const activeObjectUrlRef = useRef<string | null>(null);

  const lifecycleCtxRef = useRef<AsyncLifecycleContext>({
    isMountedRef,
    activeUserIdRef,
    operationSeqRef,
    activeObjectUrlRef,
    createObjectUrl: defaultCreateObjectUrl,
    revokeObjectUrl: defaultRevokeObjectUrl,
  });

  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isBusy = isReadingFile || isUploading || isRemoving;

  useEffect(() => {
    onBusyChange?.(isBusy);
  }, [isBusy, onBusyChange]);

  useEffect(() => {
    onPendingChange?.(Boolean(pending));
  }, [pending, onPendingChange]);

  // Ensure unmount invalidates in-flight UI updates and revokes any active object URL exactly once
  useEffect(() => {
    isMountedRef.current = true;
    const ctx = lifecycleCtxRef.current;
    return () => {
      isMountedRef.current = false;
      ctx.operationSeqRef.current += 1;
      revokeManagedObjectUrl(ctx);
    };
  }, []);

  // Reset component state and invalidate pending async operations on account switch
  useEffect(() => {
    const ctx = lifecycleCtxRef.current;
    ctx.operationSeqRef.current += 1;
    revokeManagedObjectUrl(ctx);
    setPending(null);
    setIsReadingFile(false);
    setIsUploading(false);
    setIsRemoving(false);
    setUploadFailed(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    setUploadProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [effectiveUserId]);

  const resetFileInput = useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const clearPendingSelection = useCallback(() => {
    revokeManagedObjectUrl(lifecycleCtxRef.current);
    setPending(null);
    setUploadFailed(false);
    resetFileInput();
  }, [resetFileInput]);

  const handleCancelSelection = useCallback(() => {
    lifecycleCtxRef.current.operationSeqRef.current += 1;
    clearPendingSelection();
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [clearPendingSelection]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadFailed(false);
    await runProfilePhotoFileSelection({
      file,
      startedUserId: effectiveUserId,
      ctx: lifecycleCtxRef.current,
      setIsReadingFile,
      setPending,
      setErrorMessage,
      setSuccessMessage,
      resetFileInput,
    });
  };

  const handleConfirmUpload = async () => {
    if (!pending || isBusy) return;

    await runProfilePhotoUpload({
      pending,
      startedUserId: effectiveUserId,
      ctx: lifecycleCtxRef.current,
      setIsUploading,
      setUploadProgress,
      setErrorMessage,
      setSuccessMessage,
      setUploadFailed,
      clearPendingSelection,
      onSuccess,
    });
  };

  const handleRemove = async () => {
    if (!effectivePhoto || isBusy) return;

    setUploadFailed(false);
    await runProfilePhotoRemoval({
      startedUserId: effectiveUserId,
      ctx: lifecycleCtxRef.current,
      setIsRemoving,
      setErrorMessage,
      setSuccessMessage,
      clearPendingSelection,
      onSuccess,
    });
  };

  const displayedPhotoUrl = pending ? pending.previewUrl : effectivePhoto?.url;
  const uploadButtonLabel = isUploading
    ? 'Uploading…'
    : uploadFailed
      ? 'Retry Upload'
      : effectivePhoto
        ? 'Save Replacement'
        : 'Upload Photo';

  return (
    <div className="profile-photo-control" role="region" aria-label="Profile photograph management">
      <div className="profile-photo-control__body">
        <div className="profile-photo-control__preview-col">
          <UserAvatar
            photoUrl={displayedPhotoUrl}
            name={effectiveName}
            fallbackInitial={fallbackInitial}
            size="xl"
          />
          {pending && (
            <span className="profile-photo-control__preview-badge">
              {uploadFailed ? 'Upload Failed — Not Saved' : 'Preview — Not Saved'}
            </span>
          )}
        </div>

        <div className="profile-photo-control__info-col">
          <h4 className="profile-photo-control__title">Profile Photograph</h4>
          <p className="profile-photo-control__hint">
            Upload a clear PNG, JPEG, or WebP image (up to 5 MB). SVG files are not permitted.
          </p>

          {pending ? (
            <div className="profile-photo-control__meta">
              <span className="profile-photo-control__meta-chip">
                Selected: {pending.file.name}
              </span>
              <span className="profile-photo-control__meta-chip">
                {formatProfilePhotoBytes(pending.file.size)}
              </span>
            </div>
          ) : effectivePhoto ? (
            <div className="profile-photo-control__meta">
              {effectivePhoto.format && (
                <span className="profile-photo-control__meta-chip">
                  {effectivePhoto.format.toUpperCase()}
                </span>
              )}
              {effectivePhoto.width && effectivePhoto.height && (
                <span className="profile-photo-control__meta-chip">
                  {effectivePhoto.width} × {effectivePhoto.height}px
                </span>
              )}
              {effectivePhoto.sizeBytes && (
                <span className="profile-photo-control__meta-chip">
                  {formatProfilePhotoBytes(effectivePhoto.sizeBytes)}
                </span>
              )}
            </div>
          ) : null}

          <input
            id={inputId}
            ref={fileInputRef}
            type="file"
            accept={PROFILE_PHOTO_ACCEPT}
            onChange={(e) => void handleFileChange(e)}
            disabled={isBusy}
            tabIndex={-1}
            aria-hidden="true"
            className="profile-photo-control__sr-input"
          />

          <div className="profile-photo-control__actions">
            {pending ? (
              <>
                <button
                  type="button"
                  className="profile-photo-control__btn profile-photo-control__btn--primary"
                  onClick={() => void handleConfirmUpload()}
                  disabled={isBusy}
                >
                  {uploadButtonLabel}
                </button>
                <button
                  type="button"
                  className="profile-photo-control__btn profile-photo-control__btn--secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                >
                  Choose Another
                </button>
                <button
                  type="button"
                  className="profile-photo-control__btn profile-photo-control__btn--secondary"
                  onClick={handleCancelSelection}
                  disabled={isBusy}
                >
                  {uploadFailed ? 'Discard Preview' : 'Cancel'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="profile-photo-control__btn profile-photo-control__btn--primary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                >
                  {isReadingFile
                    ? 'Preparing Preview…'
                    : effectivePhoto
                      ? 'Replace Photo'
                      : 'Choose Photo'}
                </button>

                {effectivePhoto && (
                  <button
                    type="button"
                    className="profile-photo-control__btn profile-photo-control__btn--danger"
                    onClick={() => void handleRemove()}
                    disabled={isBusy}
                  >
                    {isRemoving ? 'Removing…' : 'Remove Photo'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {isUploading && (
        <div className="profile-photo-control__progress" role="status" aria-live="polite">
          <span className="profile-photo-control__progress-label">
            Uploading &amp; optimizing photograph… {uploadProgress}%
          </span>
          <div
            className="profile-photo-control__progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadProgress}
          >
            <div
              className="profile-photo-control__progress-fill"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {pending && !isUploading && !uploadFailed && (
        <div
          className="profile-photo-control__alert profile-photo-control__alert--warning"
          role="status"
          style={{
            marginTop: '0.75rem',
            padding: '0.625rem 0.75rem',
            borderRadius: '8px',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '0.8125rem',
          }}
        >
          Preview only — your photo has not been saved yet. Select{' '}
          <strong>{effectivePhoto ? 'Save Replacement' : 'Upload Photo'}</strong> to save it to
          your account.
        </div>
      )}

      {errorMessage && (
        <div
          className="profile-photo-control__alert profile-photo-control__alert--error"
          role="alert"
          style={{
            marginTop: '0.75rem',
            padding: '0.625rem 0.75rem',
            borderRadius: '8px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.8125rem',
          }}
        >
          {uploadFailed ? (
            <>
              <strong>Upload failed — your photo was not saved.</strong> {errorMessage}{' '}
              <span>Use Retry Upload to try again or Discard Preview to revert.</span>
            </>
          ) : (
            errorMessage
          )}
        </div>
      )}

      {successMessage && (
        <div className="profile-photo-control__alert profile-photo-control__alert--success" role="status">
          {successMessage}
        </div>
      )}
    </div>
  );
}
