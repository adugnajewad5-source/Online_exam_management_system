import mongoose, { Schema } from 'mongoose';
import { AcademicStatus } from '@exam-system/shared';

export interface ClassDocument extends mongoose.Document {
  courseId: mongoose.Types.ObjectId;
  termId: mongoose.Types.ObjectId;
  sectionCode: string;
  teacherId: mongoose.Types.ObjectId;
  capacity: number;
  enrolledCount: number;
  status: AcademicStatus;
  createdAt: Date;
  updatedAt: Date;
}

const classSchema = new Schema<ClassDocument>(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    termId: {
      type: Schema.Types.ObjectId,
      ref: 'AcademicTerm',
      required: true,
    },
    sectionCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
      default: 50,
    },
    enrolledCount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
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

classSchema.index(
  { courseId: 1, termId: 1, sectionCode: 1 },
  { unique: true, name: 'unique_class_section' },
);

export const Class = mongoose.model<ClassDocument>('Class', classSchema);
