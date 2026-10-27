import mongoose, { Schema } from 'mongoose';

export interface AuthSessionDocument extends mongoose.Document {
  userId: mongoose.Types.ObjectId;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt?: Date;
}

const authSessionSchema = new Schema<AuthSessionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true, select: false },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);

export const AuthSession = mongoose.model<AuthSessionDocument>(
  'AuthSession',
  authSessionSchema,
);
