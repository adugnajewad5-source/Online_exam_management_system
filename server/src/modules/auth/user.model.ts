import mongoose, { Schema } from 'mongoose';
import { ApplicationStatus, UserRole, UserStatus } from '@exam-system/shared';

export interface UserProfilePhoto {
  url: string;
  publicId: string;
  format?: string | undefined;
  sizeBytes?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  uploadedAt: Date;
}

export interface UserDocument extends mongoose.Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  applicationStatus?: ApplicationStatus;
  studentFid?: string;
  profilePhoto?: UserProfilePhoto | undefined;
  profilePhotoVersion: number;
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
    profilePhoto: {
      type: {
        url: { type: String, required: true },
        publicId: { type: String, required: true },
        format: { type: String },
        sizeBytes: { type: Number },
        width: { type: Number },
        height: { type: Number },
        uploadedAt: { type: Date, required: true, default: Date.now },
      },
      required: false,
      _id: false,
    },
    profilePhotoVersion: { type: Number, required: true, default: 0 },
    tokenVersion: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

userSchema.index(
  { studentFid: 1 },
  { unique: true, sparse: true, name: 'unique_student_fid' },
);

userSchema.index(
  { 'profilePhoto.publicId': 1 },
  { sparse: true, name: 'profile_photo_public_id' },
);

export const User = mongoose.model<UserDocument>('User', userSchema);
