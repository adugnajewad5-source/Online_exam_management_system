import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLogout } from '../features/auth/useLogout';
import { useAuthStore } from '../store/authStore';
import { studentSections, getStudentSection } from '../pages/student/studentNavigation';
import { PortalIcon } from '../components/ui/PortalIcons';
import { NotificationBell } from '../components/notifications/NotificationBell';
import { ChangePasswordModal } from '../components/auth/ChangePasswordModal';
import { UserAvatar } from '../components/auth/UserAvatar';
import './AdminLayout.css';

export default function StudentLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const user = useAuthStore((state) => state.user);
  const { logout, isLoggingOut, error } = useLogout();
  const location = useLocation();

  const sectionKey = location.pathname.split('/')[2];
  const activeSection = getStudentSection(sectionKey);
  const pageTitle = activeSection?.label ?? 'Overview';

  return (
    <div className="admin-app">
      <a className="admin-skip-link" href="#student-main-content">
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
          to="/student"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Examinity student home"
        >
          <span className="admin-brand__mark" aria-hidden="true">
            E
          </span>
          <span>
            <strong>EXAMINITY</strong>
            <small>Student Portal</small>
          </span>
        </NavLink>

        <div className="admin-nav-label">WORKSPACE</div>
        <nav className="admin-nav" id="student-navigation" aria-label="Student navigation">
          <NavLink
            to="/student"
            end
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) => `admin-nav__link${isActive ? ' is-active' : ''}`}
          >
            <span className="admin-nav__icon" aria-hidden="true">
              <PortalIcon name="overview" />
            </span>
            <span>Overview</span>
          </NavLink>
          {studentSections.map((section) => (
            <NavLink
              key={section.key}
              to={section.path}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) => `admin-nav__link${isActive ? ' is-active' : ''}`}
            >
              <span className="admin-nav__icon">
                <PortalIcon name={section.icon} />
              </span>
              <span>{section.shortLabel}</span>
              {!section.available && <span className="admin-nav__soon">Soon</span>}
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar__footer">
          <span className="admin-sidebar__secure-mark" aria-hidden="true">
            ✓
          </span>
          <span>
            <strong>Secure workspace</strong>
            <small>Student access</small>
          </span>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <button
            className="admin-menu-toggle"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="student-navigation"
            onClick={() => setMobileNavOpen((open) => !open)}
            type="button"
          >
            <span aria-hidden="true">☰</span>
          </button>
          <div className="admin-topbar__context">
            <span className="admin-topbar__eyebrow">STUDENT WORKSPACE</span>
            <h1>{pageTitle}</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <NotificationBell />
            <div className="admin-profile">
              <button
                className="admin-profile__trigger"
                type="button"
                aria-label="Student profile controls"
                aria-expanded={profileOpen}
                aria-controls="student-profile-controls"
                onClick={() => setProfileOpen((open) => !open)}
              >
                <UserAvatar
                  photoUrl={user?.profilePhoto?.url}
                  name={user?.name}
                  fallbackInitial="S"
                  size="md"
                  decorative
                />
                <span className="admin-profile__identity">
                  <strong>{user?.name || 'Student'}</strong>
                  <small>{user?.studentFid || 'Student'}</small>
                </span>
                <span className="admin-profile__chevron" aria-hidden="true">
                  ⌄
                </span>
              </button>
              <div
                className="admin-profile__menu"
                id="student-profile-controls"
                hidden={!profileOpen}
              >
                <div className="admin-profile__menu-label">
                  FID: {user?.studentFid || 'Unassigned'}
                </div>
                <div style={{ padding: '4px 12px', fontSize: '11px', color: '#64748b' }}>
                  {user?.email}
                </div>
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

        <ChangePasswordModal
          isOpen={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />

        {error && (
          <div className="admin-global-error" role="alert">
            {error}
          </div>
        )}

        <main className="admin-content" id="student-main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
