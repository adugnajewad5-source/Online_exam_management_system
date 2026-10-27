import mongoose, { Schema } from 'mongoose';
import { ApplicationStatus, UserRole, UserStatus } from '@exam-system/shared';

export interface UserDocument extends mongoose.Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  applicationStatus?: ApplicationStatus;
  studentFid?: string;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(UserRole), required: true },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      required: true,
      default: UserStatus.ACTIVE,
    },
    applicationStatus: { type: String, enum: Object.values(ApplicationStatus) },
    studentFid: { type: String },
    tokenVersion: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

userSchema.index(
  { studentFid: 1 },
  { unique: true, sparse: true, name: 'unique_student_fid' },
);

export const User = mongoose.model<UserDocument>('User', userSchema);
