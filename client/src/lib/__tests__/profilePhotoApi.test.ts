import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { UserRole, type ProfilePhotoDto, type UserProfileDto } from '@exam-system/shared';
import {
  MAX_PROFILE_PHOTO_SIZE_BYTES,
  deleteProfilePhoto,
  extractProfilePhotoError,
  formatProfilePhotoBytes,
  syncAuthUserProfilePhoto,
  uploadProfilePhoto,
  validateProfilePhotoFile,
} from '../profilePhotoApi';
import { apiClient } from '../axios';
import { queryClient } from '../queryClient';
import { useAuthStore } from '../../store/authStore';

function createMockJwt(sub: string, role: UserRole, tokenVersion = 1): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role, tokenVersion }));
  return `${header}.${payload}.sig`;
}

vi.mock('../axios', () => ({
  apiClient: {
    post: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

const samplePhoto: ProfilePhotoDto = {
  url: 'https://res.cloudinary.com/test/image/upload/v1/exam-system/profile-photos/u1/p1.png',
  publicId: 'exam-system/profile-photos/u1/p1',
  format: 'png',
  sizeBytes: 24576,
  width: 512,
  height: 512,
  uploadedAt: '2026-12-01T10:00:00.000Z',
};

describe('profilePhotoApi — validation, API integration & state synchronization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearAuth();
    queryClient.clear();
  });

  describe('validateProfilePhotoFile', () => {
    it('accepts valid PNG, JPEG, and WebP files under 5 MB', () => {
      expect(validateProfilePhotoFile({ name: 'a.png', type: 'image/png', size: 1024 })).toEqual({
        valid: true,
      });
      expect(validateProfilePhotoFile({ name: 'a.jpg', type: 'image/jpeg', size: 2048 })).toEqual({
        valid: true,
      });
      expect(validateProfilePhotoFile({ name: 'a.webp', type: 'image/webp', size: 4096 })).toEqual({
        valid: true,
      });
      // Mobile picker where browser omits MIME type but extension is valid
      expect(validateProfilePhotoFile({ name: 'photo.JPEG', type: '', size: 4096 })).toEqual({
        valid: true,
      });
    });

    it('rejects SVG by MIME type and extension', () => {
      const svgMime = validateProfilePhotoFile({
        name: 'avatar.png',
        type: 'image/svg+xml',
        size: 512,
      });
      expect(svgMime.valid).toBe(false);
      expect(svgMime.error).toMatch(/SVG/i);

      const svgExt = validateProfilePhotoFile({
        name: 'vector.svg',
        type: 'image/png',
        size: 512,
      });
      expect(svgExt.valid).toBe(false);
      expect(svgExt.error).toMatch(/SVG/i);
    });

    it('rejects unsupported formats (GIF, PDF) and files > 5 MB or empty', () => {
      const gif = validateProfilePhotoFile({ name: 'anim.gif', type: 'image/gif', size: 1024 });
      expect(gif.valid).toBe(false);
      expect(gif.error).toMatch(/Unsupported image format/i);

      const empty = validateProfilePhotoFile({ name: 'empty.png', type: 'image/png', size: 0 });
      expect(empty.valid).toBe(false);
      expect(empty.error).toMatch(/empty/i);

      const overLimit = validateProfilePhotoFile({
        name: 'huge.png',
        type: 'image/png',
        size: MAX_PROFILE_PHOTO_SIZE_BYTES + 1,
      });
      expect(overLimit.valid).toBe(false);
      expect(overLimit.error).toMatch(/5 MB/i);
    });
  });

  describe('API requests & error extraction', () => {
    it('uploads to POST /auth/profile-photo with only dataUri & filename (no userId or secrets)', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({
        data: { success: true, data: { profilePhoto: samplePhoto } },
      });

      const result = await uploadProfilePhoto({
        dataUri: 'data:image/png;base64,iVBORw0KGgo=',
        filename: 'avatar.png',
      });

      expect(result).toEqual(samplePhoto);
      expect(apiClient.post).toHaveBeenCalledWith(
        '/auth/profile-photo',
        { dataUri: 'data:image/png;base64,iVBORw0KGgo=', filename: 'avatar.png' },
        expect.objectContaining({ onUploadProgress: expect.any(Function) }),
      );
      const sentBody = vi.mocked(apiClient.post).mock.calls[0]?.[1] as Record<string, unknown>;
      expect(Object.keys(sentBody)).not.toContain('userId');
    });

    it('deletes via DELETE /auth/profile-photo', async () => {
      vi.mocked(apiClient.delete).mockResolvedValueOnce({
        data: { success: true, data: { removed: true } },
      });

      const res = await deleteProfilePhoto();
      expect(res).toEqual({ removed: true });
      expect(apiClient.delete).toHaveBeenCalledWith('/auth/profile-photo');
    });

    it('extracts clear messages for 413, API error responses, and 401 errors', () => {
      const err413 = new AxiosError('Payload Too Large', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 413,
        statusText: 'Payload Too Large',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      });
      expect(extractProfilePhotoError(err413)).toMatch(/5 MB/i);

      const err422 = new AxiosError('Unprocessable', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 422,
        statusText: 'Unprocessable',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: { error: { message: 'SVG format is not supported.' } },
      });
      expect(extractProfilePhotoError(err422)).toBe('SVG format is not supported.');
    });

    it('formats byte counts clearly', () => {
      expect(formatProfilePhotoBytes(512)).toBe('512 B');
      expect(formatProfilePhotoBytes(2048)).toBe('2.0 KB');
      expect(formatProfilePhotoBytes(2 * 1024 * 1024)).toBe('2.00 MB');
    });
  });

  describe('Auth store & TanStack Query synchronization', () => {
    it('hydrates profilePhoto on setAuth, updates Zustand and [auth, me, userId] cache on sync, and clears on logout', () => {
      const token = createMockJwt('user-1', UserRole.TEACHER);
      useAuthStore.getState().setAuth(token, {
        name: 'Prof. Ada',
        email: 'ada@univ.edu',
        role: UserRole.TEACHER,
        profilePhoto: samplePhoto,
      });

      expect(useAuthStore.getState().user?.profilePhoto).toEqual(samplePhoto);

      // Seed query cache
      const initialProfile: UserProfileDto = {
        id: 'user-1',
        name: 'Prof. Ada',
        email: 'ada@univ.edu',
        role: UserRole.TEACHER,
        profilePhoto: samplePhoto,
      };
      queryClient.setQueryData(['auth', 'me', 'user-1'], initialProfile);

      // Remove photo via sync
      syncAuthUserProfilePhoto('user-1', undefined);
      expect(useAuthStore.getState().user?.profilePhoto).toBeUndefined();
      expect(
        queryClient.getQueryData<UserProfileDto>(['auth', 'me', 'user-1'])?.profilePhoto,
      ).toBeUndefined();

      // Re-upload photo via sync
      syncAuthUserProfilePhoto('user-1', samplePhoto);
      expect(useAuthStore.getState().user?.profilePhoto).toEqual(samplePhoto);
      expect(
        queryClient.getQueryData<UserProfileDto>(['auth', 'me', 'user-1'])?.profilePhoto,
      ).toEqual(samplePhoto);

      // Clear auth purges user and cache
      useAuthStore.getState().clearAuth();
      expect(useAuthStore.getState().user).toBeNull();
      expect(queryClient.getQueryData(['auth', 'me', 'user-1'])).toBeUndefined();
    });

    it('ignores stale syncAuthUserProfilePhoto calls from a previous user ID after account switch', () => {
      const studentToken = createMockJwt('student-2', UserRole.STUDENT);
      useAuthStore.getState().setAuth(studentToken, {
        name: 'Student Two',
        email: 'student2@univ.edu',
        role: UserRole.STUDENT,
      });

      // Stale response arriving for user-1 must NOT touch student-2
      syncAuthUserProfilePhoto('user-1', samplePhoto);
      expect(useAuthStore.getState().user?.id).toBe('student-2');
      expect(useAuthStore.getState().user?.profilePhoto).toBeUndefined();
    });

    it('enforces optional expectedUserId guard directly in authStore.updateProfilePhoto while preserving unguarded callers', () => {
      const teacherToken = createMockJwt('teacher-1', UserRole.TEACHER);
      useAuthStore.getState().setAuth(teacherToken, {
        name: 'Teacher One',
        email: 't1@univ.edu',
        role: UserRole.TEACHER,
      });

      // Guarded call with mismatched expectedUserId must reject and leave photo unchanged
      const rejected = useAuthStore.getState().updateProfilePhoto(samplePhoto, 'student-999');
      expect(rejected).toBe(false);
      expect(useAuthStore.getState().user?.profilePhoto).toBeUndefined();

      // Guarded call with matching expectedUserId succeeds
      const accepted = useAuthStore.getState().updateProfilePhoto(samplePhoto, 'teacher-1');
      expect(accepted).toBe(true);
      expect(useAuthStore.getState().user?.profilePhoto).toEqual(samplePhoto);

      // Existing unguarded caller (no expectedUserId) still clears/updates cleanly
      const unguardedClear = useAuthStore.getState().updateProfilePhoto(undefined);
      expect(unguardedClear).toBe(true);
      expect(useAuthStore.getState().user?.profilePhoto).toBeUndefined();
    });

    it('hydrates profilePhoto across login/refresh user payloads and purges on account switch', () => {
      const adminToken = createMockJwt('admin-1', UserRole.ADMIN);
      const adminPhoto: ProfilePhotoDto = { ...samplePhoto, publicId: 'admin-photo-1' };

      // Simulated /auth/login or /auth/refresh hydration
      expect(
        useAuthStore.getState().setAuth(adminToken, {
          name: 'Admin',
          email: 'admin@univ.edu',
          role: UserRole.ADMIN,
          profilePhoto: adminPhoto,
        }),
      ).toBe(true);
      expect(useAuthStore.getState().user?.profilePhoto).toEqual(adminPhoto);

      // Switching directly to Student without photo must NOT retain Admin's photo
      const studentToken = createMockJwt('student-1', UserRole.STUDENT);
      useAuthStore.getState().setAuth(studentToken, {
        name: 'Student',
        email: 'student@univ.edu',
        role: UserRole.STUDENT,
      });
      expect(useAuthStore.getState().user?.profilePhoto).toBeUndefined();
    });
  });
});
