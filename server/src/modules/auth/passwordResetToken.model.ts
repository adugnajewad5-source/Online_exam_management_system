import mongoose, { Document, Schema } from 'mongoose';

export type PasswordResetInitiator = 'admin' | 'self';

export interface PasswordResetTokenDocument extends Document {
  userId: mongoose.Types.ObjectId;
  tokenHash: string;
  initiatedBy: PasswordResetInitiator;
  initiatedByAdminId?: mongoose.Types.ObjectId;
  verificationMethod?: string;
  expiresAt: Date;
  usedAt?: Date;
  invalidatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetTokenSchema = new Schema<PasswordResetTokenDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, select: false },
    initiatedBy: {
      type: String,
      enum: ['admin', 'self'],
      required: true,
    },
    initiatedByAdminId: { type: Schema.Types.ObjectId, ref: 'User' },
    verificationMethod: { type: String, trim: true, maxlength: 64 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    usedAt: { type: Date },
    invalidatedAt: { type: Date },
  },
  { timestamps: true },
);

passwordResetTokenSchema.index({ userId: 1, usedAt: 1, invalidatedAt: 1, expiresAt: 1 });

export const PasswordResetToken = mongoose.model<PasswordResetTokenDocument>(
  'PasswordResetToken',
  passwordResetTokenSchema,
);
