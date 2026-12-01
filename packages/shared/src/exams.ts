import {
  ExamStatus,
  ExamType,
  QuestionDifficulty,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  SubmissionType,
} from './statuses';
import { type QuestionImageDto } from './questionBank';

export interface QuestionOptionDto {
  id: string;
  text: string;
}

export interface QuestionDto {
  id: string;
  examId: string;
  order: number;
  type: QuestionType;
  prompt: string;
  options?: QuestionOptionDto[];
  correctAnswer?: unknown; // Teacher/admin only; stripped for students
  explanation?: string;    // Teacher/admin only; stripped for students
  points: number;
  difficulty: QuestionDifficulty;
  questionBankItemId?: string | undefined;
  image?: QuestionImageDto | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface ExamStatusHistoryDto {
  fromStatus: ExamStatus;
  toStatus: ExamStatus;
  changedBy: string;
  changedByName?: string;
  changedByEmail?: string;
  changedAt: string;
  reason: string;
}

export interface ExamSessionStatsDto {
  totalSessions: number;
  activeSessions: number;
  submittedSessions: number;
  expiredSessions: number;
  gradedSessions?: number;
}

export interface ExamDto {
  id: string;
  classId: string;
  courseId: string;
  termId: string;
  teacherId: string;
  title: string;
  description?: string;
  instructions?: string;
  type: ExamType;
  durationMinutes: number;
  totalMarks: number;
  passingMarks?: number;
  availableFrom: string;
  availableTo: string;
  status: ExamStatus;
  showCorrectAnswers: ShowCorrectAnswers;
  shuffleQuestions: boolean;
  questionCount?: number;
  statusHistory?: ExamStatusHistoryDto[];
  sessionStats?: ExamSessionStatsDto;
  class?: {
    id: string;
    sectionCode: string;
    capacity: number;
    enrolledCount: number;
  };
  course?: {
    id: string;
    code: string;
    title: string;
    department?: string;
  };
  term?: {
    id: string;
    code: string;
    name: string;
    isCurrent?: boolean;
  };
  teacher?: {
    id: string;
    name: string;
    email: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ExamDetailDto extends ExamDto {
  questions: QuestionDto[];
}

export interface AdminExamSummaryDto extends ExamDto {
  sessionStats?: ExamSessionStatsDto;
}

export interface AdminExamOversightResponseDto {
  items: AdminExamSummaryDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminUpdateExamStatusDto {
  status: ExamStatus;
  expectedCurrentStatus: ExamStatus;
  reason: string;
}

export interface AdminExamAuditHistoryResponseDto {
  examId: string;
  examTitle: string;
  currentStatus: ExamStatus;
  history: ExamStatusHistoryDto[];
}

export interface AdminStudentSessionItemDto {
  id: string;
  examId: string;
  studentId: string;
  student?: {
    id: string;
    name: string;
    email: string;
    studentFid?: string;
  };
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt?: string;
  submissionType?: SubmissionType;
  answeredCount: number;
  totalQuestions: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminExamSessionsResponseDto {
  examId: string;
  examTitle: string;
  items: AdminStudentSessionItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  sessionStats: ExamSessionStatsDto;
}

export interface CreateExamDto {
  classId: string;
  title: string;
  description?: string;
  instructions?: string;
  type: ExamType;
  durationMinutes: number;
  passingMarks?: number;
  availableFrom: string;
  availableTo: string;
  showCorrectAnswers?: ShowCorrectAnswers;
  shuffleQuestions?: boolean;
}

export interface UpdateExamDto {
  title?: string;
  description?: string;
  instructions?: string;
  type?: ExamType;
  durationMinutes?: number;
  passingMarks?: number;
  availableFrom?: string;
  availableTo?: string;
  showCorrectAnswers?: ShowCorrectAnswers;
  shuffleQuestions?: boolean;
}

export interface CreateQuestionDto {
  order?: number;
  type: QuestionType;
  prompt: string;
  options?: QuestionOptionDto[];
  correctAnswer: unknown;
  explanation?: string;
  points?: number;
  difficulty?: QuestionDifficulty;
}

export interface UpdateQuestionDto {
  order?: number;
  type?: QuestionType;
  prompt?: string;
  options?: QuestionOptionDto[];
  correctAnswer?: unknown;
  explanation?: string;
  points?: number;
  difficulty?: QuestionDifficulty;
}

export interface ExamSessionAnswerDto {
  questionId: string;
  value: unknown;
  savedAt: string;
  version?: number;
  flaggedForReview?: boolean;
}

export interface ExamSessionDto {
  id: string;
  examId: string;
  studentId: string;
  classId: string;
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt?: string;
  submissionType?: SubmissionType;
  answeredCount?: number;
  answers?: Record<string, ExamSessionAnswerDto>;
  questionOrder?: string[];
  createdAt: string;
  updatedAt: string;
}

export const MAX_BATCH_SAVE_ANSWERS = 50;

export interface SaveExamAnswerDto {
  questionId: string;
  value: unknown;
  clientVersion: number;
  flaggedForReview?: boolean;
}

export interface SaveExamAnswerResponseDto {
  questionId: string;
  version: number;
  savedAt: string;
  answeredCount: number;
  serverTime: string;
}

export interface BatchSaveAnswersItemDto {
  questionId: string;
  value: unknown;
  clientVersion: number;
  flaggedForReview?: boolean;
}

export interface BatchSaveAnswersDto {
  answers: BatchSaveAnswersItemDto[];
}

export type BatchSaveStatus = 'saved' | 'conflict' | 'rejected';

export interface BatchSaveAnswersResultItemDto {
  questionId: string;
  status: BatchSaveStatus;
  version?: number;
  savedAt?: string;
  currentVersion?: number;
  error?: string;
}

export interface BatchSaveAnswersResponseDto {
  results: BatchSaveAnswersResultItemDto[];
  answeredCount: number;
  serverTime: string;
}

export interface SubmitExamSessionResponseDto {
  id: string;
  examId: string;
  status: SessionStatus;
  submittedAt: string;
  submissionType: SubmissionType;
  answeredCount: number;
  totalQuestions: number;
}

export interface ExamSessionSyncResponseDto {
  id: string;
  status: SessionStatus;
  expiresAt: string;
  serverTime: string;
  answeredCount: number;
  submissionType?: SubmissionType;
}

export type StudentSittingStatus =
  | 'not_started'
  | 'active'
  | 'submitted'
  | 'expired'
  | 'missed';

export interface StudentExamSummaryDto {
  id: string;
  classId: string;
  courseId: string;
  termId: string;
  teacherId: string;
  title: string;
  description?: string | undefined;
  instructions?: string | undefined;
  type: ExamType;
  durationMinutes: number;
  totalMarks: number;
  passingMarks?: number | undefined;
  availableFrom: string;
  availableTo: string;
  status: ExamStatus;
  course?:
    | {
        id: string;
        code: string;
        title: string;
        department?: string | undefined;
      }
    | undefined;
  class?:
    | {
        id: string;
        sectionCode: string;
      }
    | undefined;
  term?:
    | {
        id: string;
        code: string;
        name: string;
      }
    | undefined;
  teacher?:
    | {
        id: string;
        name: string;
        email: string;
      }
    | undefined;
  questionCount: number;
  sittingStatus: StudentSittingStatus;
  session?:
    | {
        id: string;
        status: SessionStatus;
        startedAt: string;
        expiresAt: string;
        submittedAt?: string | undefined;
        submissionType?: SubmissionType | undefined;
        answeredCount: number;
      }
    | undefined;
}

export interface StudentExamDiscoveryResponseDto {
  items: StudentExamSummaryDto[];
  total: number;
}

export interface StudentQuestionImageDto {
  url: string;
  altText?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
}

export interface StudentQuestionDto {
  id: string;
  order: number;
  type: QuestionType;
  prompt: string;
  options?: QuestionOptionDto[] | undefined;
  points: number;
  difficulty: QuestionDifficulty;
  image?: StudentQuestionImageDto | undefined;
}

export interface StudentSessionDetailsDto {
  session: {
    id: string;
    examId: string;
    status: SessionStatus;
    startedAt: string;
    expiresAt: string;
    submittedAt?: string | undefined;
    submissionType?: SubmissionType | undefined;
    answeredCount: number;
    totalQuestions: number;
    serverTime: string;
  };
  questions: StudentQuestionDto[];
  answers: Record<string, ExamSessionAnswerDto>;
}

// ── Grading & Results Contracts (Stage 4) ───────────────────────────────────

export interface ExamSessionGradingAnswerDto extends ExamSessionAnswerDto {
  marksAwarded?: number | undefined;
  feedback?: string | undefined;
  gradedBy?: string | undefined;
  gradedAt?: string | undefined;
  autoGraded?: boolean | undefined;
  isCorrect?: boolean | undefined;
  isUnanswered?: boolean | undefined;
  gradedVersion?: number | undefined;
  requiresFacultyReview?: boolean | undefined;
  isOrphaned?: boolean | undefined;
  gradingError?: string | undefined;
}

export interface GradeQuestionDto {
  questionId: string;
  marksAwarded: number;
  feedback?: string | undefined;
  expectedGradedVersion: number;
}

export interface GradeSessionAnswersDto {
  grades: GradeQuestionDto[];
}

export interface GradingRosterItemDto {
  sessionId: string;
  studentId: string;
  studentFid: string;
  studentName: string;
  sessionStatus: SessionStatus;
  submissionType?: SubmissionType | undefined;
  submittedAt?: string | undefined;
  totalQuestions: number;
  objectiveQuestionsCount: number;
  subjectiveQuestionsCount: number;
  pendingSubjectiveCount: number;
  objectiveScore: number;
  totalScore?: number | undefined;
  isFullyGraded: boolean;
  hasIntegrityErrors?: boolean | undefined;
  activityCount?: number | undefined;
}

export interface ExamGradingRosterResponseDto {
  examId: string;
  examTitle: string;
  totalMarks: number;
  passingMarks?: number | null | undefined;
  status: ExamStatus;
  totalSessions: number;
  gradedSessionsCount: number;
  pendingSessionsCount: number;
  isGradingComplete: boolean;
  hasIntegrityErrors: boolean;
  items: GradingRosterItemDto[];
}

export interface TeacherGradingQuestionItemDto {
  questionId: string;
  order: number;
  type: QuestionType;
  prompt: string;
  points: number;
  options?: QuestionOptionDto[] | undefined;
  correctAnswer?: unknown;
  explanation?: string | undefined;
  studentAnswer: unknown;
  savedAt?: string | undefined;
  answerVersion?: number | undefined;
  marksAwarded?: number | undefined;
  feedback?: string | undefined;
  gradedBy?: string | undefined;
  gradedAt?: string | undefined;
  gradedVersion: number;
  autoGraded?: boolean | undefined;
  isCorrect?: boolean | undefined;
  isUnanswered?: boolean | undefined;
  requiresFacultyReview?: boolean | undefined;
  image?: StudentQuestionImageDto | undefined;
}

export interface TeacherGradingSessionDetailDto {
  sessionId: string;
  examId: string;
  examTitle: string;
  totalMarks: number;
  passingMarks?: number | null | undefined;
  examStatus: ExamStatus;
  studentId: string;
  studentFid: string;
  studentName: string;
  sessionStatus: SessionStatus;
  submissionType?: SubmissionType | undefined;
  startedAt: string;
  submittedAt?: string | undefined;
  totalQuestions: number;
  objectiveQuestionsCount: number;
  subjectiveQuestionsCount: number;
  pendingSubjectiveCount: number;
  objectiveScore: number;
  totalScore?: number | undefined;
  isFullyGraded: boolean;
  hasIntegrityErrors: boolean;
  activityCount?: number | undefined;
  activityLogs?: ExamActivityLogDto[] | undefined;
  questions: TeacherGradingQuestionItemDto[];
}

export interface GradeSessionAnswersResponseDto {
  sessionId: string;
  updatedAnswers: Array<{
    questionId: string;
    marksAwarded: number;
    feedback?: string | undefined;
    gradedVersion: number;
    gradedAt: string;
  }>;
  totalScore?: number | undefined;
  isFullyGraded: boolean;
  pendingSubjectiveCount: number;
}

export interface SubmitGradingResponseDto {
  examId: string;
  status: ExamStatus;
  previousStatus: ExamStatus;
  gradedSessionsCount: number;
  submittedBy: string;
  submittedAt: string;
}

export interface StudentExamResultSummaryDto {
  examId: string;
  examTitle: string;
  courseCode?: string | undefined;
  courseTitle?: string | undefined;
  sectionCode?: string | undefined;
  totalScore: number;
  totalPossibleMarks: number;
  percentage: number;
  letterGrade?: string | undefined;
  passed: boolean | null;
  passingMarks?: number | null | undefined;
  publishedAt: string;
  submittedAt: string;
  submissionType?: SubmissionType | undefined;
}

export interface StudentExamResultsResponseDto {
  items: StudentExamResultSummaryDto[];
  total: number;
}

export interface StudentQuestionResultItemDto {
  questionId: string;
  order: number;
  type: QuestionType;
  prompt: string;
  points: number;
  marksAwarded: number;
  isCorrect?: boolean | undefined;
  isUnanswered: boolean;
  studentAnswer: unknown;
  feedback?: string | undefined;
  options?: QuestionOptionDto[] | undefined;
  correctAnswer?: unknown;
  explanation?: string | undefined;
  image?: StudentQuestionImageDto | undefined;
}

export interface StudentExamResultDto {
  examId: string;
  examTitle: string;
  courseCode?: string | undefined;
  courseTitle?: string | undefined;
  sectionCode?: string | undefined;
  totalScore: number;
  totalPossibleMarks: number;
  percentage: number;
  letterGrade?: string | undefined;
  passed: boolean | null;
  passingMarks?: number | null | undefined;
  publishedAt: string;
  submittedAt?: string | undefined;
  submissionType?: SubmissionType | undefined;
  canViewAnswerKey: boolean;
  answerKeyAvailableAt?: string | undefined;
  questions?: StudentQuestionResultItemDto[] | undefined;
}

export interface ExamResultCorrectionDto {
  correctionId: string;
  examId: string;
  studentId: string;
  sessionId: string;
  questionId: string;
  previousMarks: number;
  newMarks: number;
  previousTotalScore: number;
  newTotalScore: number;
  previousPercentage: number;
  newPercentage: number;
  previousPassed: boolean | null;
  newPassed: boolean | null;
  correctedBy: string;
  reason: string;
  correctedAt: string;
}

export interface ImportBankQuestionsResponseDto {
  importedCount: number;
  questions: QuestionDto[];
}

// ── Exam Activity Telemetry Contracts (Stage 8 — Task 5) ─────────────────────

export const ExamActivityEventType = {
  TAB_HIDDEN: 'TAB_HIDDEN',
  WINDOW_BLUR: 'WINDOW_BLUR',
  WINDOW_FOCUS: 'WINDOW_FOCUS',
} as const;
export type ExamActivityEventType =
  (typeof ExamActivityEventType)[keyof typeof ExamActivityEventType];

export interface ExamActivityLogDto {
  event: ExamActivityEventType | string;
  timestamp: string;
  details?: string | undefined;
}

export interface RecordActivityEventDto {
  eventType: ExamActivityEventType;
  clientTimestamp?: string | undefined;
  details?: string | undefined;
}

export interface RecordActivityBatchDto {
  events: RecordActivityEventDto[];
}

export interface RecordActivityResponseDto {
  recordedCount: number;
  totalActivityCount: number;
  serverTime: string;
}

// ── Teacher Class Performance Analytics Contracts (Stage 8 — Task 6) ────────

export interface ScoreDistributionBucket {
  range: string;
  minPercent: number;
  maxPercent: number;
  count: number;
  percentage: number;
}

export interface LetterGradeDistributionBucket {
  grade: string;
  count: number;
  percentage: number;
}

export interface QuestionAccuracyMetric {
  questionId: string;
  order: number;
  prompt: string;
  type: QuestionType;
  difficulty: QuestionDifficulty;
  points: number;
  attemptsCount: number;
  fullCreditCount: number;
  partialCreditCount: number;
  zeroCreditCount: number;
  unansweredCount: number;
  averageMarksAwarded: number;
  accuracyPercentage: number;
}

export interface ScoreStatistics {
  mean: number;
  median: number;
  standardDeviation: number;
  highest: number;
  lowest: number;
}

export interface ExamPassingThresholdAnalytics {
  configured: boolean;
  passingMarks?: number | null | undefined;
  passingPercentage?: number | null | undefined;
  passedCount?: number | null | undefined;
  failedCount?: number | null | undefined;
  passRate?: number | null | undefined;
}

export interface ExamAnalyticsDto {
  examId: string;
  examTitle: string;
  totalMarks: number;
  enrolledStudentsCount: number;
  totalSubmissionsCount: number;
  gradedSubmissionsCount: number;
  pendingSubmissionsCount: number;
  scoreStats: ScoreStatistics;
  percentageStats: ScoreStatistics;
  scoreDistribution: ScoreDistributionBucket[];
  letterGradeDistribution: LetterGradeDistributionBucket[];
  passingThreshold: ExamPassingThresholdAnalytics;
  questionMetrics: QuestionAccuracyMetric[];
  hardestQuestions: QuestionAccuracyMetric[];
}





