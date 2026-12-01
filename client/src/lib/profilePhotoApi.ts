/**
 * Profile Photo Client API, Client-Side Pre-Validation, and State Sync Helpers.
 *
 * Uses the configured `apiClient` (`/api` with bearer interceptor and refresh retry).
 * Never transmits `userId` or Cloudinary secrets from the browser; account identity is
 * derived server-side from the authenticated session token.
 */
import axios from 'axios';
import type {
  ApiSuccess,
  ProfilePhotoDto,
  UploadProfilePhotoDto,
  UserProfileDto,
} from '@exam-system/shared';
import { apiClient } from './axios';
import { queryClient } from './queryClient';
import { useAuthStore } from '../store/authStore';

export const MAX_PROFILE_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_PROFILE_PHOTO_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const ALLOWED_EXTENSION_REGEX = /\.(png|jpe?g|webp)$/i;
const SVG_EXTENSION_REGEX = /\.svgz?$/i;

export const PROFILE_PHOTO_ACCEPT =
  'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates file type and size before reading into memory or previewing.
 * Server-side `sharp` decoding remains the authoritative security boundary.
 */
export function validateProfilePhotoFile(file: {
  name: string;
  type: string;
  size: number;
}): FileValidationResult {
  const lowerName = (file.name || '').trim().toLowerCase();
  const mimeType = (file.type || '').trim().toLowerCase();

  if (
    SVG_EXTENSION_REGEX.test(lowerName) ||
    mimeType === 'image/svg+xml' ||
    mimeType.includes('svg')
  ) {
    return {
      valid: false,
      error:
        'SVG images are not supported for security reasons. Please select a PNG, JPEG, or WebP photo.',
    };
  }

  if (mimeType) {
    if (!ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(mimeType)) {
      return {
        valid: false,
        error: `Unsupported image format (${mimeType}). Please select a PNG, JPEG, or WebP photo.`,
      };
    }
  } else if (!ALLOWED_EXTENSION_REGEX.test(lowerName)) {
    return {
      valid: false,
      error: 'Unsupported file type. Please select a PNG, JPEG, or WebP photo.',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'The selected image file appears to be empty.',
    };
  }

  if (file.size > MAX_PROFILE_PHOTO_SIZE_BYTES) {
    return {
      valid: false,
      error: `Image size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 5 MB maximum limit.`,
    };
  }

  return { valid: true };
}

/**
 * Reads a browser File into a base64 Data URI string.
 */
export function readFileAsDataUri(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => {
      reject(new Error('Could not read the selected image file. Please try again.'));
    };
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.startsWith('data:')) {
        reject(new Error('Invalid image file content.'));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Formats byte count for concise user display.
 */
export function formatProfilePhotoBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Extracts a safe, user-friendly message from Axios/API errors.
 */
export function extractProfilePhotoError(
  error: unknown,
  fallback = 'Could not update profile photo. Please try again.',
): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 413) {
      return 'Selected image exceeds the maximum upload payload limit (5 MB).';
    }
    const responseData = error.response?.data as
      | { error?: { message?: string }; message?: string }
      | undefined;
    const serverMessage = responseData?.error?.message || responseData?.message;
    if (typeof serverMessage === 'string' && serverMessage.trim().length > 0) {
      return serverMessage;
    }
    if (status === 401) {
      return 'Your session has expired. Please sign in again.';
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

/**
 * Uploads or replaces the authenticated user's profile photograph.
 */
export async function uploadProfilePhoto(
  input: UploadProfilePhotoDto,
  options?: { onProgress?: (percent: number) => void },
): Promise<ProfilePhotoDto> {
  const payload: UploadProfilePhotoDto = {
    dataUri: input.dataUri,
    ...(input.filename ? { filename: input.filename } : {}),
  };

  const { data } = await apiClient.post<ApiSuccess<{ profilePhoto: ProfilePhotoDto }>>(
    '/auth/profile-photo',
    payload,
    {
      onUploadProgress: (event) => {
        if (!options?.onProgress || !event.total) return;
        const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
        options.onProgress(pct);
      },
    },
  );

  return data.data.profilePhoto;
}

/**
 * Removes the authenticated user's current profile photograph.
 */
export async function deleteProfilePhoto(): Promise<{ removed: boolean }> {
  const { data } = await apiClient.delete<ApiSuccess<{ removed: boolean }>>(
    '/auth/profile-photo',
  );
  return data.data;
}

/**
 * Synchronizes Zustand auth state and TanStack Query `['auth', 'me', userId]` cache
 * after upload or removal, discarding stale updates if the active account changed.
 */
export function syncAuthUserProfilePhoto(
  expectedUserId: string | undefined,
  profilePhoto: ProfilePhotoDto | undefined,
): void {
  const currentUser = useAuthStore.getState().user;
  if (!expectedUserId || !currentUser || currentUser.id !== expectedUserId) {
    return;
  }

  const updated = useAuthStore.getState().updateProfilePhoto(profilePhoto, expectedUserId);
  if (!updated) {
    return;
  }

  queryClient.setQueryData<UserProfileDto | undefined>(
    ['auth', 'me', expectedUserId],
    (existing) => {
      if (!existing || existing.id !== expectedUserId) return existing;
      if (profilePhoto) {
        return { ...existing, profilePhoto };
      }
      const next = { ...existing };
      delete next.profilePhoto;
      return next;
    },
  );

  void queryClient.invalidateQueries({ queryKey: ['auth', 'me', expectedUserId] });
}
