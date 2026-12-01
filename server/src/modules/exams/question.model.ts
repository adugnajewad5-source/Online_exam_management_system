import mongoose, { Schema } from 'mongoose';
import {
  QuestionDifficulty,
  QuestionType,
} from '@exam-system/shared';

export interface QuestionOption {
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

export interface QuestionDocument extends mongoose.Document {
  examId: mongoose.Types.ObjectId;
  order: number;
  type: QuestionType;
  prompt: string;
  options?: QuestionOption[];
  correctAnswer: unknown;
  explanation?: string;
  points: number;
  difficulty: QuestionDifficulty;
  questionBankItemId?: mongoose.Types.ObjectId;
  image?: QuestionImageAttachment | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const questionOptionSchema = new Schema<QuestionOption>(
  {
    id: { type: String, required: true },
    text: { type: String, required: true, trim: true },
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

const questionSchema = new Schema<QuestionDocument>(
  {
    examId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
      index: true,
    },
    order: {
      type: Number,
      required: true,
      min: 1,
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
      type: [questionOptionSchema],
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
    },
    points: {
      type: Number,
      required: true,
      min: 0.5,
      default: 1,
    },
    difficulty: {
      type: String,
      enum: Object.values(QuestionDifficulty),
      required: true,
      default: QuestionDifficulty.MEDIUM,
    },
    questionBankItemId: {
      type: Schema.Types.ObjectId,
      ref: 'QuestionBankItem',
      default: undefined,
    },
    image: {
      type: questionImageSchema,
      default: undefined,
    },
  },
  { timestamps: true },
);

// Index on image.publicId for reference checking and cleanup
questionSchema.index(
  { 'image.publicId': 1 },
  { sparse: true, name: 'idx_question_image_public_id' },
);

questionSchema.index(
  { examId: 1, order: 1 },
  { unique: true, name: 'unique_exam_question_order' },
);

questionSchema.index(
  { examId: 1, questionBankItemId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      questionBankItemId: { $type: 'objectId' },
    },
    name: 'unique_exam_question_bank_item',
  },
);

questionSchema.index(
  { questionBankItemId: 1 },
  {
    partialFilterExpression: {
      questionBankItemId: { $type: 'objectId' },
    },
    name: 'idx_question_bank_item_partial',
  },
);

export const Question = mongoose.model<QuestionDocument>('Question', questionSchema);

