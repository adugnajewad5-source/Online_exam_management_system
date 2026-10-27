import type { ReactNode } from 'react';

type ContentStateKind = 'loading' | 'empty' | 'unavailable' | 'error';

interface ContentStateProps {
  kind: ContentStateKind;
  title: string;
  message: string;
  onRetry?: () => void;
  actionLabel?: string;
  children?: ReactNode;
}

export function ContentState({
  kind,
  title,
  message,
  onRetry,
  actionLabel = 'Try again',
  children,
}: ContentStateProps) {
  return (
    <div
      className={`content-state content-state--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'loading' ? 'polite' : undefined}
    >
      <span className="content-state__mark" aria-hidden="true">
        {kind === 'loading' ? <span className="content-state__spinner" /> : '!'}
      </span>
      <div className="content-state__copy">
        <h3>{title}</h3>
        <p>{message}</p>
        {children}
        {onRetry && (
          <button className="content-state__action" type="button" onClick={onRetry}>
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
