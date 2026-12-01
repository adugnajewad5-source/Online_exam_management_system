import React, { useState, useRef, useCallback } from 'react';
import type { ApiSuccess, QuestionImageDto } from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import './QuestionImageUploader.css';

export interface QuestionImageUploaderProps {
  courseId: string;
  image: QuestionImageDto | null | undefined;
  questionBankItemId?: string | undefined;
  onChange: (image: QuestionImageDto | null) => void;
  disabled?: boolean;
}

const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPTED_EXTENSIONS = '.png,.jpg,.jpeg,.webp,.gif';
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function QuestionImageUploader({
  courseId,
  image,
  questionBankItemId,
  onChange,
  disabled = false,
}: QuestionImageUploaderProps): React.JSX.Element {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleProcessFile = useCallback(
    (file: File) => {
      setUploadError(null);
      setUploadSuccess(null);

      // SVG Security Check: Strictly reject SVG
      const lowerName = file.name.toLowerCase();
      if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
        setUploadError(
          'SVG format is not supported for security reasons. Please select a PNG, JPEG, WebP, or GIF image.',
        );
        return;
      }

      // Check allowed MIME type
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        setUploadError(
          `Unsupported image format (${file.type || 'unknown'}). Allowed formats are PNG, JPEG, WebP, and GIF.`,
        );
        return;
      }

      // Check size limit (5MB)
      if (file.size > MAX_SIZE_BYTES) {
        setUploadError(
          `Image size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the maximum allowed limit of 5 MB.`,
        );
        return;
      }

      if (!courseId) {
        setUploadError('Please select a course before attaching an image.');
        return;
      }

      setIsUploading(true);

      const reader = new FileReader();
      reader.onerror = () => {
        setIsUploading(false);
        setUploadError('Failed to read the selected image file. Please try again.');
      };

      reader.onload = async () => {
        try {
          const dataUri = reader.result as string;
          const { data } = await apiClient.post<ApiSuccess<{ image: QuestionImageDto }>>(
            '/question-bank/upload-image',
            {
              courseId,
              dataUri,
              filename: file.name,
              altText: image?.altText || undefined,
            },
          );

          onChange(data.data.image);
          setUploadSuccess('Image uploaded and attached successfully.');
        } catch (err: unknown) {
          const apiErr = err as {
            response?: { data?: { error?: { message?: string }; message?: string } };
            message?: string;
          };
          const errMsg =
            apiErr.response?.data?.error?.message ||
            apiErr.response?.data?.message ||
            apiErr.message ||
            'Failed to upload image to server.';
          setUploadError(errMsg);
        } finally {
          setIsUploading(false);
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        }
      };

      reader.readAsDataURL(file);
    },
    [courseId, image?.altText, onChange],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleProcessFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled && !isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleProcessFile(file);
    }
  };

  const handleAltTextChange = (newAlt: string) => {
    if (!image) return;
    onChange({
      ...image,
      altText: newAlt,
    });
  };

  const handleRemove = async () => {
    setUploadError(null);
    setUploadSuccess(null);

    if (image?.publicId && questionBankItemId) {
      setIsDeleting(true);
      try {
        await apiClient.post('/question-bank/delete-image', {
          questionBankItemId,
          publicId: image.publicId,
        });
        setUploadSuccess('Image removed.');
      } catch (err: unknown) {
        console.warn('Backend image delete notification failed, clearing local state:', err);
      } finally {
        setIsDeleting(false);
      }
    }

    onChange(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="qb-image-uploader" role="region" aria-label="Question Diagram or Image">
      <div className="qb-image-uploader__header">
        <span className="qb-image-uploader__title">
          <span>Question Image / Diagram</span>
          <span className="qb-image-uploader__badge">Optional</span>
        </span>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_EXTENSIONS}
        onChange={handleFileChange}
        style={{ display: 'none' }}
        data-testid="qb-image-file-input"
        disabled={disabled || isUploading || isDeleting}
      />

      {isUploading ? (
        <div className="qb-image-uploader__loading" role="status">
          <div className="qb-image-uploader__spinner" />
          <span>Uploading and validating image with Cloudinary…</span>
        </div>
      ) : image && image.url ? (
        /* Image Preview View */
        <div className="qb-image-uploader__preview-card">
          <div className="qb-image-uploader__preview-body">
            <div className="qb-image-uploader__thumbnail-wrap">
              <img
                src={image.url}
                alt={image.altText || image.filename || 'Question diagram preview'}
                className="qb-image-uploader__thumbnail"
                data-testid="qb-image-preview"
              />
            </div>

            <div className="qb-image-uploader__details">
              <div className="qb-image-uploader__filename">{image.filename || 'question-image'}</div>
              <div className="qb-image-uploader__meta">
                {image.format && (
                  <span className="qb-image-uploader__meta-item">
                    Format: {image.format.toUpperCase()}
                  </span>
                )}
                {image.sizeBytes && (
                  <span className="qb-image-uploader__meta-item">
                    Size: {formatFileSize(image.sizeBytes)}
                  </span>
                )}
                {image.width && image.height && (
                  <span className="qb-image-uploader__meta-item">
                    Dimensions: {image.width} × {image.height}px
                  </span>
                )}
              </div>

              <div className="qb-image-uploader__alt-group">
                <label
                  htmlFor="qb-image-alt-input"
                  className="qb-image-uploader__alt-label"
                >
                  Accessibility Alt Text / Diagram Caption
                </label>
                <input
                  id="qb-image-alt-input"
                  type="text"
                  className="qb-image-uploader__alt-input"
                  placeholder="Describe diagram content for students and screen readers…"
                  value={image.altText ?? ''}
                  onChange={(e) => handleAltTextChange(e.target.value)}
                  disabled={disabled || isDeleting}
                  maxLength={500}
                />
              </div>
            </div>
          </div>

          <div className="qb-image-uploader__actions">
            <button
              type="button"
              className="qb-image-uploader__btn qb-image-uploader__btn--replace"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || isDeleting}
            >
              Replace Image
            </button>
            <button
              type="button"
              className="qb-image-uploader__btn qb-image-uploader__btn--remove"
              onClick={handleRemove}
              disabled={disabled || isDeleting}
              data-testid="qb-image-remove-btn"
            >
              {isDeleting ? 'Removing…' : 'Remove Image'}
            </button>
          </div>
        </div>
      ) : (
        /* Empty Upload Dropzone */
        <div
          className={`qb-image-uploader__dropzone ${
            isDragging ? 'qb-image-uploader__dropzone--active' : ''
          } ${disabled ? 'qb-image-uploader__dropzone--disabled' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (!disabled && !isUploading) {
              fileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={disabled ? -1 : 0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          data-testid="qb-image-dropzone"
        >
          <div className="qb-image-uploader__icon" aria-hidden="true">
            📷
          </div>
          <div className="qb-image-uploader__label">
            Click to upload diagram or drag and drop image here
          </div>
          <div className="qb-image-uploader__hint">
            PNG, JPEG, WebP, GIF up to 5MB (SVG is strictly rejected for security)
          </div>
          <button
            type="button"
            className="qb-image-uploader__btn-select"
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            Select Image File
          </button>
        </div>
      )}

      {uploadError && (
        <div className="qb-image-uploader__alert qb-image-uploader__alert--error" role="alert">
          {uploadError}
        </div>
      )}

      {uploadSuccess && (
        <div className="qb-image-uploader__alert qb-image-uploader__alert--success" role="status">
          {uploadSuccess}
        </div>
      )}
    </div>
  );
}
