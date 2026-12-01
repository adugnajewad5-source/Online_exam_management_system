import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { type ApiSuccess, type UserProfileDto } from '@exam-system/shared';
import { apiClient } from '../lib/axios';
import { useLogout } from '../features/auth/useLogout';
import { useAuthStore } from '../store/authStore';
import { adminAllSections } from '../pages/admin/adminNavigation';
import { AdminModuleIcon } from '../components/admin/AdminFeatureCard';
import { NotificationBell } from '../components/notifications/NotificationBell';
import { ChangePasswordModal } from '../components/auth/ChangePasswordModal';
import { ProfilePhotoModal } from '../components/auth/ProfilePhotoModal';
import { UserAvatar } from '../components/auth/UserAvatar';
import './AdminLayout.css';

export default function AdminLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profilePhotoOpen, setProfilePhotoOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const user = useAuthStore((state) => state.user);
  const updateProfilePhoto = useAuthStore((state) => state.updateProfilePhoto);
  const { logout, isLoggingOut, error } = useLogout();
  const location = useLocation();

  const profileQuery = useQuery<UserProfileDto | null>({
    queryKey: ['auth', 'me', user?.id ?? 'guest'],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ user?: UserProfileDto }>>('/auth/me');
      return data?.data?.user ?? null;
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    const remoteUser = profileQuery.data;
    if (!remoteUser || !user?.id || remoteUser.id !== user.id) {
      return;
    }
    const localPhotoUrl = user.profilePhoto?.url ?? null;
    const remotePhotoUrl = remoteUser.profilePhoto?.url ?? null;
    const localUploadedAt = user.profilePhoto?.uploadedAt ?? null;
    const remoteUploadedAt = remoteUser.profilePhoto?.uploadedAt ?? null;
    if (localPhotoUrl !== remotePhotoUrl || localUploadedAt !== remoteUploadedAt) {
      updateProfilePhoto(remoteUser.profilePhoto, user.id);
    }
  }, [
    profileQuery.data,
    updateProfilePhoto,
    user?.id,
    user?.profilePhoto?.uploadedAt,
    user?.profilePhoto?.url,
  ]);

  const resolvedUser = profileQuery.data ?? user;
  const role = resolvedUser?.role ?? user?.role;

  const activeSection = adminAllSections.find((section) => section.path === location.pathname);
  const pageTitle = activeSection?.label ?? 'Overview';

  return (
    <div className="admin-app">
      <a className="admin-skip-link" href="#admin-main-content">
        Skip to main content
      </a>

      {mobileNavOpen && (
        <button
          aria-label="Close navigation"
          className="admin-mobile-scrim"
          onClick={() => setMobileNavOpen(false)}
          type="button"
        />
      )}

      <aside className={`admin-sidebar${mobileNavOpen ? ' admin-sidebar--open' : ''}`}>
        <NavLink
          className="admin-brand"
          to="/admin"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Examinity admin home"
        >
          <span className="admin-brand__mark" aria-hidden="true">E</span>
          <span>
            <strong>EXAMINITY</strong>
            <small>Administration</small>
          </span>
        </NavLink>

        <div className="admin-nav-label">WORKSPACE</div>
        <nav className="admin-nav" id="admin-navigation" aria-label="Admin navigation">
          <NavLink
            to="/admin"
            end
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) => `admin-nav__link${isActive ? ' is-active' : ''}`}
          >
            <span className="admin-nav__icon" aria-hidden="true">⌂</span>
            <span>Overview</span>
          </NavLink>
          {adminAllSections.map((section) => (
            <NavLink
              key={section.key}
              to={section.path}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) => `admin-nav__link${isActive ? ' is-active' : ''}`}
            >
              <span className="admin-nav__icon">
                <AdminModuleIcon name={section.icon} />
              </span>
              <span>{section.shortLabel}</span>
              {!section.available && <span className="admin-nav__soon">Soon</span>}
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar__footer">
          <span className="admin-sidebar__secure-mark" aria-hidden="true">✓</span>
          <span><strong>Secure workspace</strong><small>Administrator access</small></span>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <button
            className="admin-menu-toggle"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="admin-navigation"
            onClick={() => setMobileNavOpen((open) => !open)}
            type="button"
          >
            <span aria-hidden="true">☰</span>
          </button>
          <div className="admin-topbar__context">
            <span className="admin-topbar__eyebrow">ADMINISTRATION</span>
            <h1>{pageTitle}</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <NotificationBell />
            <div className="admin-profile">
              <button
                ref={profileTriggerRef}
                className="admin-profile__trigger"
                type="button"
                aria-label="Administrator profile controls"
                aria-expanded={profileOpen}
                aria-controls="admin-profile-controls"
                onClick={() => setProfileOpen((open) => !open)}
              >
                <UserAvatar
                  photoUrl={resolvedUser?.profilePhoto?.url}
                  name={resolvedUser?.name || user?.name}
                  fallbackInitial="A"
                  size="md"
                  decorative
                />
                <span className="admin-profile__identity">
                  <strong>{resolvedUser?.name || user?.name || 'Administrator'}</strong>
                  <small>{role ?? 'Admin'}</small>
                </span>
                <span className="admin-profile__chevron" aria-hidden="true">⌄</span>
              </button>
              <div
                className="admin-profile__menu"
                id="admin-profile-controls"
                hidden={!profileOpen}
              >
                <div className="admin-profile__menu-label">Signed in as {role ?? 'Admin'}</div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setProfilePhotoOpen(true);
                  }}
                >
                  Profile photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setChangePasswordOpen(true);
                  }}
                >
                  Change password
                </button>
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={() => void logout()}
                >
                  {isLoggingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>
        </header>

        <ProfilePhotoModal
          isOpen={profilePhotoOpen}
          onClose={() => setProfilePhotoOpen(false)}
          restoreFocusRef={profileTriggerRef}
        />

        <ChangePasswordModal
          isOpen={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />

        {error && (
          <div className="admin-global-error" role="alert">
            {error}
          </div>
        )}

        <main className="admin-content" id="admin-main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
