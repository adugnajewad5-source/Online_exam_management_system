import mongoose, { Schema } from 'mongoose';
import { AcademicStatus } from '@exam-system/shared';

export interface CourseDocument extends mongoose.Document {
  code: string;
  title: string;
  department: string;
  creditHours: number;
  status: AcademicStatus;
  createdAt: Date;
  updatedAt: Date;
}

const courseSchema = new Schema<CourseDocument>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    department: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    creditHours: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
      default: 3,
    },
    status: {
      type: String,
      enum: Object.values(AcademicStatus),
      required: true,
      default: AcademicStatus.ACTIVE,
    },
  },
  { timestamps: true },
);

export const Course = mongoose.model<CourseDocument>('Course', courseSchema);
