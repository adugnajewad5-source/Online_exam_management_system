import { describe, it, expect, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeacherSummaryDto } from '@exam-system/shared';
import { TeacherManagementSection } from '../TeacherManagementSection';

describe('TeacherManagementSection directory avatars', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('renders teacher profile photo when present and preserves initials fallback when absent', () => {
    const teachers: TeacherSummaryDto[] = [
      {
        id: 't1',
        name: 'Dr. Ada Lovelace',
        email: 'ada@ginirpolytechnic.edu.et',
        status: 'active',
        createdAt: '2026-11-01T10:00:00.000Z',
        assignedClassCount: 3,
        profilePhoto: {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/teacher-ada.webp',
        },
      },
      {
        id: 't2',
        name: 'Amina Mohammed',
        email: 'amina@ginirpolytechnic.edu.et',
        status: 'active',
        createdAt: '2026-11-02T10:00:00.000Z',
        assignedClassCount: 1,
      },
    ];

    queryClient.setQueryData(['admin', 'teachers'], teachers);

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <TeacherManagementSection />
      </QueryClientProvider>,
    );

    expect(html).toContain('Dr. Ada Lovelace');
    expect(html).toContain('src="https://res.cloudinary.com/demo/image/upload/v1/teacher-ada.webp"');
    expect(html).toContain('Amina Mohammed');
    expect(html).toContain('>AM<');
    expect(html).toContain('Change Status');
  });
});
