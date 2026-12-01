/**
 * Cloudinary REST API integration for Question Bank images and diagrams.
 * Uses zero third-party SDK dependencies (native Node.js crypto and fetch).
 *
 * Enforces:
 * - Image lifecycle protection (never deletes images referenced by any QuestionBankItem or Exam Question)
 * - Strict SVG rejection (only PNG, JPEG, WebP, and GIF supported)
 * - 5MB file-size limit enforcement
 * - Fail-safe Cloudinary destroy handling (never crashes transactions or updates)
 */

import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../../config/env';
import { AppError, unprocessable } from '../../middleware/errorHandler';
import { QuestionBankItem } from './questionBank.model';
import { Question } from '../exams/question.model';
import type { QuestionImageDto } from '@exam-system/shared';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export interface UploadImageInput {
  dataUri: string;
  filename?: string | undefined;
  altText?: string | undefined;
}

export interface ImageReferenceCheckResult {
  isReferenced: boolean;
  questionBankCount: number;
  examQuestionCount: number;
  totalReferences: number;
}

export interface DestroyImageOptions {
  excludeQuestionBankItemIds?: (string | mongoose.Types.ObjectId)[];
  excludeQuestionIds?: (string | mongoose.Types.ObjectId)[];
}

export interface DestroyImageResult {
  deleted: boolean;
  skippedReason?: string;
  referenceCount?: number;
}

/**
 * Returns whether Cloudinary is configured with all required environment variables.
 */
export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
    env.CLOUDINARY_API_KEY &&
    env.CLOUDINARY_API_SECRET
  );
}

/**
 * Validates the image data URI format, MIME type, and size limit.
 * Strictly rejects SVG formats to prevent XSS/injection vulnerabilities.
 */
export function validateImageDataUri(
  dataUri: string,
  filename?: string,
): { mimeType: string; sizeBytes: number; base64Content: string } {
  if (!dataUri || typeof dataUri !== 'string') {
    throw unprocessable('Image data is required');
  }

  // Reject SVG by filename extension upfront if provided
  if (filename && filename.toLowerCase().endsWith('.svg')) {
    throw unprocessable(
      'SVG format is not supported for security reasons. Please upload PNG, JPEG, WebP, or GIF.',
    );
  }

  // Parse data URI format: data:<mime-type>;base64,<data> without backtracking regex
  if (!dataUri.startsWith('data:')) {
    throw unprocessable(
      'Invalid image format. Expected a base64-encoded Data URI (data:<mime-type>;base64,...).',
    );
  }

  const base64Marker = ';base64,';
  const markerIndex = dataUri.indexOf(base64Marker);
  if (markerIndex === -1) {
    throw unprocessable(
      'Invalid image format. Expected a base64-encoded Data URI (data:<mime-type>;base64,...).',
    );
  }

  const mimeType = dataUri.slice(5, markerIndex).toLowerCase().trim();
  const base64Content = dataUri.slice(markerIndex + base64Marker.length).trim();

  if (!mimeType || !base64Content) {
    throw unprocessable(
      'Invalid image format. Expected a base64-encoded Data URI (data:<mime-type>;base64,...).',
    );
  }

  // Explicit SVG check
  if (mimeType === 'image/svg+xml' || mimeType.includes('svg')) {
    throw unprocessable(
      'SVG format is not supported for security reasons. Please upload PNG, JPEG, WebP, or GIF.',
    );
  }

  // Allowed MIME check
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw unprocessable(
      `Unsupported image format (${mimeType}). Allowed formats are PNG, JPEG, WebP, and GIF.`,
    );
  }

  // Calculate byte size accurately from base64 content
  const sizeBytes = Buffer.byteLength(base64Content, 'base64');
  if (sizeBytes > MAX_IMAGE_SIZE_BYTES) {
    throw unprocessable(
      `Image size (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB) exceeds the maximum allowed size of 5 MB.`,
    );
  }

  return { mimeType, sizeBytes, base64Content };
}

/**
 * Uploads an image to Cloudinary via official HTTPS REST API.
 */
export async function uploadImageToCloudinary(
  input: UploadImageInput,
): Promise<QuestionImageDto> {
  const { sizeBytes, mimeType } = validateImageDataUri(input.dataUri, input.filename);

  if (!isCloudinaryConfigured()) {
    throw new AppError(
      503,
      'SERVICE_UNAVAILABLE',
      'Cloudinary image storage is not configured on this server.',
    );
  }

  const folder = 'exam-system/question-bank';
  const timestamp = Math.floor(Date.now() / 1000).toString();

  // Cloudinary signature formula: alphabetical query params (excluding file/cloud_name/api_key) + api_secret -> SHA-1
  const stringToSign = `folder=${folder}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
  const signature = crypto.createHash('sha1').update(stringToSign).digest('hex');

  const formData = new FormData();
  formData.append('file', input.dataUri);
  formData.append('api_key', env.CLOUDINARY_API_KEY!);
  formData.append('timestamp', timestamp);
  formData.append('folder', folder);
  formData.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`;

  let response: globalThis.Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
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
    original_filename?: string;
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

  const result: QuestionImageDto = {
    url: data.secure_url,
    publicId: data.public_id,
    filename: input.filename || data.original_filename || 'question-image',
    format: data.format || mimeType.replace('image/', ''),
    sizeBytes: data.bytes ?? sizeBytes,
    width: data.width,
    height: data.height,
    altText: input.altText?.trim() || undefined,
  };

  return result;
}

/**
 * Checks if a Cloudinary asset (identified by publicId) is currently referenced
 * in any QuestionBankItem or Exam Question document.
 *
 * Optional exclusions allow ignoring the item currently being modified or deleted.
 */
export async function checkImageReferences(
  publicId: string,
  options?: DestroyImageOptions,
): Promise<ImageReferenceCheckResult> {
  if (!publicId || typeof publicId !== 'string') {
    return {
      isReferenced: false,
      questionBankCount: 0,
      examQuestionCount: 0,
      totalReferences: 0,
    };
  }

  const qbFilter: Record<string, unknown> = { 'image.publicId': publicId };
  if (options?.excludeQuestionBankItemIds && options.excludeQuestionBankItemIds.length > 0) {
    const validIds = options.excludeQuestionBankItemIds.filter((id) =>
      mongoose.isValidObjectId(id),
    );
    if (validIds.length > 0) {
      qbFilter._id = { $nin: validIds.map((id) => new mongoose.Types.ObjectId(id.toString())) };
    }
  }

  const examQuestionFilter: Record<string, unknown> = { 'image.publicId': publicId };
  if (options?.excludeQuestionIds && options.excludeQuestionIds.length > 0) {
    const validIds = options.excludeQuestionIds.filter((id) => mongoose.isValidObjectId(id));
    if (validIds.length > 0) {
      examQuestionFilter._id = {
        $nin: validIds.map((id) => new mongoose.Types.ObjectId(id.toString())),
      };
    }
  }

  const [questionBankCount, examQuestionCount] = await Promise.all([
    QuestionBankItem.countDocuments(qbFilter),
    Question.countDocuments(examQuestionFilter),
  ]);

  const totalReferences = questionBankCount + examQuestionCount;

  return {
    isReferenced: totalReferences > 0,
    questionBankCount,
    examQuestionCount,
    totalReferences,
  };
}

/**
 * Destroys a Cloudinary asset ONLY if it is not referenced by any other QuestionBankItem
 * or Exam Question.
 *
 * Failure-handling:
 * - If still referenced: skips deletion and returns skippedReason (preserves images in use).
 * - If Cloudinary API fails or is not configured: logs warning and returns without throwing,
 *   ensuring database operations and OCC concurrency controls are never aborted by Cloudinary errors.
 */
export async function destroyCloudinaryImage(
  publicId: string,
  options?: DestroyImageOptions,
): Promise<DestroyImageResult> {
  if (!publicId || typeof publicId !== 'string') {
    return { deleted: false, skippedReason: 'missing_public_id' };
  }

  // 1. Mandatory image lifecycle check: verify references across all question items and exams
  const refCheck = await checkImageReferences(publicId, options);
  if (refCheck.isReferenced) {
    return {
      deleted: false,
      skippedReason: 'referenced_by_other_questions',
      referenceCount: refCheck.totalReferences,
    };
  }

  // 2. If Cloudinary is not configured, skip safely
  if (!isCloudinaryConfigured()) {
    console.warn(
      `[Cloudinary] Cannot destroy image "${publicId}": Cloudinary credentials are not configured.`,
    );
    return { deleted: false, skippedReason: 'cloudinary_not_configured' };
  }

  // 3. Invoke Cloudinary destroy REST API
  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const stringToSign = `public_id=${publicId}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
    const signature = crypto.createHash('sha1').update(stringToSign).digest('hex');

    const formData = new FormData();
    formData.append('public_id', publicId);
    formData.append('api_key', env.CLOUDINARY_API_KEY!);
    formData.append('timestamp', timestamp);
    formData.append('signature', signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/destroy`;
    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
    });

    const result = (await response.json()) as {
      result?: string;
      error?: { message?: string };
    };

    if (!response.ok || (result.result !== 'ok' && result.result !== 'not found')) {
      console.warn(
        `[Cloudinary] Destroy call for "${publicId}" returned non-ok result:`,
        result,
      );
      return {
        deleted: false,
        skippedReason: result.error?.message || `cloudinary_result_${result.result}`,
      };
    }

    return { deleted: true };
  } catch (error) {
    // Failure handling: never crash callers or transactions on destruction failure
    console.error(`[Cloudinary] Error destroying image "${publicId}":`, error);
    return {
      deleted: false,
      skippedReason: error instanceof Error ? error.message : 'unknown_network_error',
    };
  }
}

/**
 * Cleans up an unreferenced orphaned image asset.
 */
export async function cleanupOrphanedImage(publicId: string): Promise<DestroyImageResult> {
  return destroyCloudinaryImage(publicId);
}
