import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type ClassDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
} from '@exam-system/shared';
import { TeacherQuestionBankSection } from '../TeacherQuestionBankSection';
import { QuestionBankEditorModal } from '../QuestionBankEditorModal';
import { DeleteQuestionBankModal } from '../DeleteQuestionBankModal';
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

describe('TeacherQuestionBankSection Component & Workflow', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  const sampleClasses: ClassDto[] = [
    {
      id: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      teacherId: 'teacher-current',
      sectionCode: 'SEC-A',
      capacity: 40,
      enrolledCount: 35,
      status: 'active',
      course: {
        id: 'course-1',
        code: 'CS101',
        title: 'Introduction to Computer Science',
      },
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'class-2',
      courseId: 'course-2',
      termId: 'term-1',
      teacherId: 'teacher-current',
      sectionCode: 'SEC-B',
      capacity: 30,
      enrolledCount: 28,
      status: 'active',
      course: {
        id: 'course-2',
        code: 'CS201',
        title: 'Data Structures and Algorithms',
      },
      createdAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  const sampleItems: QuestionBankItemDto[] = [
    {
      id: 'qb-1',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-current',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Which data structure utilizes LIFO order?',
      options: [
        { id: 'opt-1', text: 'Queue' },
        { id: 'opt-2', text: 'Stack' },
      ],
      correctAnswer: 'opt-2',
      explanation: 'A Stack is a Last-In, First-Out (LIFO) structure.',
      defaultPoints: 2,
      difficulty: QuestionDifficulty.EASY,
      tags: ['data-structures', 'stack'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 2,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'qb-2',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-other',
      authorName: 'Prof. Alan Turing',
      type: QuestionType.MCQ_MULTI,
      prompt: 'Select all prime numbers below 10.',
      options: [
        { id: 'opt-1', text: '2' },
        { id: 'opt-2', text: '3' },
        { id: 'opt-3', text: '4' },
      ],
      correctAnswer: ['opt-1', 'opt-2'],
      explanation: '2 and 3 are prime.',
      defaultPoints: 3,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['math', 'primes'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 2,
      usageCount: 0,
      createdAt: '2026-11-02T10:00:00.000Z',
      updatedAt: '2026-11-02T11:00:00.000Z',
    },
    {
      id: 'qb-3',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-current',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.TRUE_FALSE,
      prompt: 'Binary search runs in O(log n) time on sorted arrays.',
      correctAnswer: true,
      explanation: 'Binary search halves the search space each step.',
      defaultPoints: 1,
      difficulty: QuestionDifficulty.EASY,
      tags: ['algorithms', 'complexity'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 5,
      createdAt: '2026-11-03T10:00:00.000Z',
      updatedAt: '2026-11-03T10:00:00.000Z',
    },
    {
      id: 'qb-4',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-current',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.SHORT_ANSWER,
      prompt: 'Name the protocol commonly used for secure web traffic.',
      correctAnswer: 'HTTPS',
      explanation: 'Hypertext Transfer Protocol Secure (HTTPS).',
      defaultPoints: 2,
      difficulty: QuestionDifficulty.EASY,
      tags: ['networking', 'security'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 0,
      createdAt: '2026-11-04T10:00:00.000Z',
      updatedAt: '2026-11-04T10:00:00.000Z',
    },
    {
      id: 'qb-5',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-current',
      authorName: 'Prof. Ada Lovelace',
      type: QuestionType.ESSAY,
      prompt: 'Discuss the differences between process and thread concurrency models.',
      correctAnswer: 'Rubric: Address memory isolation, context switching overhead, and IPC mechanisms.',
      explanation: 'Processes have independent address spaces; threads share memory.',
      defaultPoints: 10,
      difficulty: QuestionDifficulty.HARD,
      tags: ['os', 'concurrency'],
      status: QuestionBankItemStatus.ARCHIVED,
      version: 3,
      usageCount: 4,
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-11-04T10:00:00.000Z',
    },
  ];

  describe('Section Mounting and Header', () => {
    it('renders section header, description, and action button', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Question Bank &amp; Item Repository');
      expect(html).toContain('Create, categorize, version, and manage reusable questions');
      expect(html).toContain('+ New Question');
    });

    it('renders empty state when teacher has no assigned classes', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection assignedClasses={[]} currentUserId="teacher-current" />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('No Assigned Courses');
      expect(html).toContain('You do not currently have any active class sections assigned');
    });
  });

  describe('Course Selector & Filter Controls', () => {
    it('derives unique course options from assigned classes', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('CS101 · Introduction to Computer Science');
      expect(html).toContain('CS201 · Data Structures and Algorithms');
    });

    it('renders search input and filter dropdowns for type, difficulty, and status', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Search by prompt, tags, or author…');
      expect(html).toContain('All Types');
      expect(html).toContain('Single Choice (MCQ)');
      expect(html).toContain('Multiple Select (MCQ)');
      expect(html).toContain('True / False');
      expect(html).toContain('Short Answer');
      expect(html).toContain('Essay / Rubric');
      expect(html).toContain('All Difficulties');
      expect(html).toContain('All Statuses');
    });
  });

  describe('Question Listing & Metadata Display', () => {
    it('renders question items with badges, points, version, and usage stats', () => {
      // Mock successful query with items
      const mockResponse: QuestionBankListResponseDto = {
        items: sampleItems,
        pagination: {
          page: 1,
          limit: 10,
          total: 5,
          totalPages: 1,
        },
      };

      queryClient.setQueryData(
        [
          'teacher',
          'question-bank',
          {
            courseId: 'course-1',
            status: QuestionBankItemStatus.ACTIVE,
            type: 'all',
            difficulty: 'all',
            tag: 'all',
            search: '',
            page: 1,
            limit: 10,
          },
        ],
        mockResponse,
      );

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      // Verify question prompt
      expect(html).toContain('Which data structure utilizes LIFO order?');
      // Verify badges
      expect(html).toContain('Single Choice (MCQ)');
      expect(html).toContain('Easy');
      expect(html).toContain('2 pts');
      expect(html).toContain('v1');
      expect(html).toContain('Active');
      expect(html).toContain('Used in 2 exam papers');
      // Tags
      expect(html).toContain('#data-structures');
      expect(html).toContain('#stack');
    });

    it('supports all 5 question types across the roster', () => {
      const mockResponse: QuestionBankListResponseDto = {
        items: sampleItems,
        pagination: {
          page: 1,
          limit: 10,
          total: 5,
          totalPages: 1,
        },
      };

      queryClient.setQueryData(
        [
          'teacher',
          'question-bank',
          {
            courseId: 'course-1',
            status: QuestionBankItemStatus.ACTIVE,
            type: 'all',
            difficulty: 'all',
            tag: 'all',
            search: '',
            page: 1,
            limit: 10,
          },
        ],
        mockResponse,
      );

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Single Choice (MCQ)');
      expect(html).toContain('Multiple Select (MCQ)');
      expect(html).toContain('True / False');
      expect(html).toContain('Short Answer');
      expect(html).toContain('Essay / Rubric');
    });
  });

  describe('Teacher Ownership & Action Authorization Controls', () => {
    it('renders Edit and Delete action buttons when current teacher is the author', () => {
      const mockResponse: QuestionBankListResponseDto = {
        items: [sampleItems[0]!], // authorTeacherId: 'teacher-current'
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };

      queryClient.setQueryData(
        [
          'teacher',
          'question-bank',
          {
            courseId: 'course-1',
            status: QuestionBankItemStatus.ACTIVE,
            type: 'all',
            difficulty: 'all',
            tag: 'all',
            search: '',
            page: 1,
            limit: 10,
          },
        ],
        mockResponse,
      );

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current"
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Edit');
      expect(html).toContain('Archive'); // usageCount > 0 displays 'Archive'
    });

    it('withholds mutating buttons and displays attribution when authored by a co-teacher', () => {
      const mockResponse: QuestionBankListResponseDto = {
        items: [sampleItems[1]!], // authorTeacherId: 'teacher-other'
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };

      queryClient.setQueryData(
        [
          'teacher',
          'question-bank',
          {
            courseId: 'course-1',
            status: QuestionBankItemStatus.ACTIVE,
            type: 'all',
            difficulty: 'all',
            tag: 'all',
            search: '',
            page: 1,
            limit: 10,
          },
        ],
        mockResponse,
      );

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <TeacherQuestionBankSection
              assignedClasses={sampleClasses}
              currentUserId="teacher-current" // not the author
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Authored by Prof. Alan Turing');
      expect(html).not.toContain('>Edit<');
      expect(html).not.toContain('>Delete<');
      expect(html).not.toContain('>Archive<');
    });
  });

  describe('QuestionBankEditorModal Component', () => {
    it('renders in create mode with empty fields and default single choice type', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <QuestionBankEditorModal
              isOpen={true}
              item={null}
              courseId="course-1"
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Author Reusable Question');
      expect(html).toContain('Single Choice (MCQ)');
      expect(html).toContain('Default Points');
      expect(html).toContain('Categorization Tags');
      expect(html).toContain('Create Question');
    });

    it('renders in edit mode pre-populated with existing item and OCC version', () => {
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <QuestionBankEditorModal
              isOpen={true}
              item={sampleItems[0]!}
              courseId="course-1"
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Edit Question (v1)');
      expect(html).toContain('Which data structure utilizes LIFO order?');
      expect(html).toContain('Queue');
      expect(html).toContain('Stack');
      expect(html).toContain('Save Changes');
    });
  });

  describe('DeleteQuestionBankModal Component', () => {
    it('renders archival confirmation when item is referenced by examinations', () => {
      const referencedItem = sampleItems[0]!; // usageCount: 2
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <DeleteQuestionBankModal
              isOpen={true}
              item={referencedItem}
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Institutional Archival');
      expect(html).toContain('Archive Question Bank Item');
      expect(html).toContain('<strong>2 examination papers</strong>');
      expect(html).toContain('Confirm Archival');
    });

    it('renders permanent deletion confirmation when item is unreferenced', () => {
      const unreferencedItem = sampleItems[1]!; // usageCount: 0
      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <DeleteQuestionBankModal
              isOpen={true}
              item={unreferencedItem}
              onClose={vi.fn()}
              onSuccess={vi.fn()}
            />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('Destructive Action');
      expect(html).toContain('Delete Question Bank Item');
      expect(html).toContain('permanently delete this question');
      expect(html).toContain('Permanently Delete');
    });
  });
});
