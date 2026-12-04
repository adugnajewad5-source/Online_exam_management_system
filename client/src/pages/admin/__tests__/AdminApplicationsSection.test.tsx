import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminSectionPage from '../AdminSectionPage';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

describe('Admin Applications Section', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('displays approved and pending student applications with filter tabs and Student FIDs', () => {
    queryClient.setQueryData(['admin', 'student-applications', 'all'], {
      items: [
        {
          id: 'student-approved-1',
          name: 'Hana Tesfaye',
          email: 'hana.tesfaye@university.edu',
          status: 'active',
          applicationStatus: 'approved',
          studentFid: 'FID-2026-000101',
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-04T08:30:00.000Z',
        },
        {
          id: 'student-pending-1',
          name: 'Dawit Bekele',
          email: 'dawit.bekele@university.edu',
          status: 'pending',
          applicationStatus: 'pending',
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      ],
      counts: {
        all: 2,
        pending: 1,
        approved: 1,
        rejected: 0,
      },
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/applications']}>
          <Routes>
            <Route path="/admin/:section" element={<AdminSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Student applications');
    expect(html).toContain('All (2)');
    expect(html).toContain('Pending (1)');
    expect(html).toContain('Approved (1)');
    expect(html).toContain('Rejected (0)');
    expect(html).toContain('Hana Tesfaye');
    expect(html).toContain('hana.tesfaye@university.edu');
    expect(html).toContain('FID-2026-000101');
    expect(html).toContain('Approved');
    expect(html).toContain('Dawit Bekele');
    expect(html).toContain('Pending review');
    expect(html).toContain('Approve');
    expect(html).toContain('Reject');
  });
});
