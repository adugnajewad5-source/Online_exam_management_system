/**
 * Notification Bell Component.
 * Embedded in topbars across Admin, Faculty, and Student portals.
 * Renders an unread badge indicator, dropdown toggle, and history modal trigger.
 */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../../store/authStore';
import { fetchUnreadCount } from '../../lib/notificationsApi';
import { NotificationDropdown } from './NotificationDropdown';
import { NotificationHistoryModal } from './NotificationHistoryModal';

export function NotificationBell(): React.JSX.Element {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const authUser = useAuthStore((s) => s.user);

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['notifications', 'unread-count', authUser?.id],
    queryFn: fetchUnreadCount,
    enabled: !!authUser?.id,
    refetchInterval: 30000, // Poll every 30 seconds for new alerts
    refetchOnWindowFocus: true,
  });

  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div
      className="notif-bell-container"
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
      }}
    >
      <button
        type="button"
        className="notif-bell-button"
        aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
        aria-expanded={dropdownOpen}
        aria-haspopup="true"
        onClick={() => setDropdownOpen((open) => !open)}
        style={{
          position: 'relative',
          background: 'transparent',
          border: '1px solid #e2e8f0',
          borderRadius: '8px',
          padding: '0.5rem',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#475569',
          transition: 'all 0.15s ease',
        }}
      >
        {/* Bell SVG */}
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>

        {/* Unread Counter Badge */}
        {unreadCount > 0 && (
          <span
            className="notif-badge"
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '-4px',
              right: '-4px',
              background: '#ef4444',
              color: '#ffffff',
              fontSize: '0.6875rem',
              fontWeight: 700,
              minWidth: '18px',
              height: '18px',
              borderRadius: '9999px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              lineHeight: 1,
              boxShadow: '0 0 0 2px #ffffff',
            }}
          >
            {badgeText}
          </span>
        )}
      </button>

      {/* Dropdown Card */}
      <NotificationDropdown
        isOpen={dropdownOpen}
        onClose={() => setDropdownOpen(false)}
        onViewAll={() => setHistoryOpen(true)}
      />

      {/* History Modal Dialog */}
      <NotificationHistoryModal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}

export default NotificationBell;
