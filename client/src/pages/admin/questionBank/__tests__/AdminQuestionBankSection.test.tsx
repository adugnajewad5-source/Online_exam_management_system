import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AcademicStatus,
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type CourseDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
} from '@exam-system/shared';
import { AdminQuestionBankSection } from '../AdminQuestionBankSection';
import { AdminQuestionDetailModal } from '../AdminQuestionDetailModal';
import { AdminQuestionDeleteModal } from '../AdminQuestionDeleteModal';
import { apiClient } from '../../../../lib/axios';

vi.mock('../../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('AdminQuestionBankSection & Oversight Modals', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  const sampleCourses: CourseDto[] = [
    {
      id: 'course-1',
      code: 'CS101',
      title: 'Introduction to Computer Science',
      department: 'Computer Science',
      creditHours: 3,
      status: AcademicStatus.ACTIVE,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'course-2',
      code: 'CS201',
      title: 'Data Structures and Algorithms',
      department: 'Computer Science',
      creditHours: 4,
      status: AcademicStatus.ACTIVE,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  const sampleItems: [QuestionBankItemDto, QuestionBankItemDto, QuestionBankItemDto] = [
    {
      id: 'qb-1',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-1',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Which data structure utilizes LIFO order?',
      options: [
        { id: 'opt-1', text: 'Queue' },
        { id: 'opt-2', text: 'Stack' },
      ],
      correctAnswer: 'opt-2',
      explanation: 'Stack operates on Last-In, First-Out principle.',
      defaultPoints: 2,
      difficulty: QuestionDifficulty.EASY,
      tags: ['data-structures', 'stack'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 3,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'qb-2',
      courseId: 'course-2',
      courseCode: 'CS201',
      courseTitle: 'Data Structures and Algorithms',
      authorTeacherId: 'teacher-2',
      authorName: 'Prof. Alan Turing',
      lastModifiedBy: 'admin-1',
      lastModifiedByName: 'Admin Sarah',
      type: QuestionType.MCQ_MULTI,
      prompt: 'Select all sorting algorithms with O(n log n) average time complexity.',
      options: [
        { id: 'opt-a', text: 'Merge Sort' },
        { id: 'opt-b', text: 'Heap Sort' },
        { id: 'opt-c', text: 'Bubble Sort' },
      ],
      correctAnswer: ['opt-a', 'opt-b'],
      explanation: 'Merge sort and heap sort have O(n log n) average complexity.',
      defaultPoints: 4,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['sorting', 'algorithms'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 2,
      usageCount: 1,
      createdAt: '2026-11-02T10:00:00.000Z',
      updatedAt: '2026-11-03T12:00:00.000Z',
    },
    {
      id: 'qb-3',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-1',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.TRUE_FALSE,
      prompt: 'HTTP is a stateful application layer protocol.',
      correctAnswer: false,
      explanation: 'HTTP is inherently stateless.',
      defaultPoints: 1,
      difficulty: QuestionDifficulty.EASY,
      tags: ['networking', 'http'],
      status: QuestionBankItemStatus.ARCHIVED,
      version: 1,
      usageCount: 0,
      createdAt: '2026-10-15T09:00:00.000Z',
      updatedAt: '2026-10-15T09:00:00.000Z',
    },
  ];

  describe('Section Rendering and Filter Controls', () => {
    it('renders the oversight workspace with all filter controls and default options', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionBankSection />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('All Courses');
      expect(html).toContain('All Types');
      expect(html).toContain('All Difficulties');
      expect(html).toContain('placeholder="Filter by tag…"');
      expect(html).toContain('placeholder="Search by prompt or tags…"');
      expect(html).toContain('Total Matching Questions');
      expect(html).toContain('Active on Page');
      expect(html).toContain('Archived on Page');
    });

    it('populates the courses dropdown when courses query succeeds', () => {
      queryClient.setQueryData(['admin', 'courses'], sampleCourses);

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionBankSection />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('CS101 — Introduction to Computer Science');
      expect(html).toContain('CS201 — Data Structures and Algorithms');
    });

    it('displays loading state while question items are being retrieved', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionBankSection />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Loading institutional question bank');
      expect(html).toContain('Retrieving questions, course metadata, and audit information.');
    });

    it('renders empty state when no questions match the filters', () => {
      const emptyResponse: QuestionBankListResponseDto = {
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      };

      const params = {
        page: '1',
        limit: '20',
        status: QuestionBankItemStatus.ACTIVE,
      };
      queryClient.setQueryData(['admin', 'question-bank', params], emptyResponse);

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionBankSection />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('No questions found');
      expect(html).toContain('No institutional question bank items matched the chosen filters.');
    });

    it('renders table rows, question badges, author provenance, and action buttons', () => {
      const mockResponse: QuestionBankListResponseDto = {
        items: sampleItems,
        pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
      };

      const params = {
        page: '1',
        limit: '20',
        status: QuestionBankItemStatus.ACTIVE,
      };
      queryClient.setQueryData(['admin', 'question-bank', params], mockResponse);

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionBankSection />
          </QueryClientProvider>,
        ),
      );

      // Question prompts
      expect(html).toContain('Which data structure utilizes LIFO order?');
      expect(html).toContain('Select all sorting algorithms with O(n log n) average time complexity.');
      expect(html).toContain('HTTP is a stateful application layer protocol.');

      // Metadata
      expect(html).toContain('Prof. Ada Lovelace');
      expect(html).toContain('Prof. Alan Turing');
      expect(html).toContain('v1');
      expect(html).toContain('v2');
      expect(html).toContain('3 exams');
      expect(html).toContain('1 exam');
      expect(html).toContain('0 exams');

      // Actions
      expect(html).toContain('Details');
      expect(html).toContain('Archive');
      expect(html).toContain('Restore');
      expect(html).toContain('Delete');

      // Metrics
      expect(html).toContain('Total Matching Questions');
      expect(html).toContain('3'); // pagination.total
      expect(html).toContain('2'); // activeCount on page
      expect(html).toContain('1'); // archivedCount on page
    });
  });

  describe('AdminQuestionDetailModal Component', () => {
    it('returns null when closed or item is null', () => {
      const htmlClosed = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={false} item={sampleItems[0]} onClose={vi.fn()} />,
        ),
      );
      expect(htmlClosed).toBe('');

      const htmlNullItem = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={null} onClose={vi.fn()} />,
        ),
      );
      expect(htmlNullItem).toBe('');
    });

    it('renders single-choice MCQ with prompt, options, correct answer indicator, and provenance', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={sampleItems[0]} onClose={vi.fn()} />,
        ),
      );

      expect(html).toContain('Question Details &amp; Provenance');
      expect(html).toContain('Which data structure utilizes LIFO order?');
      expect(html).toContain('Queue');
      expect(html).toContain('Stack');
      expect(html).toContain('✓ Correct Answer');
      expect(html).toContain('Stack operates on Last-In, First-Out principle.');
      expect(html).toContain('Prof. Ada Lovelace');
      expect(html).toContain('Original version');
      expect(html).toContain('Used in 3 examinations');
      expect(html).toContain('#data-structures');
      expect(html).toContain('#stack');
    });

    it('renders multi-choice MCQ with multiple correct options and modification provenance', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={sampleItems[1]} onClose={vi.fn()} />,
        ),
      );

      expect(html).toContain('Merge Sort');
      expect(html).toContain('Heap Sort');
      expect(html).toContain('Bubble Sort');
      expect(html).toContain('Modified by Admin Sarah');
      expect(html).toContain('v2');
      expect(html).toContain('Used in 1 examination');
    });

    it('renders True/False question and highlights the correct choice', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={sampleItems[2]} onClose={vi.fn()} />,
        ),
      );

      expect(html).toContain('HTTP is a stateful application layer protocol.');
      expect(html).toContain('True');
      expect(html).toContain('False');
      expect(html).toContain('Unused in examinations');
    });

    it('renders short-answer question with accepted answer keys', () => {
      const shortAnswerItem: QuestionBankItemDto = {
        ...sampleItems[0],
        id: 'qb-sa',
        type: QuestionType.SHORT_ANSWER,
        prompt: 'What protocol secures HTTP traffic?',
        correctAnswer: ['HTTPS', 'TLS'],
        explanation: 'HTTPS uses TLS to encrypt HTTP.',
      };

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={shortAnswerItem} onClose={vi.fn()} />,
        ),
      );

      expect(html).toContain('Accepted Answer Keys');
      expect(html).toContain('HTTPS');
      expect(html).toContain('TLS');
      expect(html).toContain('✓ Key 1');
      expect(html).toContain('✓ Key 2');
    });

    it('renders essay question with evaluation rubric and guidelines', () => {
      const essayItem: QuestionBankItemDto = {
        ...sampleItems[0],
        id: 'qb-essay',
        type: QuestionType.ESSAY,
        prompt: 'Explain the difference between optimistic and pessimistic concurrency control.',
        correctAnswer: 'Rubric: Explain versioning vs locks, conflict handling, and performance impacts.',
        explanation: undefined,
      };

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <AdminQuestionDetailModal isOpen={true} item={essayItem} onClose={vi.fn()} />,
        ),
      );

      expect(html).toContain('Evaluation Rubric &amp; Answer Guidelines');
      expect(html).toContain('Rubric: Explain versioning vs locks');
    });
  });

  describe('AdminQuestionDeleteModal Component', () => {
    it('returns null when closed or item is null', () => {
      const htmlClosed = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionDeleteModal
              isOpen={false}
              item={sampleItems[0]}
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );
      expect(htmlClosed).toBe('');

      const htmlNull = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionDeleteModal
              isOpen={true}
              item={null}
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );
      expect(htmlNull).toBe('');
    });

    it('renders institutional deletion policy without predicting outcome on client side', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <AdminQuestionDeleteModal
              isOpen={true}
              item={sampleItems[0]}
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Institutional Oversight Policy');
      expect(html).toContain('Delete or Archive Question');
      expect(html).toContain('Which data structure utilizes LIFO order?');
      expect(html).toContain('Authoritative Retention Notice:');
      expect(html).toContain('permanently deleted');
      expect(html).toContain('archiving it');
      expect(html).toContain('Confirm Action');
      expect(html).toContain('Cancel');
    });
  });
});
