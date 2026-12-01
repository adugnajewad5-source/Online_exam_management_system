import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  QuestionType,
  SubmissionType,
  type StudentExamResultDto,
} from '@exam-system/shared';
import { StudentExamResultModal } from '../StudentExamResultModal';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('StudentExamResultModal Component', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  const sampleResult: StudentExamResultDto = {
    examId: 'exam-1',
    examTitle: 'Advanced Distributed Systems Midterm',
    courseCode: 'CS-401',
    courseTitle: 'Distributed Systems',
    sectionCode: 'SEC-01',
    totalScore: 42,
    totalPossibleMarks: 50,
    percentage: 84,
    passed: true,
    passingMarks: 25,
    publishedAt: '2026-11-04T12:00:00.000Z',
    submittedAt: '2026-11-03T10:00:00.000Z',
    submissionType: SubmissionType.MANUAL,
    canViewAnswerKey: true,
    questions: [
      {
        questionId: 'q-1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What does the CAP theorem state?',
        points: 10,
        marksAwarded: 10,
        isCorrect: true,
        isUnanswered: false,
        studentAnswer: 'opt-1',
        correctAnswer: 'opt-1',
        explanation: 'CAP theorem balances Consistency, Availability, and Partition tolerance.',
      },
      {
        questionId: 'q-2',
        order: 2,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Explain Paxos consensus in two sentences.',
        points: 20,
        marksAwarded: 16,
        isCorrect: true,
        isUnanswered: false,
        studentAnswer: 'Proposers prepare and accept values across a quorum of acceptors.',
        feedback: 'Solid summary, could mention learner nodes.',
        correctAnswer: 'Two-phase consensus: Prepare/Promise and Propose/Accept across majority quorums.',
        explanation: 'Focus on quorum intersection guarantees.',
      },
      {
        questionId: 'q-3',
        order: 3,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Describe Vector Clocks.',
        points: 20,
        marksAwarded: 0,
        isCorrect: false,
        isUnanswered: true,
        studentAnswer: null,
        correctAnswer: 'Logical clocks maintaining an array of clocks per node.',
        explanation: 'Allows partial ordering of events in distributed systems.',
      },
    ],
  };

  function renderModal(props: {
    examId: string | null;
    isOpen: boolean;
    onClose?: () => void;
  }): string {
    const rawHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <StudentExamResultModal
          examId={props.examId}
          isOpen={props.isOpen}
          onClose={props.onClose ?? vi.fn()}
        />
      </QueryClientProvider>,
    );
    return cleanHtml(rawHtml);
  }

  it('renders nothing when isOpen is false', () => {
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], sampleResult);
    const html = renderModal({ examId: 'exam-1', isOpen: false });
    expect(html).toBe('');
  });

  it('renders nothing when examId is null', () => {
    const html = renderModal({ examId: null, isOpen: true });
    expect(html).toBe('');
  });

  it('renders score overview, pass badge, and course context when exam is passed', () => {
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], sampleResult);
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).toContain('Advanced Distributed Systems Midterm');
    expect(html).toContain('CS-401');
    expect(html).toContain('Distributed Systems');
    expect(html).toContain('Section SEC-01');
    expect(html).toContain('42 / 50');
    expect(html).toContain('84%');
    expect(html).toContain('Passed');
    expect(html).toContain('25 pts');
  });

  it('renders Did Not Pass badge when passed is false', () => {
    const failedResult: StudentExamResultDto = {
      ...sampleResult,
      totalScore: 18,
      percentage: 36,
      passed: false,
    };
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], failedResult);
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).toContain('18 / 50');
    expect(html).toContain('36%');
    expect(html).toContain('Did Not Pass');
  });

  it('omits pass/fail badge when passed is null (no passing threshold configured)', () => {
    const noThresholdResult: StudentExamResultDto = {
      ...sampleResult,
      passingMarks: undefined,
      passed: null,
    };
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], noThresholdResult);
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).not.toContain('Did Not Pass');
    expect(html).not.toContain('>Passed<');
    expect(html).toContain('No threshold');
  });

  it('renders released answer key and explanations when canViewAnswerKey is true', () => {
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], sampleResult);
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).toContain('Correct Answer:');
    expect(html).toContain('CAP theorem balances Consistency, Availability, and Partition tolerance.');
    expect(html).toContain('Instructor Feedback:');
    expect(html).toContain('Solid summary, could mention learner nodes.');
    expect(html).toContain('(No answer submitted)');
  });

  it('withholds answer key and renders policy notice when canViewAnswerKey is false', () => {
    const withheldResult: StudentExamResultDto = {
      ...sampleResult,
      canViewAnswerKey: false,
      questions: (sampleResult.questions ?? []).map((q) => ({
        ...q,
        correctAnswer: undefined,
        explanation: undefined,
      })),
    };
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], withheldResult);
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).toContain('Answer Key Withheld:');
    expect(html).not.toContain('CAP theorem balances Consistency');
  });

  it('renders official result slip download action when results are loaded', () => {
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], {
      ...sampleResult,
      letterGrade: 'B',
    });
    const html = renderModal({ examId: 'exam-1', isOpen: true });

    expect(html).toContain('Download Result Slip (PDF)');
    expect(html).toContain('aria-label="Download Official Result Slip as PDF"');
    expect(html).toContain('Letter Grade');
    expect(html).toContain('>B<');
  });

  it('maintains consistent hook execution across closed and open states with and without examId', () => {
    queryClient.setQueryData(['student', 'my-result', 'exam-1'], sampleResult);

    expect(renderModal({ examId: null, isOpen: false })).toBe('');
    expect(renderModal({ examId: null, isOpen: true })).toBe('');
    expect(renderModal({ examId: 'exam-1', isOpen: false })).toBe('');

    const openHtml = renderModal({ examId: 'exam-1', isOpen: true });
    expect(openHtml).toContain('Advanced Distributed Systems Midterm');

    expect(renderModal({ examId: 'exam-1', isOpen: false })).toBe('');
  });
});
