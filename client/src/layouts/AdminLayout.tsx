import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLogout } from '../features/auth/useLogout';
import { useAuthStore } from '../store/authStore';
import { adminSections } from '../pages/admin/adminNavigation';
import { AdminModuleIcon } from '../components/admin/AdminFeatureCard';
import './AdminLayout.css';

export default function AdminLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const role = useAuthStore((state) => state.user?.role);
  const { logout, isLoggingOut, error } = useLogout();
  const location = useLocation();

  const activeSection = adminSections.find((section) => section.path === location.pathname);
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
          {adminSections.map((section) => (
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
          <div className="admin-profile">
            <button
              className="admin-profile__trigger"
              type="button"
              aria-label="Administrator profile controls"
              aria-expanded={profileOpen}
              aria-controls="admin-profile-controls"
              onClick={() => setProfileOpen((open) => !open)}
            >
              <span className="admin-profile__avatar" aria-hidden="true">A</span>
              <span className="admin-profile__identity">
                <strong>Administrator</strong>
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
                disabled={isLoggingOut}
                onClick={() => void logout()}
              >
                {isLoggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        </header>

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
