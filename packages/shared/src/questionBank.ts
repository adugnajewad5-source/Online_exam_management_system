import { QuestionDifficulty, QuestionType } from './statuses';

export enum QuestionBankItemStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export interface QuestionBankOptionDto {
  id: string;
  text: string;
}

export interface QuestionImageDto {
  url: string;
  publicId: string;
  filename?: string | undefined;
  format?: string | undefined;
  sizeBytes?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  altText?: string | undefined;
}

export interface UploadQuestionImageDto {
  courseId: string;
  dataUri: string;
  filename?: string | undefined;
  altText?: string | undefined;
}

export interface UploadQuestionImageResponseDto {
  image: QuestionImageDto;
}

export interface DeleteQuestionImageDto {
  questionBankItemId: string;
  publicId: string;
}

/**
 * Authoritative Faculty / Administrator DTO.
 * Contains confidential answer key and explanation.
 * MUST NEVER be returned to unprivileged or student callers.
 */
export interface QuestionBankItemDto {
  id: string;
  courseId: string;
  courseCode?: string | undefined;
  courseTitle?: string | undefined;
  authorTeacherId: string;
  authorName?: string | undefined;
  lastModifiedBy?: string | undefined;
  lastModifiedByName?: string | undefined;
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOptionDto[] | undefined;
  correctAnswer: unknown;
  explanation?: string | undefined;
  defaultPoints: number;
  difficulty: QuestionDifficulty;
  tags: string[];
  status: QuestionBankItemStatus;
  version: number;
  usageCount: number;
  sourceExamId?: string | undefined;
  sourceQuestionId?: string | undefined;
  image?: QuestionImageDto | undefined;
  createdAt: string;
  updatedAt: string;
}

/**
 * Sanitized Student-Facing DTO.
 * Excludes correctAnswer and explanation.
 * Reserved for future student practice or review modes.
 */
export interface StudentQuestionBankItemDto {
  id: string;
  courseId: string;
  courseCode?: string | undefined;
  courseTitle?: string | undefined;
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOptionDto[] | undefined;
  defaultPoints: number;
  difficulty: QuestionDifficulty;
  tags: string[];
  image?: QuestionImageDto | undefined;
  createdAt: string;
}

export interface CreateQuestionBankItemDto {
  courseId: string;
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOptionDto[] | undefined;
  correctAnswer: unknown;
  explanation?: string | undefined;
  defaultPoints?: number | undefined;
  difficulty?: QuestionDifficulty | undefined;
  tags?: string[] | undefined;
  image?: QuestionImageDto | undefined;
}

export interface UpdateQuestionBankItemDto {
  version: number; // Required for optimistic concurrency control (OCC)
  type?: QuestionType | undefined;
  prompt?: string | undefined;
  options?: QuestionBankOptionDto[] | undefined;
  correctAnswer?: unknown;
  explanation?: string | undefined;
  defaultPoints?: number | undefined;
  difficulty?: QuestionDifficulty | undefined;
  tags?: string[] | undefined;
  status?: QuestionBankItemStatus | undefined;
  image?: QuestionImageDto | null | undefined;
}

export interface QuestionBankListResponseDto {
  items: QuestionBankItemDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ImportQuestionsFromBankDto {
  bankItemIds: string[];
}

export interface ExportQuestionToBankDto {
  tags?: string[] | undefined;
}

export type QuestionBankFileFormat = 'csv' | 'json';

export interface QuestionBankImportRowDto {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'invalid';
  prompt: string;
  type?: QuestionType | string | undefined;
  difficulty?: QuestionDifficulty | string | undefined;
  defaultPoints?: number | undefined;
  errors?: string[] | undefined;
  warnings?: string[] | undefined;
  question?: CreateQuestionBankItemDto | undefined;
}

export interface QuestionBankImportPreviewResponseDto {
  totalCount: number;
  validCount: number;
  duplicateCount: number;
  invalidCount: number;
  rows: QuestionBankImportRowDto[];
}

export interface QuestionBankImportConfirmDto {
  courseId: string;
  questions: CreateQuestionBankItemDto[];
}

export interface QuestionBankImportConfirmResponseDto {
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  importedIds: string[];
}

/**
 * Clean Question Bank item structure for external export (excluding internal database IDs and timestamps).
 */
export interface QuestionBankExportItemDto {
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOptionDto[] | undefined;
  correctAnswer: unknown;
  explanation?: string | undefined;
  defaultPoints: number;
  difficulty: QuestionDifficulty;
  tags: string[];
}
