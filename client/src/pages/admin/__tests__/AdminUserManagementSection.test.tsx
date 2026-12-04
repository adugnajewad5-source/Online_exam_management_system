import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminSectionPage from '../AdminSectionPage';
import { AdminPasswordResetModal } from '../users/AdminPasswordResetModal';
import { filterStudentsByQuery } from '../users/userManagement.utils';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

const sampleStudents = [
  {
    id: 'stu-1',
    name: 'Abebe Bikila',
    email: 'abebe.bikila@ginirpolytechnic.edu.et',
    status: 'active',
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000101',
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'stu-2',
    name: 'Hana Tesfaye',
    email: 'hana.tesfaye@ginirpolytechnic.edu.et',
    status: 'locked',
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000205',
    createdAt: '2026-12-02T10:00:00.000Z',
  },
];

describe('Admin User Management & Password Reset UI', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('filters students by full name, email, Student FID, and account status', () => {
    expect(filterStudentsByQuery(sampleStudents, 'Abebe', 'all')).toHaveLength(1);
    expect(filterStudentsByQuery(sampleStudents, 'hana.tesfaye', 'all')).toHaveLength(1);
    expect(filterStudentsByQuery(sampleStudents, 'FID-2026-000205', 'all')[0]?.id).toBe('stu-2');
    expect(filterStudentsByQuery(sampleStudents, '', 'locked')).toHaveLength(1);
    expect(filterStudentsByQuery(sampleStudents, 'FID-2026-000101', 'locked')).toHaveLength(0);
  });

  it('renders User Management Students directory with search, FID, status, and Reset Password buttons', () => {
    queryClient.setQueryData(['admin', 'users', 'students'], sampleStudents);

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <Routes>
            <Route path="/admin/:section" element={<AdminSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const text = html.replace(/<!--.*?-->/g, '');
    expect(text).toContain('User Management');
    expect(text).toContain('Students (2)');
    expect(text).toContain('Search by full name, email, or Student FID');
    expect(text).toContain('Abebe Bikila');
    expect(text).toContain('FID-2026-000101');
    expect(text).toContain('Hana Tesfaye');
    expect(text).toContain('FID-2026-000205');
    expect(text).toContain('Reset Password');
  });

  it('renders AdminPasswordResetModal confirmation dialog with identity verification and zero-password notice', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AdminPasswordResetModal
            target={{
              id: 'stu-1',
              name: 'Abebe Bikila',
              email: 'abebe.bikila@ginirpolytechnic.edu.et',
              role: 'student',
              status: 'active',
              studentFid: 'FID-2026-000101',
            }}
            isOpen
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const text = html.replace(/<!--.*?-->/g, '');
    expect(text).toContain('Confirm Password Reset');
    expect(text).toContain('Abebe Bikila');
    expect(text).toContain('abebe.bikila@ginirpolytechnic.edu.et');
    expect(text).toContain('Student FID: FID-2026-000101');
    expect(text).toContain('Identity verification check');
    expect(text).toContain('Zero-Password Exposure Policy');
    expect(text).toContain('Send Reset Link');
  });
});
