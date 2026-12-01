import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ExamStatus,
  ExamType,
  QuestionDifficulty,
  QuestionType,
  ShowCorrectAnswers,
  type ExamDto,
  type QuestionDto,
} from '@exam-system/shared';
import { ExportQuestionModal } from '../ExportQuestionModal';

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

describe('ExportQuestionModal Component & Workflow', () => {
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
    id: 'exam-200',
    classId: 'class-1',
    courseId: 'course-cse101',
    termId: 'term-1',
    teacherId: 'teacher-1',
    title: 'CS101 Final Assessment',
    type: ExamType.FINAL,
    durationMinutes: 90,
    totalMarks: 50,
    status: ExamStatus.DRAFT,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: true,
    availableFrom: '2026-11-20T09:00:00.000Z',
    availableTo: '2026-11-20T12:00:00.000Z',
    course: {
      id: 'course-cse101',
      code: 'CSE-101',
      title: 'Introduction to Computer Science',
    },
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const sampleQuestion: QuestionDto = {
    id: 'q-export-1',
    examId: 'exam-200',
    order: 4,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'Which sorting algorithm has a worst-case time complexity of O(n^2)?',
    options: [
      { id: 'opt-1', text: 'Merge Sort' },
      { id: 'opt-2', text: 'Quick Sort' },
      { id: 'opt-3', text: 'Heap Sort' },
    ],
    correctAnswer: 'opt-2',
    explanation: 'Quick Sort degrades to O(n^2) when poor pivots are chosen.',
    points: 5,
    difficulty: QuestionDifficulty.MEDIUM,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const sampleTrueFalseQuestion: QuestionDto = {
    id: 'q-export-2',
    examId: 'exam-200',
    order: 5,
    type: QuestionType.TRUE_FALSE,
    prompt: 'HTTP is a stateless protocol.',
    correctAnswer: true,
    points: 2,
    difficulty: QuestionDifficulty.EASY,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  it('returns null when closed or exam/question is null', () => {
    const htmlClosed = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ExportQuestionModal
            isOpen={false}
            exam={sampleExam}
            question={sampleQuestion}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );
    expect(htmlClosed).toBe('');

    const htmlNullQuestion = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ExportQuestionModal
            isOpen={true}
            exam={sampleExam}
            question={null}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );
    expect(htmlNullQuestion).toBe('');
  });

  it('renders question preview, type, points, options, and archival notice for MCQ question', () => {
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ExportQuestionModal
            isOpen={true}
            exam={sampleExam}
            question={sampleQuestion}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Export Question to Bank');
    expect(html).toContain('CSE-101');
    expect(html).toContain('Question #4');
    expect(html).toContain('Which sorting algorithm has a worst-case time complexity of O(n^2)?');
    expect(html).toContain('Single Choice (MCQ)');
    expect(html).toContain('5 pts');
    expect(html).toContain('Merge Sort · Quick Sort · Heap Sort');
    expect(html).toContain('Repository Archival Notice');
    expect(html).toContain('Export to Question Bank');
  });

  it('renders answer key preview for True/False questions', () => {
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ExportQuestionModal
            isOpen={true}
            exam={sampleExam}
            question={sampleTrueFalseQuestion}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('HTTP is a stateless protocol.');
    expect(html).toContain('True / False');
    expect(html).toContain('2 pts');
    expect(html).toContain('Key:</strong> True');
  });

  it('renders tag input and target course in modal footer', () => {
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <ExportQuestionModal
            isOpen={true}
            exam={sampleExam}
            question={sampleQuestion}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Categorization Tags');
    expect(html).toContain('Target Course: <strong>CSE-101</strong>');
    expect(html).toContain('Add Tag');
    expect(html).toContain('Cancel');
  });
});

