import mongoose, { Schema } from 'mongoose';

export const CloudinaryCleanupReason = {
  REPLACED: 'REPLACED',
  REMOVED: 'REMOVED',
  DB_ROLLBACK: 'DB_ROLLBACK',
  SUPERSEDED: 'SUPERSEDED',
} as const;

export type CloudinaryCleanupReason =
  (typeof CloudinaryCleanupReason)[keyof typeof CloudinaryCleanupReason];

export const CloudinaryCleanupStatus = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  DEAD_LETTER: 'DEAD_LETTER',
} as const;

export type CloudinaryCleanupStatus =
  (typeof CloudinaryCleanupStatus)[keyof typeof CloudinaryCleanupStatus];

export interface CloudinaryCleanupJobDocument extends mongoose.Document {
  publicId: string;
  userId?: mongoose.Types.ObjectId | undefined;
  reason: CloudinaryCleanupReason;
  status: CloudinaryCleanupStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: Date;
  lockedAt: Date | null;
  lastError?: string | undefined;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const cloudinaryCleanupJobSchema = new Schema<CloudinaryCleanupJobDocument>(
  {
    publicId: { type: String, required: true, unique: true, trim: true, maxlength: 512 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    reason: {
      type: String,
      enum: Object.values(CloudinaryCleanupReason),
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(CloudinaryCleanupStatus),
      required: true,
      default: CloudinaryCleanupStatus.PENDING,
    },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    maxAttempts: { type: Number, required: true, default: 5, min: 1 },
    nextRetryAt: { type: Date, required: true, default: Date.now },
    lockedAt: { type: Date, default: null },
    lastError: { type: String, maxlength: 500 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Fast sweep discovery for due PENDING jobs
cloudinaryCleanupJobSchema.index({ status: 1, nextRetryAt: 1, lockedAt: 1 });

// Automatically purge COMPLETED records after 7 days while preserving PENDING and DEAD_LETTER indefinitely
cloudinaryCleanupJobSchema.index(
  { completedAt: 1 },
  {
    expireAfterSeconds: 7 * 24 * 60 * 60,
    partialFilterExpression: { status: CloudinaryCleanupStatus.COMPLETED },
  },
);

export const CloudinaryCleanupJob = mongoose.model<CloudinaryCleanupJobDocument>(
  'CloudinaryCleanupJob',
  cloudinaryCleanupJobSchema,
);
