/**
 * Trusted Image Validation & Normalization Service.
 *
 * Uses `sharp` (libvips) for genuine pixel decoding, format verification,
 * decompression-bomb protection, EXIF orientation normalization, metadata stripping,
 * and bounding-box resizing prior to Cloudinary upload.
 */

import sharp from 'sharp';
import { AppError, unprocessable } from '../../middleware/errorHandler';

export const MAX_PROFILE_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB raw decoded limit
export const MAX_PROFILE_PHOTO_BASE64_CHARS =
  Math.ceil((MAX_PROFILE_PHOTO_SIZE_BYTES / 3) * 4) + 64;

export const MAX_INPUT_DIMENSION = 4096;
export const MAX_INPUT_PIXELS = MAX_INPUT_DIMENSION * MAX_INPUT_DIMENSION; // 16,777,216 pixels
export const NORMALIZED_AVATAR_MAX_DIMENSION = 1024;

export const ALLOWED_PROFILE_PHOTO_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const ALLOWED_DECODED_FORMATS = new Set(['png', 'jpeg', 'webp']);

const UNSAFE_EXTENSION_REGEX = /\.(svg|svgz|xml|html|htm|xhtml|js|exe|php)$/i;

export interface ProcessedProfilePhoto {
  normalizedDataUri: string;
  normalizedBuffer: Buffer;
  format: 'png' | 'jpeg' | 'webp';
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

/**
 * Verifies raw buffer magic bytes match PNG, JPEG, or WebP.
 * Checks binary signatures first so genuine JPEG/PNG containers with embedded XMP (`<?xml`)
 * metadata chunks are decoded and stripped by `sharp`, while non-image XML/SVG payloads
 * are explicitly rejected.
 */
function verifyImageMagicBytes(buffer: Buffer): 'png' | 'jpeg' | 'webp' {
  if (buffer.length < 12) {
    throw unprocessable('Invalid or truncated image payload.');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // Non-image signature: reject XML/SVG/HTML text prefixes anywhere in leading 4 KB
  const headText = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<') ||
    headText.includes('<svg') ||
    headText.includes('<?xml') ||
    headText.includes('<!doctype svg')
  ) {
    throw unprocessable(
      'SVG and XML formats are not supported for security reasons. Please upload PNG, JPEG, or WebP.',
    );
  }

  throw unprocessable(
    'Unrecognized or misleading image file signature. Only genuine PNG, JPEG, and WebP files are accepted.',
  );
}

/**
 * Parses Data URI envelope, validates size and base64 encoding, and returns raw decoded bytes.
 */
export function decodeAndPrecheckDataUri(
  dataUri: string,
  filename?: string,
): { declaredMimeType: string; rawBuffer: Buffer; detectedSignature: 'png' | 'jpeg' | 'webp' } {
  if (!dataUri || typeof dataUri !== 'string') {
    throw unprocessable('Profile photo image data is required.');
  }

  if (filename && UNSAFE_EXTENSION_REGEX.test(filename.trim())) {
    throw unprocessable(
      'SVG and active document file extensions are not supported. Please upload PNG, JPEG, or WebP.',
    );
  }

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

  const declaredMimeType = dataUri.slice(5, markerIndex).toLowerCase().trim();
  const base64Content = dataUri.slice(markerIndex + base64Marker.length).replace(/\s+/g, '');

  if (!declaredMimeType || !base64Content) {
    throw unprocessable(
      'Invalid image format. Expected a base64-encoded Data URI (data:<mime-type>;base64,...).',
    );
  }

  if (declaredMimeType === 'image/svg+xml' || declaredMimeType.includes('svg')) {
    throw unprocessable(
      'SVG format is not supported for security reasons. Please upload PNG, JPEG, or WebP.',
    );
  }

  if (!ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(declaredMimeType)) {
    throw unprocessable(
      `Unsupported image format (${declaredMimeType}). Allowed formats are PNG, JPEG, and WebP.`,
    );
  }

  if (base64Content.length > MAX_PROFILE_PHOTO_BASE64_CHARS) {
    throw unprocessable(
      'Profile photo payload exceeds the maximum allowed limit of 5 MB.',
    );
  }

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64Content) || base64Content.length % 4 !== 0) {
    throw unprocessable('Malformed base64 image payload.');
  }

  const rawBuffer = Buffer.from(base64Content, 'base64');
  if (rawBuffer.length === 0) {
    throw unprocessable('Empty image payload.');
  }

  if (rawBuffer.length > MAX_PROFILE_PHOTO_SIZE_BYTES) {
    throw unprocessable(
      `Profile photo size (${(rawBuffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds the maximum allowed limit of 5 MB.`,
    );
  }

  const detectedSignature = verifyImageMagicBytes(rawBuffer);

  return { declaredMimeType, rawBuffer, detectedSignature };
}

/**
 * Decodes, validates dimensions/pixels against decompression bombs,
 * strips metadata, auto-orients, resizes to max 1024x1024, and re-encodes
 * a clean normalized image buffer using `sharp`.
 */
export async function validateAndNormalizeProfilePhoto(
  dataUri: string,
  filename?: string,
): Promise<ProcessedProfilePhoto> {
  const { rawBuffer, detectedSignature } = decodeAndPrecheckDataUri(dataUri, filename);

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(rawBuffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('pixel limit')) {
      throw unprocessable(
        `Image pixel count exceeds the safety limit of ${MAX_INPUT_PIXELS.toLocaleString()} pixels.`,
      );
    }
    throw unprocessable(
      'Image could not be decoded. Please upload a valid, non-corrupted PNG, JPEG, or WebP image.',
    );
  }

  const actualFormat = metadata.format?.toLowerCase();
  if (!actualFormat || !ALLOWED_DECODED_FORMATS.has(actualFormat)) {
    throw unprocessable(
      `Unsupported or unsafe decoded image format (${actualFormat ?? 'unknown'}). Allowed formats are JPEG, PNG, and WebP.`,
    );
  }

  // Ensure magic signature matches decoded libvips format (prevents polyglot/header spoofing)
  if (actualFormat !== detectedSignature) {
    throw unprocessable(
      'Misleading image signature detected; file header does not match decoded image format.',
    );
  }

  if (
    typeof metadata.width !== 'number' ||
    typeof metadata.height !== 'number' ||
    metadata.width <= 0 ||
    metadata.height <= 0
  ) {
    throw unprocessable('Image dimensions are invalid or missing.');
  }

  if (metadata.width > MAX_INPUT_DIMENSION || metadata.height > MAX_INPUT_DIMENSION) {
    throw unprocessable(
      `Image dimensions (${metadata.width}x${metadata.height}) exceed the maximum allowed ${MAX_INPUT_DIMENSION}x${MAX_INPUT_DIMENSION} pixels.`,
    );
  }

  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) {
    throw unprocessable(
      `Image pixel count (${(metadata.width * metadata.height).toLocaleString()}) exceeds safety limits.`,
    );
  }

  if (metadata.pages && metadata.pages > 1) {
    throw unprocessable('Animated images are not permitted for profile photographs.');
  }

  try {
    // Full pixel decode + EXIF auto-orient + bounding-box resize + metadata strip + canonical re-encode
    let pipeline = sharp(rawBuffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({
        width: NORMALIZED_AVATAR_MAX_DIMENSION,
        height: NORMALIZED_AVATAR_MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      });

    let outputFormat: 'png' | 'jpeg' | 'webp';
    let outputMimeType: string;

    if (actualFormat === 'jpeg') {
      pipeline = pipeline.jpeg({ quality: 85, mozjpeg: true });
      outputFormat = 'jpeg';
      outputMimeType = 'image/jpeg';
    } else if (actualFormat === 'webp') {
      pipeline = pipeline.webp({ quality: 85 });
      outputFormat = 'webp';
      outputMimeType = 'image/webp';
    } else {
      pipeline = pipeline.png({ compressionLevel: 9 });
      outputFormat = 'png';
      outputMimeType = 'image/png';
    }

    const { data: normalizedBuffer, info } = await pipeline.toBuffer({
      resolveWithObject: true,
    });

    if (!normalizedBuffer || normalizedBuffer.length === 0 || info.width <= 0 || info.height <= 0) {
      throw unprocessable('Image processing produced an empty output.');
    }

    const normalizedDataUri = `data:${outputMimeType};base64,${normalizedBuffer.toString('base64')}`;

    return {
      normalizedDataUri,
      normalizedBuffer,
      format: outputFormat,
      mimeType: outputMimeType,
      sizeBytes: normalizedBuffer.length,
      width: info.width,
      height: info.height,
      originalWidth: metadata.width,
      originalHeight: metadata.height,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw unprocessable(
      'Malformed or truncated image content failed decoding. Please upload a valid PNG, JPEG, or WebP file.',
    );
  }
}
