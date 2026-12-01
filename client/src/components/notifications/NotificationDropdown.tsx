/**
 * Notification Dropdown Component.
 * Surfaces recent notifications inline beneath the bell button with direct read action,
 * mark-all-read shortcut, and history modal trigger.
 */
import React, { useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { NotificationDto } from '@exam-system/shared';
import {
  fetchNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '../../lib/notificationsApi';

export interface NotificationDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  onViewAll: () => void;
}

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);

  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function NotificationDropdown({
  isOpen,
  onClose,
  onViewAll,
}: NotificationDropdownProps): React.JSX.Element | null {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', 'recent'],
    queryFn: () => fetchNotifications({ page: 1, limit: 5 }),
    enabled: isOpen,
    staleTime: 5000,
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
  const unreadCount = data?.unreadCount ?? 0;

  return (
    <div
      ref={dropdownRef}
      className="notif-dropdown-card"
      role="region"
      aria-label="Recent notifications"
      style={{
        position: 'absolute',
        top: 'calc(100% + 8px)',
        right: 0,
        width: '360px',
        maxWidth: '90vw',
        background: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.15), 0 8px 10px -6px rgba(15, 23, 42, 0.1)',
        border: '1px solid #e2e8f0',
        zIndex: 50,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Dropdown Header */}
      <div
        style={{
          padding: '0.875rem 1rem',
          borderBottom: '1px solid #f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#f8fafc',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <strong style={{ fontSize: '0.9375rem', color: '#0f172a' }}>
            Notifications
          </strong>
          {unreadCount > 0 && (
            <span
              style={{
                fontSize: '0.75rem',
                padding: '0.125rem 0.5rem',
                borderRadius: '9999px',
                background: '#dcfce7',
                color: '#166534',
                fontWeight: 600,
              }}
            >
              {unreadCount} new
            </span>
          )}
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
            style={{
              background: 'transparent',
              border: 'none',
              fontSize: '0.8125rem',
              color: '#2563eb',
              cursor: 'pointer',
              fontWeight: 500,
              padding: '0.25rem',
            }}
          >
            Mark all read
          </button>
        )}
      </div>

      {/* Dropdown Items */}
      <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
        {isLoading ? (
          <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.875rem' }}>
            Loading alerts…
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: '#64748b' }}>
            <div style={{ fontSize: '1.75rem', marginBottom: '0.25rem' }}>🔔</div>
            <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 500 }}>
              No notifications yet
            </p>
            <small style={{ color: '#94a3b8' }}>We'll notify you when events occur</small>
          </div>
        ) : (
          <div>
            {items.map((item) => (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                style={{
                  padding: '0.875rem 1rem',
                  borderBottom: '1px solid #f8fafc',
                  cursor: item.link ? 'pointer' : 'default',
                  background: item.isRead ? '#ffffff' : '#f0fdf4',
                  transition: 'background-color 0.15s ease',
                  display: 'flex',
                  gap: '0.75rem',
                  alignItems: 'flex-start',
                }}
              >
                {!item.isRead && (
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background: '#10b981',
                      marginTop: '5px',
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '0.875rem',
                      fontWeight: 600,
                      color: '#0f172a',
                      marginBottom: '0.125rem',
                    }}
                  >
                    {item.title}
                  </div>
                  <div
                    style={{
                      fontSize: '0.8125rem',
                      color: '#475569',
                      lineHeight: 1.35,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                    }}
                  >
                    {item.message}
                  </div>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      color: '#94a3b8',
                      marginTop: '0.25rem',
                    }}
                  >
                    {formatRelativeTime(item.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dropdown Footer */}
      <div
        style={{
          padding: '0.625rem 1rem',
          borderTop: '1px solid #f1f5f9',
          background: '#ffffff',
          textAlign: 'center',
        }}
      >
        <button
          type="button"
          onClick={() => {
            onClose();
            onViewAll();
          }}
          style={{
            background: 'transparent',
            border: 'none',
            fontSize: '0.8125rem',
            fontWeight: 600,
            color: '#2563eb',
            cursor: 'pointer',
            padding: '0.25rem 0.5rem',
            width: '100%',
          }}
        >
          View all history →
        </button>
      </div>
    </div>
  );
}
