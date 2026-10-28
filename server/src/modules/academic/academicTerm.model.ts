import mongoose, { Schema } from 'mongoose';
import { AcademicStatus } from '@exam-system/shared';

export interface AcademicTermDocument extends mongoose.Document {
  code: string;
  name: string;
  startDate: Date;
  endDate: Date;
  isCurrent: boolean;
  status: AcademicStatus;
  createdAt: Date;
  updatedAt: Date;
}

const academicTermSchema = new Schema<AcademicTermDocument>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    isCurrent: {
      type: Boolean,
      required: true,
      default: false,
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

academicTermSchema.index(
  { isCurrent: 1 },
  { unique: true, partialFilterExpression: { isCurrent: true }, name: 'unique_current_term' },
);

export const AcademicTerm = mongoose.model<AcademicTermDocument>(
  'AcademicTerm',
  academicTermSchema,
);
