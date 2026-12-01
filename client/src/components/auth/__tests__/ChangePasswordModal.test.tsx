import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { ChangePasswordModal } from '../ChangePasswordModal';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    patch: vi.fn(),
  },
}));

vi.mock('../../../features/auth/useLogout', () => ({
  useLogout: () => ({
    logout: vi.fn(),
    isLoggingOut: false,
    error: null,
  }),
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('ChangePasswordModal Component Rendering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when isOpen is false', () => {
    const html = ReactDOMServer.renderToString(
      <ChangePasswordModal isOpen={false} onClose={() => {}} />,
    );
    expect(cleanHtml(html)).toBe('');
  });

  it('renders accessible dialog markup when isOpen is true', () => {
    const html = ReactDOMServer.renderToString(
      <ChangePasswordModal isOpen={true} onClose={() => {}} />,
    );
    const cleaned = cleanHtml(html);

    expect(cleaned).toContain('role="dialog"');
    expect(cleaned).toContain('aria-modal="true"');
    expect(cleaned).toContain('id="change-password-modal-title"');
    expect(cleaned).toContain('Change Password');
    expect(cleaned).toContain('Current Password');
    expect(cleaned).toContain('New Password');
    expect(cleaned).toContain('Confirm New Password');
    expect(cleaned).toContain('Update Password');
  });

  it('includes show/hide controls for password masking', () => {
    const html = ReactDOMServer.renderToString(
      <ChangePasswordModal isOpen={true} onClose={() => {}} />,
    );
    const cleaned = cleanHtml(html);

    expect(cleaned).toContain('aria-label="Show current password"');
    expect(cleaned).toContain('aria-label="Show new password"');
    expect(cleaned).toContain('aria-label="Show confirm password"');
    expect(cleaned).toContain('type="password"');
  });

  it('renders form with proper autocomplete attributes for credential managers', () => {
    const html = ReactDOMServer.renderToString(
      <ChangePasswordModal isOpen={true} onClose={() => {}} />,
    );
    const cleaned = cleanHtml(html);

    expect(cleaned).toMatch(/autoComplete="current-password"|autocomplete="current-password"/);
    expect(cleaned).toMatch(/autoComplete="new-password"|autocomplete="new-password"/);
  });
});
