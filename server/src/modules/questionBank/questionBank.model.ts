import mongoose, { Schema } from 'mongoose';
import {
  QuestionDifficulty,
  QuestionType,
  QuestionBankItemStatus,
} from '@exam-system/shared';

export interface QuestionBankOption {
  id: string;
  text: string;
}

export interface QuestionImageAttachment {
  url: string;
  publicId: string;
  filename?: string | undefined;
  format?: string | undefined;
  sizeBytes?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  altText?: string | undefined;
}

export interface QuestionBankItemDocument extends mongoose.Document {
  courseId: mongoose.Types.ObjectId;
  authorTeacherId: mongoose.Types.ObjectId;
  lastModifiedBy?: mongoose.Types.ObjectId;
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOption[];
  correctAnswer: unknown;
  explanation?: string;
  defaultPoints: number;
  difficulty: QuestionDifficulty;
  tags: string[];
  status: QuestionBankItemStatus;
  version: number;
  usageCount: number;
  sourceExamId?: mongoose.Types.ObjectId;
  sourceQuestionId?: mongoose.Types.ObjectId;
  image?: QuestionImageAttachment | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const questionBankOptionSchema = new Schema<QuestionBankOption>(
  {
    id: { type: String, required: true, trim: true },
    text: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
  },
  { _id: false },
);

const questionImageSchema = new Schema<QuestionImageAttachment>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
    filename: { type: String, trim: true },
    format: { type: String, trim: true },
    sizeBytes: { type: Number, min: 0 },
    width: { type: Number },
    height: { type: Number },
    altText: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false },
);

export const questionBankItemSchema = new Schema<QuestionBankItemDocument>(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
      index: true,
    },
    authorTeacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    lastModifiedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: undefined,
    },
    type: {
      type: String,
      enum: Object.values(QuestionType),
      required: true,
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 10000,
    },
    options: {
      type: [questionBankOptionSchema],
      default: undefined,
    },
    correctAnswer: {
      type: Schema.Types.Mixed,
      required: true,
    },
    explanation: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: undefined,
    },
    defaultPoints: {
      type: Number,
      required: true,
      min: 0.5,
      max: 100,
      default: 1,
    },
    difficulty: {
      type: String,
      enum: Object.values(QuestionDifficulty),
      required: true,
      default: QuestionDifficulty.MEDIUM,
    },
    tags: {
      type: [String],
      default: [],
      set: (tags: string[]) =>
        Array.from(new Set((tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean))),
    },
    status: {
      type: String,
      enum: Object.values(QuestionBankItemStatus),
      required: true,
      default: QuestionBankItemStatus.ACTIVE,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    usageCount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    sourceExamId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      default: undefined,
    },
    sourceQuestionId: {
      type: Schema.Types.ObjectId,
      ref: 'Question',
      default: undefined,
    },
    image: {
      type: questionImageSchema,
      default: undefined,
    },
  },
  { timestamps: true, collection: 'question_bank_items' },
);

// Index on image.publicId for reference checking and cleanup
questionBankItemSchema.index(
  { 'image.publicId': 1 },
  { sparse: true, name: 'idx_qbank_image_public_id' },
);

// Course-level catalog browsing filtered by active/archived status
questionBankItemSchema.index(
  { courseId: 1, status: 1, createdAt: -1 },
  { name: 'idx_course_status_created' },
);

// Course-level filtering by question type and difficulty
questionBankItemSchema.index(
  { courseId: 1, status: 1, type: 1, difficulty: 1 },
  { name: 'idx_course_status_type_diff' },
);

// Tag search within a course
questionBankItemSchema.index(
  { courseId: 1, tags: 1, status: 1 },
  { name: 'idx_course_tags_status' },
);

// Author query index (teacher personal authored library)
questionBankItemSchema.index(
  { authorTeacherId: 1, status: 1, createdAt: -1 },
  { name: 'idx_author_status_created' },
);

// Prevent duplicate exports of the same exam question into the same course bank
questionBankItemSchema.index(
  { courseId: 1, sourceQuestionId: 1 },
  {
    name: 'idx_course_source_question_unique',
    unique: true,
    partialFilterExpression: {
      sourceQuestionId: { $type: 'objectId' },
    },
  },
);

// Concurrency control compound index
questionBankItemSchema.index(
  { _id: 1, version: 1 },
  { name: 'idx_id_version' },
);

export const QuestionBankItem = mongoose.model<QuestionBankItemDocument>(
  'QuestionBankItem',
  questionBankItemSchema,
);
