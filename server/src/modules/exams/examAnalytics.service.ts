import {
  type ExamAnalyticsDto,
  type ScoreDistributionBucket,
  type LetterGradeDistributionBucket,
  type QuestionAccuracyMetric,
  type ScoreStatistics,
  type ExamPassingThresholdAnalytics,
  type QuestionType,
  type QuestionDifficulty,
} from '@exam-system/shared';
import { calculateExamSessionTotals } from './autoGrading.service';
import { calculateLetterGrade } from './pdfGenerator';

export interface ExamAnalyticsInputExam {
  id?: string;
  _id?: unknown;
  title: string;
  totalMarks: number;
  passingMarks?: number | null | undefined;
  teacherId?: unknown;
  classId?: unknown;
}

export interface ExamAnalyticsInputQuestion {
  _id?: unknown;
  id?: string;
  order: number;
  prompt: string;
  type: QuestionType;
  difficulty: QuestionDifficulty;
  points: number;
}

export interface ExamAnalyticsInputSession {
  _id?: unknown;
  id?: string;
  answers: Map<string, {
    questionId: string;
    value?: unknown;
    marksAwarded?: number | undefined;
    isCorrect?: boolean | undefined;
    isUnanswered?: boolean | undefined;
    requiresFacultyReview?: boolean | undefined;
    gradingError?: string | undefined;
    autoGraded?: boolean | undefined;
    gradedBy?: unknown;
    gradedAt?: Date | undefined;
  }>;
  status?: string;
}

function calculateBasicStats(numbers: number[]): ScoreStatistics {
  if (numbers.length === 0) {
    return {
      mean: 0,
      median: 0,
      standardDeviation: 0,
      highest: 0,
      lowest: 0,
    };
  }

  const n = numbers.length;
  const sum = numbers.reduce((acc, val) => acc + val, 0);
  const mean = Math.round((sum / n) * 100) / 100;

  const sorted = [...numbers].sort((a, b) => a - b);
  let median = 0;
  if (n % 2 === 1) {
    median = sorted[Math.floor(n / 2)] ?? 0;
  } else {
    const mid1 = sorted[n / 2 - 1] ?? 0;
    const mid2 = sorted[n / 2] ?? 0;
    median = Math.round(((mid1 + mid2) / 2) * 100) / 100;
  }

  // Population standard deviation
  let varianceSum = 0;
  for (const val of numbers) {
    varianceSum += Math.pow(val - mean, 2);
  }
  const variance = varianceSum / n;
  const standardDeviation = Math.round(Math.sqrt(variance) * 100) / 100;

  const highest = sorted[sorted.length - 1] ?? 0;
  const lowest = sorted[0] ?? 0;

  return {
    mean,
    median,
    standardDeviation,
    highest,
    lowest,
  };
}

/**
 * Computes aggregated, privacy-conscious class performance analytics for an examination.
 * Does not expose student identities or correct answers.
 */
export function computeExamAnalytics(params: {
  exam: ExamAnalyticsInputExam;
  questions: ExamAnalyticsInputQuestion[];
  sessions: ExamAnalyticsInputSession[];
  enrolledStudentsCount: number;
}): ExamAnalyticsDto {
  const { exam, questions, sessions, enrolledStudentsCount } = params;

  const examId = String(exam.id || exam._id || '');
  const examTitle = exam.title || 'Untitled Exam';
  const totalMarks = exam.totalMarks || 0;

  // 1. Evaluate grading totals for each session using existing autoGrading rules
  const gradedSessions: ExamAnalyticsInputSession[] = [];
  const scores: number[] = [];
  const percentages: number[] = [];
  let passedCount = 0;
  let failedCount = 0;

  for (const session of sessions) {
    const totals = calculateExamSessionTotals(
      questions as any,
      session.answers as any,
      exam.passingMarks,
    );

    if (totals.isFullyGraded && !totals.hasIntegrityErrors && totals.totalScore !== null) {
      gradedSessions.push(session);
      scores.push(totals.totalScore);
      const pct = totals.percentage ?? 0;
      percentages.push(pct);

      if (totals.passed === true) {
        passedCount++;
      } else if (totals.passed === false) {
        failedCount++;
      }
    }
  }

  const gradedCount = gradedSessions.length;
  const totalSubmissionsCount = sessions.length;
  const pendingSubmissionsCount = Math.max(0, totalSubmissionsCount - gradedCount);

  // 2. Score & Percentage Statistics
  const scoreStats = calculateBasicStats(scores);
  const percentageStats = calculateBasicStats(percentages);

  // 3. Score Distribution Buckets (Standard Academic Bands)
  const scoreDistributionBuckets = [
    { range: '0–49%', minPercent: 0, maxPercent: 49.999 },
    { range: '50–59%', minPercent: 50, maxPercent: 59.999 },
    { range: '60–69%', minPercent: 60, maxPercent: 69.999 },
    { range: '70–79%', minPercent: 70, maxPercent: 79.999 },
    { range: '80–89%', minPercent: 80, maxPercent: 89.999 },
    { range: '90–100%', minPercent: 90, maxPercent: 100 },
  ];

  const scoreDistribution: ScoreDistributionBucket[] = scoreDistributionBuckets.map((bucket) => {
    let count = 0;
    for (const p of percentages) {
      if (p >= bucket.minPercent && p <= bucket.maxPercent) {
        count++;
      }
    }
    const pctOfClass = gradedCount > 0 ? Math.round((count / gradedCount) * 10000) / 100 : 0;
    return {
      range: bucket.range,
      minPercent: bucket.minPercent,
      maxPercent: bucket.maxPercent,
      count,
      percentage: pctOfClass,
    };
  });

  // 4. Letter Grade Distribution (A, B, C, D, F) using existing calculateLetterGrade
  const letterGrades = ['A', 'B', 'C', 'D', 'F'];
  const letterGradeCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  for (const p of percentages) {
    const grade = calculateLetterGrade(p);
    if (letterGradeCounts[grade] !== undefined) {
      letterGradeCounts[grade] = (letterGradeCounts[grade] ?? 0) + 1;
    }
  }

  const letterGradeDistribution: LetterGradeDistributionBucket[] = letterGrades.map((grade) => {
    const count = letterGradeCounts[grade] ?? 0;
    const pctOfClass = gradedCount > 0 ? Math.round((count / gradedCount) * 10000) / 100 : 0;
    return {
      grade,
      count,
      percentage: pctOfClass,
    };
  });

  // 5. Passing Threshold Analytics
  const hasPassingThreshold =
    typeof exam.passingMarks === 'number' &&
    Number.isFinite(exam.passingMarks) &&
    exam.passingMarks > 0;

  let passingThreshold: ExamPassingThresholdAnalytics;
  if (hasPassingThreshold) {
    const passRate =
      gradedCount > 0 ? Math.round((passedCount / gradedCount) * 10000) / 100 : 0;
    const passingPercentage =
      totalMarks > 0 ? Math.round(((exam.passingMarks as number) / totalMarks) * 10000) / 100 : 0;

    passingThreshold = {
      configured: true,
      passingMarks: exam.passingMarks,
      passingPercentage,
      passedCount,
      failedCount,
      passRate,
    };
  } else {
    passingThreshold = {
      configured: false,
      passingMarks: null,
      passingPercentage: null,
      passedCount: null,
      failedCount: null,
      passRate: null,
    };
  }

  // 6. Question-Level Accuracy Metrics
  const sortedQuestions = [...questions].sort((a, b) => a.order - b.order);
  const questionMetrics: QuestionAccuracyMetric[] = sortedQuestions.map((q) => {
    const qId = String(q._id || q.id || '');
    let totalMarksEarned = 0;
    let fullCreditCount = 0;
    let partialCreditCount = 0;
    let zeroCreditCount = 0;
    let unansweredCount = 0;
    let attemptsCount = 0;

    if (gradedCount > 0) {
      for (const s of gradedSessions) {
        const ans = s.answers.get(qId) || (q.id ? s.answers.get(q.id) : undefined);
        const isUnanswered =
          !ans ||
          ans.isUnanswered ||
          ans.value === null ||
          ans.value === undefined ||
          ans.value === '';

        if (isUnanswered) {
          unansweredCount++;
        } else {
          attemptsCount++;
        }

        const marks =
          typeof ans?.marksAwarded === 'number' && Number.isFinite(ans.marksAwarded)
            ? ans.marksAwarded
            : 0;

        totalMarksEarned += marks;

        if (marks >= q.points) {
          fullCreditCount++;
        } else if (marks > 0) {
          partialCreditCount++;
        } else {
          zeroCreditCount++;
        }
      }
    }

    const averageMarksAwarded =
      gradedCount > 0 ? Math.round((totalMarksEarned / gradedCount) * 100) / 100 : 0;
    const maxPossibleTotal = gradedCount * q.points;
    const accuracyPercentage =
      maxPossibleTotal > 0 ? Math.round((totalMarksEarned / maxPossibleTotal) * 10000) / 100 : 0;

    return {
      questionId: qId,
      order: q.order,
      prompt: q.prompt,
      type: q.type,
      difficulty: q.difficulty,
      points: q.points,
      attemptsCount,
      fullCreditCount,
      partialCreditCount,
      zeroCreditCount,
      unansweredCount,
      averageMarksAwarded,
      accuracyPercentage,
    };
  });

  // 7. Hardest Questions (Lowest accuracy percentage first, up to 5)
  const hardestQuestions: QuestionAccuracyMetric[] =
    gradedCount > 0
      ? [...questionMetrics]
          .sort((a, b) => a.accuracyPercentage - b.accuracyPercentage || a.order - b.order)
          .slice(0, 5)
      : [];

  return {
    examId,
    examTitle,
    totalMarks,
    enrolledStudentsCount,
    totalSubmissionsCount,
    gradedSubmissionsCount: gradedCount,
    pendingSubmissionsCount,
    scoreStats,
    percentageStats,
    scoreDistribution,
    letterGradeDistribution,
    passingThreshold,
    questionMetrics,
    hardestQuestions,
  };
}
