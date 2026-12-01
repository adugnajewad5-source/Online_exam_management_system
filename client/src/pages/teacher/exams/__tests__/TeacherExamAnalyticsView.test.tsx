import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ExamAnalyticsDto,
  QuestionDifficulty,
  QuestionType,
} from '@exam-system/shared';
import { TeacherExamAnalyticsView } from '../TeacherExamAnalyticsView';
import { apiClient } from '../../../../lib/axios';

vi.mock('../../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('TeacherExamAnalyticsView Component', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const samplePopulatedAnalytics: ExamAnalyticsDto = {
    examId: 'exam-100',
    examTitle: 'Distributed Systems Final',
    totalMarks: 50,
    enrolledStudentsCount: 25,
    totalSubmissionsCount: 20,
    gradedSubmissionsCount: 18,
    pendingSubmissionsCount: 2,
    scoreStats: {
      mean: 38.5,
      median: 40.0,
      standardDeviation: 6.25,
      highest: 49,
      lowest: 22,
    },
    percentageStats: {
      mean: 77.0,
      median: 80.0,
      standardDeviation: 12.5,
      highest: 98.0,
      lowest: 44.0,
    },
    scoreDistribution: [
      { range: '0–49%', minPercent: 0, maxPercent: 49.99, count: 1, percentage: 5.56 },
      { range: '50–59%', minPercent: 50, maxPercent: 59.99, count: 2, percentage: 11.11 },
      { range: '60–69%', minPercent: 60, maxPercent: 69.99, count: 3, percentage: 16.67 },
      { range: '70–79%', minPercent: 70, maxPercent: 79.99, count: 4, percentage: 22.22 },
      { range: '80–89%', minPercent: 80, maxPercent: 89.99, count: 5, percentage: 27.78 },
      { range: '90–100%', minPercent: 90, maxPercent: 100, count: 3, percentage: 16.67 },
    ],
    letterGradeDistribution: [
      { grade: 'A', count: 3, percentage: 16.67 },
      { grade: 'B', count: 5, percentage: 27.78 },
      { grade: 'C', count: 4, percentage: 22.22 },
      { grade: 'D', count: 3, percentage: 16.67 },
      { grade: 'F', count: 3, percentage: 16.67 },
    ],
    passingThreshold: {
      configured: true,
      passingMarks: 30,
      passingPercentage: 60,
      passedCount: 15,
      failedCount: 3,
      passRate: 83.33,
    },
    questionMetrics: [
      {
        questionId: 'q-1',
        order: 1,
        prompt: 'Explain the Raft consensus algorithm leader election.',
        type: QuestionType.SHORT_ANSWER,
        difficulty: QuestionDifficulty.HARD,
        points: 20,
        attemptsCount: 18,
        fullCreditCount: 8,
        partialCreditCount: 6,
        zeroCreditCount: 4,
        unansweredCount: 0,
        averageMarksAwarded: 13.5,
        accuracyPercentage: 67.5,
      },
      {
        questionId: 'q-2',
        order: 2,
        prompt: 'Is two-phase commit non-blocking?',
        type: QuestionType.TRUE_FALSE,
        difficulty: QuestionDifficulty.MEDIUM,
        points: 10,
        attemptsCount: 18,
        fullCreditCount: 14,
        partialCreditCount: 0,
        zeroCreditCount: 4,
        unansweredCount: 0,
        averageMarksAwarded: 7.78,
        accuracyPercentage: 77.78,
      },
    ],
    hardestQuestions: [
      {
        questionId: 'q-1',
        order: 1,
        prompt: 'Explain the Raft consensus algorithm leader election.',
        type: QuestionType.SHORT_ANSWER,
        difficulty: QuestionDifficulty.HARD,
        points: 20,
        attemptsCount: 18,
        fullCreditCount: 8,
        partialCreditCount: 6,
        zeroCreditCount: 4,
        unansweredCount: 0,
        averageMarksAwarded: 13.5,
        accuracyPercentage: 67.5,
      },
    ],
  };

  it('renders loading state while analytics query is in flight', () => {
    // Return pending promise so query remains in loading state
    vi.mocked(apiClient.get).mockReturnValue(new Promise(() => {}));

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <TeacherExamAnalyticsView
            examId="exam-100"
            examTitle="Distributed Systems Final"
            totalMarks={50}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Loading class performance analytics...');
    expect(html).toContain('Aggregating grading totals and statistical distributions...');
  });

  it('renders empty/ungraded state when 0 submissions are graded yet', () => {
    const emptyAnalytics: ExamAnalyticsDto = {
      ...samplePopulatedAnalytics,
      gradedSubmissionsCount: 0,
      totalSubmissionsCount: 5,
      pendingSubmissionsCount: 5,
      scoreStats: { mean: 0, median: 0, standardDeviation: 0, highest: 0, lowest: 0 },
      percentageStats: { mean: 0, median: 0, standardDeviation: 0, highest: 0, lowest: 0 },
      hardestQuestions: [],
    };

    queryClient.setQueryData(['teacher', 'exam-analytics', 'exam-100'], emptyAnalytics);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <TeacherExamAnalyticsView
            examId="exam-100"
            examTitle="Distributed Systems Final"
            totalMarks={50}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('No Graded Submissions Available Yet');
    expect(html).toContain('Performance analytics, score distributions, and question accuracies will populate automatically');
    expect(html).toContain('Enrolled Students:');
    expect(html).toContain('Submissions Received:');
  });

  it('renders full populated analytics with mean, median, standard deviation, pass rate, and distribution', () => {
    queryClient.setQueryData(['teacher', 'exam-analytics', 'exam-100'], samplePopulatedAnalytics);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <TeacherExamAnalyticsView
            examId="exam-100"
            examTitle="Distributed Systems Final"
            totalMarks={50}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Class Performance Analytics');
    expect(html).toContain('38.5'); // mean score
    expect(html).toContain('77% avg');
    expect(html).toContain('Median: 80%');
    expect(html).toContain('σ = 6.25'); // standard deviation
    expect(html).toContain('83.33%'); // pass rate
    expect(html).toContain('15 passed, 3 failed');
    expect(html).toContain('Pass Mark: 30 pts');
    expect(html).toContain('Score Distribution (Percentage Bands)');
    expect(html).toContain('Letter Grade Breakdown');
    expect(html).toContain('Most Difficult Questions (Lowest Accuracy)');
    expect(html).toContain('Question-by-Question Performance Breakdown');
    expect(html).toContain('Explain the Raft consensus algorithm');
  });

  it('clearly indicates when passing threshold is not configured for an examination', () => {
    const analyticsWithoutPass: ExamAnalyticsDto = {
      ...samplePopulatedAnalytics,
      passingThreshold: {
        configured: false,
        passingMarks: null,
        passingPercentage: null,
        passedCount: null,
        failedCount: null,
        passRate: null,
      },
    };

    queryClient.setQueryData(['teacher', 'exam-analytics', 'exam-100'], analyticsWithoutPass);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <TeacherExamAnalyticsView
            examId="exam-100"
            examTitle="Distributed Systems Final"
            totalMarks={50}
          />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Not Configured');
    expect(html).toContain('Passing threshold is not defined for this examination.');
  });
});
