import mongoose, { Schema } from 'mongoose';

export const STUDENT_REGISTRATION_PORTAL_KEY = 'student-registration-portal';

export interface SystemSettingDocument {
  _id: string;
  registrationOpen: boolean;
  updatedBy?: mongoose.Types.ObjectId | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const systemSettingSchema = new Schema<SystemSettingDocument>(
  {
    _id: { type: String, required: true },
    registrationOpen: { type: Boolean, required: true, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: false },
  },
  {
    collection: 'systemsettings',
    timestamps: true,
  },
);

export const SystemSetting = mongoose.model<SystemSettingDocument>(
  'SystemSetting',
  systemSettingSchema,
);
