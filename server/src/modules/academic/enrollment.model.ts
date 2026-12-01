import mongoose, { Schema } from 'mongoose';
import { EnrollmentStatus } from '@exam-system/shared';

export interface EnrollmentHistoryEntry {
  from: EnrollmentStatus | null;
  to: EnrollmentStatus;
  changedAt: Date;
  changedBy: mongoose.Types.ObjectId;
  reason?: string;
}

export interface EnrollmentDocument extends mongoose.Document {
  classId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  status: EnrollmentStatus;
  enrolledAt: Date;
  withdrawnAt?: Date;
  completedAt?: Date;
  history: EnrollmentHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const enrollmentHistorySchema = new Schema<EnrollmentHistoryEntry>(
  {
    from: {
      type: String,
      enum: Object.values(EnrollmentStatus),
      default: null,
    },
    to: {
      type: String,
      enum: Object.values(EnrollmentStatus),
      required: true,
    },
    changedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 250,
    },
  },
  { _id: false },
);

const enrollmentSchema = new Schema<EnrollmentDocument>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(EnrollmentStatus),
      required: true,
      default: EnrollmentStatus.ENROLLED,
    },
    enrolledAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    withdrawnAt: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    history: {
      type: [enrollmentHistorySchema],
      default: [],
    },
  },
  { timestamps: true },
);

enrollmentSchema.index(
  { classId: 1, studentId: 1 },
  { unique: true, name: 'unique_class_student_enrollment' },
);

enrollmentSchema.index(
  { classId: 1, status: 1 },
  { name: 'idx_class_status' },
);

enrollmentSchema.index(
  { studentId: 1, status: 1 },
  { name: 'idx_student_status' },
);

export const Enrollment = mongoose.model<EnrollmentDocument>('Enrollment', enrollmentSchema);

