import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ExamStatus,
  ExamType,
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  ShowCorrectAnswers,
  type ExamDto,
  type QuestionDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
} from '@exam-system/shared';
import { ImportQuestionBankModal } from '../ImportQuestionBankModal';
import { QuestionManagerModal } from '../QuestionManagerModal';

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

describe('ImportQuestionBankModal Component & Workflow', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  const sampleExam: ExamDto = {
    id: 'exam-100',
    classId: 'class-1',
    courseId: 'course-cse101',
    termId: 'term-1',
    teacherId: 'teacher-1',
    title: 'CS101 Midterm Examination',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 10,
    passingMarks: 5,
    status: ExamStatus.DRAFT,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: true,
    availableFrom: '2026-11-15T09:00:00.000Z',
    availableTo: '2026-11-15T12:00:00.000Z',
    course: {
      id: 'course-cse101',
      code: 'CSE-101',
      title: 'Introduction to Computer Science',
    },
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const sampleExistingQuestions: QuestionDto[] = [
    {
      id: 'q-1',
      examId: 'exam-100',
      order: 1,
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Existing exam question 1',
      points: 5,
      difficulty: QuestionDifficulty.EASY,
      questionBankItemId: 'bank-item-1', // Already imported!
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
    {
      id: 'q-2',
      examId: 'exam-100',
      order: 2,
      type: QuestionType.TRUE_FALSE,
      prompt: 'Manual question without bank link',
      points: 5,
      difficulty: QuestionDifficulty.MEDIUM,
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
  ];

  const sampleBankItems: QuestionBankItemDto[] = [
    {
      id: 'bank-item-1',
      courseId: 'course-cse101',
      authorTeacherId: 'teacher-1',
      type: QuestionType.MCQ_SINGLE,
      prompt: 'What is the time complexity of binary search?',
      defaultPoints: 4,
      difficulty: QuestionDifficulty.EASY,
      tags: ['algorithms', 'search'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 1,
      correctAnswer: 'opt-1',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'bank-item-2',
      courseId: 'course-cse101',
      authorTeacherId: 'teacher-1',
      type: QuestionType.TRUE_FALSE,
      prompt: 'A stack is a FIFO data structure.',
      defaultPoints: 3,
      difficulty: QuestionDifficulty.EASY,
      tags: ['data-structures'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 0,
      correctAnswer: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'bank-item-3',
      courseId: 'course-cse101',
      authorTeacherId: 'teacher-2',
      type: QuestionType.SHORT_ANSWER,
      prompt: 'Define recursion in computer science.',
      defaultPoints: 5,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['recursion'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 0,
      correctAnswer: 'Self-referential function',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
  ];

  it('returns null when closed or exam is null', () => {
    const htmlClosed = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={false}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );
    expect(htmlClosed).toBe('');

    const htmlNullExam = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={null}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );
    expect(htmlNullExam).toBe('');
  });

  it('renders modal header, course context, search, and type/difficulty filter controls', () => {
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Import from Question Bank');
    expect(html).toContain('CSE-101');
    expect(html).toContain('Introduction to Computer Science');
    expect(html).toContain('Search prompt or tags');
    expect(html).toContain('All Question Types');
    expect(html).toContain('All Difficulties');
    expect(html).toContain('Selected: <strong>0</strong> of <strong>50 max</strong> items');
  });

  it('renders loading state when bank items query is pending', () => {
    // When no query data is seeded in queryClient, the query starts in pending state
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Loading Question Bank repository');
  });

  it('renders empty state when course question bank has zero items', () => {
    const mockResponse: QuestionBankListResponseDto = {
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
    };

    const queryKey = [
      'teacher',
      'question-bank',
      {
        courseId: 'course-cse101',
        status: QuestionBankItemStatus.ACTIVE,
        type: 'all',
        difficulty: 'all',
        tag: 'all',
        search: '',
        page: 1,
        limit: 20,
      },
    ];
    queryClient.setQueryData(queryKey, mockResponse);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('No active Question Bank items found');
  });

  it('renders populated item cards, metadata, default points, tags, and identifies already-imported items', () => {
    const mockResponse: QuestionBankListResponseDto = {
      items: sampleBankItems,
      pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
    };

    const queryKey = [
      'teacher',
      'question-bank',
      {
        courseId: 'course-cse101',
        status: QuestionBankItemStatus.ACTIVE,
        type: 'all',
        difficulty: 'all',
        tag: 'all',
        search: '',
        page: 1,
        limit: 20,
      },
    ];
    queryClient.setQueryData(queryKey, mockResponse);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    // Prompt content
    expect(html).toContain('What is the time complexity of binary search?');
    expect(html).toContain('A stack is a FIFO data structure.');
    expect(html).toContain('Define recursion in computer science.');

    // Points badges using defaultPoints
    expect(html).toContain('4 pts');
    expect(html).toContain('3 pts');
    expect(html).toContain('5 pts');

    // Tags
    expect(html).toContain('#algorithms');
    expect(html).toContain('#search');
    expect(html).toContain('#data-structures');
    expect(html).toContain('#recursion');

    // Already imported identification for bank-item-1
    expect(html).toContain('✓ Already in Exam');
  });

  it('renders pagination controls when totalPages > 1', () => {
    const mockMultiPageResponse: QuestionBankListResponseDto = {
      items: sampleBankItems,
      pagination: { page: 1, limit: 2, total: 5, totalPages: 3 },
    };

    const queryKey = [
      'teacher',
      'question-bank',
      {
        courseId: 'course-cse101',
        status: QuestionBankItemStatus.ACTIVE,
        type: 'all',
        difficulty: 'all',
        tag: 'all',
        search: '',
        page: 1,
        limit: 20,
      },
    ];
    queryClient.setQueryData(queryKey, mockMultiPageResponse);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ImportQuestionBankModal
            isOpen={true}
            exam={sampleExam}
            existingQuestions={sampleExistingQuestions}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Page <strong>1</strong> of <strong>3</strong>');
    expect(html).toContain('Next →');
  });

  describe('QuestionManagerModal Integration with Import & Export Features', () => {
    it('renders "📥 Import from Bank" button in QuestionManagerModal toolbar when isDraft is true', () => {
      queryClient.setQueryData(['teacher', 'exams', sampleExam.id], {
        ...sampleExam,
        questions: sampleExistingQuestions,
      });

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <QuestionManagerModal isOpen={true} exam={sampleExam} onClose={vi.fn()} />
          </QueryClientProvider>,
        ),
      );

      expect(html).toContain('📥 Import from Bank');
      expect(html).toContain('+ Add Question');
    });

    it('hides "📥 Import from Bank" and "+ Add Question" buttons when exam is not in DRAFT status', () => {
      const scheduledExam: ExamDto = {
        ...sampleExam,
        status: ExamStatus.SCHEDULED,
      };
      queryClient.setQueryData(['teacher', 'exams', scheduledExam.id], {
        ...scheduledExam,
        questions: sampleExistingQuestions,
      });

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <QuestionManagerModal isOpen={true} exam={scheduledExam} onClose={vi.fn()} />
          </QueryClientProvider>,
        ),
      );

      expect(html).not.toContain('📥 Import from Bank');
      expect(html).not.toContain('+ Add Question');
      expect(html).toContain('🔒 <strong>Question Bank Locked:</strong>');
    });

    it('renders "🏛️ In Question Bank" badge on questions with questionBankItemId and hides export action', () => {
      queryClient.setQueryData(['teacher', 'exams', sampleExam.id], {
        ...sampleExam,
        questions: sampleExistingQuestions,
      });

      const html = cleanHtml(
        ReactDOMServer.renderToString(
          <QueryClientProvider client={queryClient}>
            <QuestionManagerModal isOpen={true} exam={sampleExam} onClose={vi.fn()} />
          </QueryClientProvider>,
        ),
      );

      // Question 1 has questionBankItemId -> displays badge
      expect(html).toContain('🏛️ In Question Bank');

      // Question 2 has no questionBankItemId -> displays export button
      expect(html).toContain('📤 Export');
    });
  });
});

