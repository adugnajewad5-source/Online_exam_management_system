/**
 * Hardened Profile Photo Service.
 * Manages secure self-service profile photo uploads, replacements, and removals.
 *
 * Security & Concurrency Guarantees:
 * - Genuine pixel decoding, dimension/decompression-bomb limits, metadata stripping,
 *   and <= 1024x1024 normalization via `sharp` (`imageProcessing.service.ts`).
 * - Optimistic Concurrency Control (`profilePhotoVersion`) + atomic `findOneAndUpdate`
 *   preventing stale document writes, race conditions, and orphaned assets.
 * - Durable MongoDB-backed Cloudinary cleanup (`cloudinaryCleanup.service.ts`) with
 *   active-reference checks before destroy and bounded exponential-backoff retries.
 */

import crypto from 'crypto';
import { UserStatus, type ProfilePhotoDto, type UploadProfilePhotoDto } from '@exam-system/shared';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, conflict, notFound, unauthorized, unprocessable } from '../../middleware/errorHandler';
import { User, type UserDocument, type UserProfilePhoto } from '../auth/user.model';
import {
  ALLOWED_PROFILE_PHOTO_MIME_TYPES,
  MAX_PROFILE_PHOTO_SIZE_BYTES,
  decodeAndPrecheckDataUri,
  validateAndNormalizeProfilePhoto,
} from './imageProcessing.service';
import { CloudinaryCleanupReason } from './cloudinaryCleanup.model';
import {
  destroyCloudinaryAsset,
  isCloudinaryConfigured,
  scheduleAndAttemptAssetCleanup,
} from './cloudinaryCleanup.service';

export {
  ALLOWED_PROFILE_PHOTO_MIME_TYPES,
  MAX_PROFILE_PHOTO_SIZE_BYTES,
  decodeAndPrecheckDataUri,
  validateAndNormalizeProfilePhoto,
  destroyCloudinaryAsset,
  isCloudinaryConfigured,
};

const ALLOWED_CLOUDINARY_FORMATS = new Set(['png', 'jpg', 'jpeg', 'webp']);

/**
 * Validates, decodes, normalizes (via `sharp`), and uploads a profile photo to Cloudinary
 * under a user-segregated folder with a server-generated unique asset name.
 */
export async function uploadProfilePhotoToCloudinary(
  userId: string,
  input: UploadProfilePhotoDto,
): Promise<UserProfilePhoto> {
  // 1. Genuine pixel decode, decompression-bomb guard, metadata strip & 1024x1024 resize
  const processed = await validateAndNormalizeProfilePhoto(input.dataUri, input.filename);

  if (!isCloudinaryConfigured()) {
    throw new AppError(
      503,
      'SERVICE_UNAVAILABLE',
      'Cloudinary image storage is not configured on this server.',
    );
  }

  const folder = `exam-system/profile-photos/${userId}`;
  const assetName = crypto.randomUUID();
  const timestamp = Math.floor(Date.now() / 1000).toString();

  // Alphabetical signature params: folder, public_id, timestamp
  const stringToSign = `folder=${folder}&public_id=${assetName}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
  const signature = crypto.createHash('sha1').update(stringToSign).digest('hex');

  const formData = new FormData();
  formData.append('file', processed.normalizedDataUri);
  formData.append('api_key', env.CLOUDINARY_API_KEY!);
  formData.append('folder', folder);
  formData.append('public_id', assetName);
  formData.append('timestamp', timestamp);
  formData.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`;

  let response: globalThis.Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(15000),
    });
  } catch (networkError) {
    throw new AppError(
      502,
      'BAD_GATEWAY',
      `Failed to connect to Cloudinary storage service: ${
        networkError instanceof Error ? networkError.message : 'Unknown network error'
      }`,
    );
  }

  let data: {
    secure_url?: string;
    url?: string;
    public_id?: string;
    format?: string;
    bytes?: number;
    width?: number;
    height?: number;
    error?: { message?: string };
  };

  try {
    data = (await response.json()) as typeof data;
  } catch {
    throw new AppError(
      502,
      'BAD_GATEWAY',
      'Received invalid response payload from Cloudinary storage service.',
    );
  }

  if (!response.ok || !data.secure_url || !data.public_id) {
    const errorMsg = data?.error?.message || `Cloudinary upload failed with status ${response.status}`;
    throw new AppError(400, 'CLOUDINARY_UPLOAD_FAILED', errorMsg);
  }

  // Secondary defense: verify Cloudinary did not classify the stored asset as SVG or unsafe format
  const returnedFormat = (data.format || processed.format).toLowerCase();
  if (!ALLOWED_CLOUDINARY_FORMATS.has(returnedFormat)) {
    await scheduleAndAttemptAssetCleanup({
      publicId: data.public_id,
      userId,
      reason: CloudinaryCleanupReason.DB_ROLLBACK,
    });
    throw unprocessable(
      `Unsupported image format returned by storage provider (${returnedFormat}).`,
    );
  }

  return {
    url: data.secure_url,
    publicId: data.public_id,
    format: returnedFormat,
    sizeBytes: data.bytes ?? processed.sizeBytes,
    width: data.width ?? processed.width,
    height: data.height ?? processed.height,
    uploadedAt: new Date(),
  };
}

/**
 * Handles the complete profile photo upload/replacement lifecycle with Optimistic Concurrency Control:
 * 1. Reads current `profilePhotoVersion` and verifies active user status.
 * 2. Validates, decodes, resizes, and uploads the normalized image to Cloudinary.
 * 3. Atomically updates MongoDB conditional on `profilePhotoVersion`.
 *    - On concurrent modification (null return): durably cleans up the superseded new upload and throws 409 Conflict.
 *    - On database write error: durably cleans up the newly uploaded asset (rollback) and rethrows.
 * 4. On success: durably cleans up the displaced previous asset returned atomically by `findOneAndUpdate`.
 */
export async function updateUserProfilePhoto(
  userId: string,
  input: UploadProfilePhotoDto,
): Promise<ProfilePhotoDto> {
  const existingUser = await User.findById(userId)
    .select('_id status profilePhotoVersion')
    .lean();

  if (!existingUser) {
    throw notFound('User account not found');
  }
  if (existingUser.status !== UserStatus.ACTIVE) {
    throw unauthorized('User account is not active');
  }

  const expectedVersion = existingUser.profilePhotoVersion ?? 0;

  // 1. Validate, normalize (sharp), and upload new photo to Cloudinary
  const newPhoto = await uploadProfilePhotoToCloudinary(userId, input);

  // 2. Atomic conditional update using OCC on profilePhotoVersion
  const versionFilter =
    expectedVersion === 0
      ? { $or: [{ profilePhotoVersion: 0 }, { profilePhotoVersion: { $exists: false } }] }
      : { profilePhotoVersion: expectedVersion };

  let previousUser: UserDocument | null;
  try {
    previousUser = await User.findOneAndUpdate(
      {
        _id: userId,
        status: UserStatus.ACTIVE,
        ...versionFilter,
      },
      {
        $set: { profilePhoto: newPhoto },
        $inc: { profilePhotoVersion: 1 },
      },
      { returnDocument: 'before' },
    );
  } catch (dbError) {
    logger.error('[ProfilePhoto] Database update failed; scheduling durable rollback cleanup', {
      userId,
      publicId: newPhoto.publicId,
    });
    await scheduleAndAttemptAssetCleanup({
      publicId: newPhoto.publicId,
      userId,
      reason: CloudinaryCleanupReason.DB_ROLLBACK,
    });
    throw dbError;
  }

  if (!previousUser) {
    // Concurrent upload or removal altered profilePhotoVersion while our upload was in flight
    logger.warn('[ProfilePhoto] Concurrent profile photo modification detected; cleaning up superseded asset', {
      userId,
      publicId: newPhoto.publicId,
      expectedVersion,
    });
    await scheduleAndAttemptAssetCleanup({
      publicId: newPhoto.publicId,
      userId,
      reason: CloudinaryCleanupReason.SUPERSEDED,
    });
    throw conflict(
      'Your profile photo was modified by another concurrent request. Please retry.',
    );
  }

  // 3. Durably clean up the exact asset displaced by this atomic write
  const displacedPublicId = previousUser.profilePhoto?.publicId;
  if (displacedPublicId && displacedPublicId !== newPhoto.publicId) {
    await scheduleAndAttemptAssetCleanup({
      publicId: displacedPublicId,
      userId,
      reason: CloudinaryCleanupReason.REPLACED,
    });
  }

  return {
    url: newPhoto.url,
    publicId: newPhoto.publicId,
    format: newPhoto.format,
    sizeBytes: newPhoto.sizeBytes,
    width: newPhoto.width,
    height: newPhoto.height,
    uploadedAt: newPhoto.uploadedAt.toISOString(),
  };
}

/**
 * Atomically removes the authenticated user's profile photo and durably schedules
 * cleanup of the displaced Cloudinary asset.
 */
export async function removeUserProfilePhoto(userId: string): Promise<boolean> {
  const previousUser = await User.findOneAndUpdate(
    {
      _id: userId,
      'profilePhoto.publicId': { $exists: true },
    },
    {
      $unset: { profilePhoto: 1 },
      $inc: { profilePhotoVersion: 1 },
    },
    { returnDocument: 'before' },
  );

  if (!previousUser) {
    const exists = await User.exists({ _id: userId });
    if (!exists) {
      throw notFound('User account not found');
    }
    return false;
  }

  const oldPublicId = previousUser.profilePhoto?.publicId;
  if (oldPublicId) {
    await scheduleAndAttemptAssetCleanup({
      publicId: oldPublicId,
      userId,
      reason: CloudinaryCleanupReason.REMOVED,
    });
  }

  return true;
}
