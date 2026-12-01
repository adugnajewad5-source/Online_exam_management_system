import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import type { ProfilePhotoDto } from '@exam-system/shared';
import {
  ProfilePhotoControl,
  revokeManagedObjectUrl,
  runProfilePhotoFileSelection,
  runProfilePhotoRemoval,
  runProfilePhotoUpload,
  type AsyncLifecycleContext,
  type PendingSelection,
} from '../ProfilePhotoControl';
import { ProfilePhotoModal } from '../ProfilePhotoModal';
import { useAuthStore } from '../../../store/authStore';

const existingPhoto: ProfilePhotoDto = {
  url: 'https://res.cloudinary.com/demo/image/upload/v1/profile.jpg',
  publicId: 'exam-system/profile-photos/u1/abc',
  format: 'jpg',
  sizeBytes: 42_000,
  width: 640,
  height: 640,
  uploadedAt: '2026-12-01T12:00:00.000Z',
};

function createTestLifecycleCtx(initialUserId = 'u1'): AsyncLifecycleContext & {
  createdUrls: string[];
  revokedUrls: string[];
} {
  let urlCounter = 0;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];

  return {
    isMountedRef: { current: true },
    activeUserIdRef: { current: initialUserId },
    operationSeqRef: { current: 0 },
    activeObjectUrlRef: { current: null },
    createdUrls,
    revokedUrls,
    createObjectUrl: () => {
      urlCounter += 1;
      const url = `blob:test-preview-${urlCounter}`;
      createdUrls.push(url);
      return url;
    },
    revokeObjectUrl: (url: string) => {
      revokedUrls.push(url);
    },
  };
}

function makeFakeFile(name = 'avatar.png', type = 'image/png', size = 1024): File {
  return { name, type, size } as unknown as File;
}

describe('ProfilePhotoControl — rendering, accessibility & async lifecycle', () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
  });

  it('renders empty state with Choose Photo button and excludes hidden file input from tab order', () => {
    const html = ReactDOMServer.renderToString(
      <ProfilePhotoControl userId="u1" userName="Jane Doe" />,
    );

    expect(html).toContain('Profile Photograph');
    expect(html).toContain('Choose Photo');
    expect(html).not.toContain('Remove Photo');
    expect(html).toContain('accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-hidden="true"');
  });

  it('renders Replace Photo and Remove Photo controls when a profile photo exists', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <ProfilePhotoControl
        userId="u1"
        userName="Jane Doe"
        currentPhoto={existingPhoto}
      />,
    );
    const html = rawHtml.replace(/<!--.*?-->/g, '');

    expect(html).toContain(existingPhoto.url);
    expect(html).toContain('Replace Photo');
    expect(html).toContain('Remove Photo');
    expect(html).toContain('JPG');
    expect(html).toContain('640 × 640px');
    expect(html).toContain('41.0 KB');
  });

  it('renders ProfilePhotoModal with ProfilePhotoControl when open', () => {
    const openHtml = ReactDOMServer.renderToString(
      <ProfilePhotoModal isOpen onClose={vi.fn()} />,
    );
    expect(openHtml).toContain('Choose Photo');
    expect(openHtml).toContain('Done');
  });

  it('revokes object URLs exactly once on replacement, cancellation, and unmount', async () => {
    const ctx = createTestLifecycleCtx('u1');
    const setPending = vi.fn();

    // First selection creates blob:test-preview-1
    await runProfilePhotoFileSelection({
      file: makeFakeFile('first.png'),
      startedUserId: 'u1',
      ctx,
      readDataUri: async () => 'data:image/png;base64,FIRST',
      setIsReadingFile: vi.fn(),
      setPending,
      setErrorMessage: vi.fn(),
      setSuccessMessage: vi.fn(),
      resetFileInput: vi.fn(),
    });
    expect(ctx.createdUrls).toEqual(['blob:test-preview-1']);
    expect(ctx.revokedUrls).toEqual([]);
    expect(ctx.activeObjectUrlRef.current).toBe('blob:test-preview-1');

    // Replacing selection revokes first URL exactly once and stores second
    await runProfilePhotoFileSelection({
      file: makeFakeFile('second.png'),
      startedUserId: 'u1',
      ctx,
      readDataUri: async () => 'data:image/png;base64,SECOND',
      setIsReadingFile: vi.fn(),
      setPending,
      setErrorMessage: vi.fn(),
      setSuccessMessage: vi.fn(),
      resetFileInput: vi.fn(),
    });
    expect(ctx.createdUrls).toEqual(['blob:test-preview-1', 'blob:test-preview-2']);
    expect(ctx.revokedUrls).toEqual(['blob:test-preview-1']);

    // Cancellation / unmount revokes second URL exactly once; second call is a no-op
    revokeManagedObjectUrl(ctx);
    revokeManagedObjectUrl(ctx);
    expect(ctx.revokedUrls).toEqual(['blob:test-preview-1', 'blob:test-preview-2']);
  });

  it('ignores late file-read completion after unmount or account switch without leaking UI updates or object URLs', async () => {
    // 1. Unmount mid-read
    const unmountCtx = createTestLifecycleCtx('u1');
    const setPendingUnmount = vi.fn();
    let resolveRead1!: (v: string) => void;
    const readPromise1 = runProfilePhotoFileSelection({
      file: makeFakeFile('slow.png'),
      startedUserId: 'u1',
      ctx: unmountCtx,
      readDataUri: () => new Promise<string>((r) => { resolveRead1 = r; }),
      setIsReadingFile: vi.fn(),
      setPending: setPendingUnmount,
      setErrorMessage: vi.fn(),
      setSuccessMessage: vi.fn(),
      resetFileInput: vi.fn(),
    });

    // Simulate unmount before read resolves
    unmountCtx.isMountedRef.current = false;
    resolveRead1('data:image/png;base64,LATE');
    await readPromise1;
    expect(unmountCtx.createdUrls).toEqual([]);
    expect(setPendingUnmount).not.toHaveBeenCalled();

    // 2. Account switch mid-read
    const switchCtx = createTestLifecycleCtx('u1');
    const setPendingSwitch = vi.fn();
    const setIsReadingSwitch = vi.fn();
    let resolveRead2!: (v: string) => void;
    const readPromise2 = runProfilePhotoFileSelection({
      file: makeFakeFile('switch.png'),
      startedUserId: 'u1',
      ctx: switchCtx,
      readDataUri: () => new Promise<string>((r) => { resolveRead2 = r; }),
      setIsReadingFile: setIsReadingSwitch,
      setPending: setPendingSwitch,
      setErrorMessage: vi.fn(),
      setSuccessMessage: vi.fn(),
      resetFileInput: vi.fn(),
    });

    // Account switches to u2 mid-read
    switchCtx.activeUserIdRef.current = 'u2';
    resolveRead2('data:image/png;base64,U1DATA');
    await readPromise2;
    expect(setPendingSwitch).not.toHaveBeenCalled();
    expect(switchCtx.createdUrls).toEqual([]);
    // Only the initial `true` call happened; stale `false` did NOT overwrite u2 state
    expect(setIsReadingSwitch).toHaveBeenCalledTimes(1);

    // 3. Immediate revocation if object URL was created just as component became inactive
    const raceCtx = createTestLifecycleCtx('u1');
    const origCreate = raceCtx.createObjectUrl;
    raceCtx.createObjectUrl = (f: File) => {
      const url = origCreate(f);
      raceCtx.isMountedRef.current = false; // Became unmounted right during creation
      return url;
    };
    const raceSetPending = vi.fn();
    await runProfilePhotoFileSelection({
      file: makeFakeFile('race.png'),
      startedUserId: 'u1',
      ctx: raceCtx,
      readDataUri: async () => 'data:image/png;base64,RACE',
      setIsReadingFile: vi.fn(),
      setPending: raceSetPending,
      setErrorMessage: vi.fn(),
      setSuccessMessage: vi.fn(),
      resetFileInput: vi.fn(),
    });
    expect(raceCtx.createdUrls).toEqual(['blob:test-preview-1']);
    expect(raceCtx.revokedUrls).toEqual(['blob:test-preview-1']);
    expect(raceSetPending).not.toHaveBeenCalled();
  });

  it('prevents stale upload and removal completions from mutating UI or invoking onSuccess after unmount or account switch', async () => {
    const pending: PendingSelection = {
      file: makeFakeFile('u1.png'),
      previewUrl: 'blob:test-preview-1',
      objectUrlCreated: true,
      dataUri: 'data:image/png;base64,AAA',
    };

    // Account switch during upload
    const ctxUpload = createTestLifecycleCtx('u1');
    let resolveUpload!: (photo: ProfilePhotoDto) => void;
    const setSuccessUpload = vi.fn();
    const onSuccessUpload = vi.fn();
    const clearPendingUpload = vi.fn();
    const syncSpy = vi.fn();

    const uploadPromise = runProfilePhotoUpload({
      pending,
      startedUserId: 'u1',
      ctx: ctxUpload,
      uploadFn: () => new Promise<ProfilePhotoDto>((r) => { resolveUpload = r; }),
      syncFn: syncSpy,
      setIsUploading: vi.fn(),
      setUploadProgress: vi.fn(),
      setErrorMessage: vi.fn(),
      setSuccessMessage: setSuccessUpload,
      clearPendingSelection: clearPendingUpload,
      onSuccess: onSuccessUpload,
    });

    ctxUpload.activeUserIdRef.current = 'u2';
    resolveUpload(existingPhoto);
    await uploadPromise;

    expect(syncSpy).toHaveBeenCalledWith('u1', existingPhoto);
    expect(clearPendingUpload).not.toHaveBeenCalled();
    // Only initial `setSuccessMessage(null)` ran; post-switch success message was skipped
    expect(setSuccessUpload).toHaveBeenCalledTimes(1);
    expect(setSuccessUpload).toHaveBeenCalledWith(null);
    expect(onSuccessUpload).not.toHaveBeenCalled();

    // Unmount during removal
    const ctxRemove = createTestLifecycleCtx('u1');
    let resolveRemove!: (v: { removed: boolean }) => void;
    const setSuccessRemove = vi.fn();
    const onSuccessRemove = vi.fn();
    const setIsRemoving = vi.fn();
    const syncRemoveSpy = vi.fn();

    const removePromise = runProfilePhotoRemoval({
      startedUserId: 'u1',
      ctx: ctxRemove,
      deleteFn: () => new Promise<{ removed: boolean }>((r) => { resolveRemove = r; }),
      syncFn: syncRemoveSpy,
      setIsRemoving,
      setErrorMessage: vi.fn(),
      setSuccessMessage: setSuccessRemove,
      clearPendingSelection: vi.fn(),
      onSuccess: onSuccessRemove,
    });

    ctxRemove.isMountedRef.current = false;
    resolveRemove({ removed: true });
    await removePromise;

    expect(syncRemoveSpy).toHaveBeenCalledWith('u1', undefined);
    // Only initial `setSuccessMessage(null)` ran; post-unmount success message was skipped
    expect(setSuccessRemove).toHaveBeenCalledTimes(1);
    expect(setSuccessRemove).toHaveBeenCalledWith(null);
    expect(onSuccessRemove).not.toHaveBeenCalled();
    // Only initial `setIsRemoving(true)` ran; post-unmount `setIsRemoving(false)` was skipped
    expect(setIsRemoving).toHaveBeenCalledTimes(1);
    expect(setIsRemoving).toHaveBeenCalledWith(true);
  });
});
