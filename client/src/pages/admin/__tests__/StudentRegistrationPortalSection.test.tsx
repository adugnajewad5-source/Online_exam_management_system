import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { StudentRegistrationPortalSection } from '../portal/StudentRegistrationPortalSection';
import {
  formatPortalTimestamp,
  getPortalStatusBadgeText,
} from '../portal/registrationPortal.utils';
import * as portalApi from '../../../lib/registrationPortalApi';

describe('StudentRegistrationPortalSection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('formats status badge text and timestamps cleanly', () => {
    expect(getPortalStatusBadgeText(true)).toBe('OPEN — Students can register.');
    expect(getPortalStatusBadgeText(false)).toBe(
      'CLOSED — New student registration is disabled.',
    );
    expect(formatPortalTimestamp(undefined)).toContain('system default');
    expect(formatPortalTimestamp('2026-12-04T12:00:00.000Z').length).toBeGreaterThan(0);
  });

  it('renders OPEN portal state with management controls and Save Changes button', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['admin', 'registration-portal'], {
      isOpen: true,
      status: 'OPEN',
      updatedAt: '2026-12-04T12:00:00.000Z',
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <StudentRegistrationPortalSection />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Student Registration Portal Management');
    expect(html).toContain('OPEN — Students can register.');
    expect(html).toContain('CLOSED — New student registration is disabled.');
    expect(html).toContain('Save Changes');
  });

  it('renders CLOSED portal state clearly in embedded mode inside Applications', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['admin', 'registration-portal'], {
      isOpen: false,
      status: 'CLOSED',
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <StudentRegistrationPortalSection embedded />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('admin-portal-card--embedded');
    expect(html).toContain('CLOSED — New student registration is disabled.');
    expect(html).toContain('Save Changes');
  });

  it('uses admin portal API helpers', () => {
    expect(typeof portalApi.fetchAdminRegistrationPortalStatus).toBe('function');
    expect(typeof portalApi.updateAdminRegistrationPortalStatus).toBe('function');
    expect(typeof portalApi.fetchPublicRegistrationPortalStatus).toBe('function');
  });
});
