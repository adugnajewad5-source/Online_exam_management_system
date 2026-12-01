/**
 * Notification History Modal.
 * Displays a full-featured, accessible, paginated history dialog of all notifications
 * with filtering by read/unread status and deep links to relevant resources.
 */
import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { NotificationDto } from '@exam-system/shared';
import {
  fetchNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '../../lib/notificationsApi';

export interface NotificationHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function NotificationHistoryModal({
  isOpen,
  onClose,
}: NotificationHistoryModalProps): React.JSX.Element | null {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);

  // Reset pagination on filter toggle or when opened
  useEffect(() => {
    if (isOpen) {
      setPage(1);
    }
  }, [isOpen, unreadOnly]);

  // Keyboard accessibility: Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['notifications', 'history', page, unreadOnly],
    queryFn: () =>
      fetchNotifications({
        page,
        limit: 10,
        unreadOnly: unreadOnly ? true : undefined,
      }),
    enabled: isOpen,
  });

  const markReadMutation = useMutation({
    mutationFn: markNotificationAsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsAsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  if (!isOpen) {
    return null;
  }

  const handleItemClick = (item: NotificationDto) => {
    if (!item.isRead) {
      markReadMutation.mutate(item.id);
    }
    if (item.link) {
      onClose();
      navigate(item.link);
    }
  };

  const items = data?.items ?? [];
  const totalPages = data?.totalPages ?? 1;
  const total = data?.total ?? 0;

  return (
    <div
      className="notif-modal-overlay"
      onClick={onClose}
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '1rem',
      }}
    >
      <div
        className="notif-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notif-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '680px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <h2
              id="notif-modal-title"
              style={{
                margin: 0,
                fontSize: '1.25rem',
                fontWeight: 700,
                color: '#0f172a',
              }}
            >
              Notification History
            </h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: '#64748b' }}>
              All in-app alerts and notifications ({total} total)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              background: 'transparent',
              border: 'none',
              fontSize: '1.5rem',
              color: '#64748b',
              cursor: 'pointer',
              padding: '0.25rem',
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            padding: '0.75rem 1.5rem',
            background: '#f8fafc',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              style={{
                padding: '0.375rem 0.75rem',
                borderRadius: '6px',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: unreadOnly ? '1px solid #cbd5e1' : '1px solid #3b82f6',
                background: unreadOnly ? '#ffffff' : '#eff6ff',
                color: unreadOnly ? '#475569' : '#1d4ed8',
              }}
            >
              All Notifications
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              style={{
                padding: '0.375rem 0.75rem',
                borderRadius: '6px',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: !unreadOnly ? '1px solid #cbd5e1' : '1px solid #3b82f6',
                background: !unreadOnly ? '#ffffff' : '#eff6ff',
                color: !unreadOnly ? '#475569' : '#1d4ed8',
              }}
            >
              Unread Only
            </button>
          </div>

          <button
            type="button"
            disabled={markAllMutation.isPending || (data?.unreadCount ?? 0) === 0}
            onClick={() => markAllMutation.mutate()}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: '6px',
              fontSize: '0.8125rem',
              fontWeight: 500,
              cursor: (data?.unreadCount ?? 0) > 0 ? 'pointer' : 'default',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: (data?.unreadCount ?? 0) > 0 ? '#2563eb' : '#94a3b8',
              opacity: (data?.unreadCount ?? 0) > 0 ? 1 : 0.6,
            }}
          >
            {markAllMutation.isPending ? 'Marking…' : 'Mark all read'}
          </button>
        </div>

        {/* Content list */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '0.5rem 0',
          }}
        >
          {isLoading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
              Loading notifications…
            </div>
          ) : isError ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#dc2626' }}>
              Failed to load notifications. Please try again later.
            </div>
          ) : items.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
              <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📭</div>
              <strong>No notifications found</strong>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem' }}>
                {unreadOnly
                  ? 'You have caught up with all unread notifications.'
                  : 'You do not have any notifications yet.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  style={{
                    padding: '1rem 1.5rem',
                    borderBottom: '1px solid #f1f5f9',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    cursor: item.link ? 'pointer' : 'default',
                    background: item.isRead ? '#ffffff' : '#f0fdf4',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                      {!item.isRead && (
                        <span
                          style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: '#10b981',
                            display: 'inline-block',
                          }}
                        />
                      )}
                      <strong
                        style={{
                          fontSize: '0.9375rem',
                          color: '#0f172a',
                        }}
                      >
                        {item.title}
                      </strong>
                    </div>
                    <p
                      style={{
                        margin: '0 0 0.5rem',
                        fontSize: '0.875rem',
                        color: '#475569',
                        lineHeight: 1.4,
                      }}
                    >
                      {item.message}
                    </p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        {new Date(item.createdAt).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                      {item.link && (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: '#2563eb',
                            fontWeight: 600,
                          }}
                        >
                          View details →
                        </span>
                      )}
                    </div>
                  </div>

                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markReadMutation.mutate(item.id);
                      }}
                      title="Mark as read"
                      style={{
                        padding: '0.25rem 0.5rem',
                        fontSize: '0.75rem',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#475569',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        <div
          style={{
            padding: '0.75rem 1.5rem',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#ffffff',
          }}
        >
          <span style={{ fontSize: '0.8125rem', color: '#64748b' }}>
            Page {page} of {totalPages}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              style={{
                padding: '0.375rem 0.75rem',
                borderRadius: '6px',
                fontSize: '0.8125rem',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: page <= 1 ? '#94a3b8' : '#334155',
                cursor: page <= 1 ? 'not-allowed' : 'pointer',
              }}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={{
                padding: '0.375rem 0.75rem',
                borderRadius: '6px',
                fontSize: '0.8125rem',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: page >= totalPages ? '#94a3b8' : '#334155',
                cursor: page >= totalPages ? 'not-allowed' : 'pointer',
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
