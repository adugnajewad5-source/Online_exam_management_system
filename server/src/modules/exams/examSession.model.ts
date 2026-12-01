import mongoose, { Schema } from 'mongoose';
import {
  SessionStatus,
  SubmissionType,
} from '@exam-system/shared';

export interface ExamSessionAnswer {
  questionId: string;
  value: unknown;
  savedAt: Date;
  version: number;
  flaggedForReview?: boolean;
  marksAwarded?: number;
  feedback?: string;
  gradedBy?: mongoose.Types.ObjectId;
  gradedAt?: Date;
  autoGraded?: boolean;
  isCorrect?: boolean;
  isUnanswered?: boolean;
  gradedVersion?: number;
  requiresFacultyReview?: boolean;
  isOrphaned?: boolean;
  gradingError?: string;
}

export interface ExamActivityLog {
  event: string;
  timestamp: Date;
  details?: string | undefined;
}

export interface ExamSessionDocument extends mongoose.Document {
  examId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  classId: mongoose.Types.ObjectId;
  status: SessionStatus;
  startedAt: Date;
  expiresAt: Date;
  submittedAt?: Date;
  submissionType?: SubmissionType;
  answeredCount?: number;
  answers: Map<string, ExamSessionAnswer>;
  questionOrder?: string[];
  activityLogs: ExamActivityLog[];
  clientIp?: string;
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const answerSchema = new Schema<ExamSessionAnswer>(
  {
    questionId: { type: String, required: true },
    value: { type: Schema.Types.Mixed, default: null },
    savedAt: { type: Date, required: true, default: Date.now },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    flaggedForReview: { type: Boolean, default: false },
    marksAwarded: {
      type: Number,
      min: 0,
    },
    feedback: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    gradedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    gradedAt: {
      type: Date,
    },
    autoGraded: {
      type: Boolean,
      default: false,
    },
    isCorrect: {
      type: Boolean,
    },
    isUnanswered: {
      type: Boolean,
      default: false,
    },
    gradedVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    requiresFacultyReview: {
      type: Boolean,
      default: false,
    },
    isOrphaned: {
      type: Boolean,
      default: false,
    },
    gradingError: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  { _id: false },
);

const activityLogSchema = new Schema<ExamActivityLog>(
  {
    event: { type: String, required: true },
    timestamp: { type: Date, required: true, default: Date.now },
    details: { type: String },
  },
  { _id: false },
);

const examSessionSchema = new Schema<ExamSessionDocument>(
  {
    examId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(SessionStatus),
      required: true,
      default: SessionStatus.ACTIVE,
      index: true,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    submittedAt: {
      type: Date,
    },
    submissionType: {
      type: String,
      enum: Object.values(SubmissionType),
    },
    answeredCount: {
      type: Number,
      min: 0,
    },
    answers: {
      type: Map,
      of: answerSchema,
      default: () => new Map(),
    },
    questionOrder: {
      type: [String],
      default: () => [],
    },
    activityLogs: {
      type: [activityLogSchema],
      default: () => [],
    },
    clientIp: {
      type: String,
    },
    userAgent: {
      type: String,
    },
  },
  { timestamps: true },
);

// One sitting per student per exam guaranteed by unique compound index
examSessionSchema.index(
  { examId: 1, studentId: 1 },
  { unique: true, name: 'unique_exam_student_session' },
);

examSessionSchema.index(
  { studentId: 1, status: 1 },
  { name: 'student_session_status_idx' },
);

export const ExamSession = mongoose.model<ExamSessionDocument>(
  'ExamSession',
  examSessionSchema,
);

