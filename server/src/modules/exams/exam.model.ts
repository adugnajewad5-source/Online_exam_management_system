import mongoose, { Schema } from 'mongoose';
import {
  ExamStatus,
  ExamType,
  ShowCorrectAnswers,
} from '@exam-system/shared';

export interface ExamStatusHistoryRecord {
  fromStatus: ExamStatus;
  toStatus: ExamStatus;
  changedBy: mongoose.Types.ObjectId;
  changedAt: Date;
  reason: string;
}

export interface ExamDocument extends mongoose.Document {
  classId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  termId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  instructions?: string;
  type: ExamType;
  durationMinutes: number;
  totalMarks: number;
  passingMarks?: number;
  availableFrom: Date;
  availableTo: Date;
  status: ExamStatus;
  showCorrectAnswers: ShowCorrectAnswers;
  shuffleQuestions: boolean;
  statusHistory?: ExamStatusHistoryRecord[];
  createdAt: Date;
  updatedAt: Date;
}

const examStatusHistorySchema = new Schema<ExamStatusHistoryRecord>(
  {
    fromStatus: {
      type: String,
      enum: Object.values(ExamStatus),
      required: true,
    },
    toStatus: {
      type: String,
      enum: Object.values(ExamStatus),
      required: true,
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 1000,
    },
  },
  { _id: false },
);

const examSchema = new Schema<ExamDocument>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
      index: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
      index: true,
    },
    termId: {
      type: Schema.Types.ObjectId,
      ref: 'AcademicTerm',
      required: true,
      index: true,
    },
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    instructions: {
      type: String,
      trim: true,
      maxlength: 5000,
    },
    type: {
      type: String,
      enum: Object.values(ExamType),
      required: true,
      default: ExamType.QUIZ,
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 5,
      max: 360,
    },
    totalMarks: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    passingMarks: {
      type: Number,
      min: 0,
    },
    availableFrom: {
      type: Date,
      required: true,
    },
    availableTo: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(ExamStatus),
      required: true,
      default: ExamStatus.DRAFT,
      index: true,
    },
    showCorrectAnswers: {
      type: String,
      enum: Object.values(ShowCorrectAnswers),
      required: true,
      default: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    },
    shuffleQuestions: {
      type: Boolean,
      required: true,
      default: false,
    },
    statusHistory: {
      type: [examStatusHistorySchema],
      default: () => [],
    },
  },
  { timestamps: true },
);

examSchema.index(
  { classId: 1, status: 1 },
  { name: 'class_status_idx' },
);

examSchema.index(
  { teacherId: 1, createdAt: -1 },
  { name: 'teacher_exams_idx' },
);

examSchema.index(
  { availableFrom: 1, availableTo: 1, status: 1 },
  { name: 'availability_status_idx' },
);

export const Exam = mongoose.model<ExamDocument>('Exam', examSchema);

