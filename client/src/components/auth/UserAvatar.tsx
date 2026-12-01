import React, { useEffect, useState } from 'react';

export type UserAvatarSize = 'sm' | 'md' | 'lg' | 'xl';
export type UserAvatarShape = 'rounded' | 'circle';

export interface UserAvatarProps {
  photoUrl?: string | null | undefined;
  name?: string | undefined;
  fallbackInitial?: string | undefined;
  size?: UserAvatarSize;
  shape?: UserAvatarShape;
  decorative?: boolean;
  className?: string;
}

const SIZE_MAP: Record<UserAvatarSize, { px: number; fontSize: string; radius: string }> = {
  sm: { px: 28, fontSize: '11px', radius: '8px' },
  md: { px: 36, fontSize: '13px', radius: '10px' },
  lg: { px: 64, fontSize: '22px', radius: '16px' },
  xl: { px: 88, fontSize: '28px', radius: '20px' },
};

/**
 * Derives 1-2 uppercase initials from a user's display name.
 */
export function getAvatarInitials(name?: string, fallbackInitial = 'U'): string {
  const trimmed = (name || '').trim();
  if (!trimmed) {
    return (fallbackInitial.trim().charAt(0) || 'U').toUpperCase();
  }
  const parts = trimmed.split(/\s+/);
  const first = parts[0];
  if (!first) {
    return (fallbackInitial.trim().charAt(0) || 'U').toUpperCase();
  }
  if (parts.length === 1) {
    return first.charAt(0).toUpperCase();
  }
  const last = parts[parts.length - 1];
  return `${first.charAt(0)}${last ? last.charAt(0) : ''}`.toUpperCase();
}

export function resolveAvatarDisplay(
  photoUrl: string | null | undefined,
  failedUrl: string | null,
): { normalizedUrl: string | null; showImage: boolean } {
  const normalizedUrl =
    typeof photoUrl === 'string' && photoUrl.trim().length > 0 ? photoUrl.trim() : null;
  const showImage = Boolean(normalizedUrl && failedUrl !== normalizedUrl);
  return { normalizedUrl, showImage };
}

/**
 * Reusable user avatar supporting Cloudinary HTTPS photographs, smooth initials fallback,
 * and automatic recovery to initials if an image URL fails to load.
 */
const MAX_AVATAR_RECOVERY_RETRIES = 2;

export function UserAvatar({
  photoUrl,
  name,
  fallbackInitial = 'U',
  size = 'md',
  shape = 'rounded',
  decorative = false,
  className = '',
}: UserAvatarProps): React.JSX.Element {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);

  const { normalizedUrl, showImage } = resolveAvatarDisplay(photoUrl, failedUrl);

  // Reset failure state whenever a new photo URL (or versioned URL) is provided.
  useEffect(() => {
    setFailedUrl(null);
    setRetryAttempt(0);
  }, [normalizedUrl]);

  // Allow a previously failed URL to recover when network connectivity returns or
  // after a short bounded backoff (e.g. transient CDN / network interruption).
  useEffect(() => {
    if (!normalizedUrl || failedUrl !== normalizedUrl || typeof window === 'undefined') {
      return;
    }

    const handleOnline = () => {
      setFailedUrl(null);
      setRetryAttempt(0);
    };
    window.addEventListener('online', handleOnline);

    let timerId: number | undefined;
    if (retryAttempt < MAX_AVATAR_RECOVERY_RETRIES) {
      const delayMs = 3000 * (retryAttempt + 1);
      timerId = window.setTimeout(() => {
        setRetryAttempt((attempt) => attempt + 1);
        setFailedUrl(null);
      }, delayMs);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [failedUrl, normalizedUrl, retryAttempt]);

  const dimensions = SIZE_MAP[size];
  const borderRadius = shape === 'circle' ? '9999px' : dimensions.radius;
  const initials = getAvatarInitials(name, fallbackInitial);
  const accessibleLabel = name ? `${name}'s profile photo` : 'User profile avatar';

  return (
    <span
      className={`user-avatar user-avatar--${size}${className ? ` ${className}` : ''}`}
      aria-hidden={decorative ? true : undefined}
      role={!decorative && !showImage ? 'img' : undefined}
      aria-label={!decorative && !showImage ? accessibleLabel : undefined}
      style={{
        display: 'inline-grid',
        placeItems: 'center',
        width: `${dimensions.px}px`,
        height: `${dimensions.px}px`,
        minWidth: `${dimensions.px}px`,
        minHeight: `${dimensions.px}px`,
        borderRadius,
        overflow: 'hidden',
        background: showImage ? '#eef2ff' : 'linear-gradient(135deg, #4f46e5, #3730a3)',
        color: '#ffffff',
        fontSize: dimensions.fontSize,
        fontWeight: 700,
        letterSpacing: '0.02em',
        lineHeight: 1,
        border: '1px solid rgba(99, 102, 241, 0.25)',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      {showImage && normalizedUrl ? (
        <img
          src={normalizedUrl}
          alt={decorative ? '' : accessibleLabel}
          onLoad={() => {
            setFailedUrl(null);
            setRetryAttempt(0);
          }}
          onError={() => setFailedUrl(normalizedUrl)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
