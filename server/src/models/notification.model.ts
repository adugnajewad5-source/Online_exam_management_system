/**
 * In-App Notification Mongoose Model.
 * Supports persistent, user-isolated notification delivery with:
 * - Compound indexing for low-latency pagination and unread counts.
 * - Unique compound index on { recipientId: 1, idempotencyKey: 1 } for concurrency protection.
 */
import mongoose, { Document, Schema } from 'mongoose';
import { NotificationType } from '@exam-system/shared';

export interface NotificationDocument extends Document {
  _id: mongoose.Types.ObjectId;
  recipientId: mongoose.Types.ObjectId;
  idempotencyKey: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | undefined;
  isRead: boolean;
  readAt?: Date | undefined;
  metadata?: Record<string, unknown> | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
  {
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      required: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    link: {
      type: String,
      trim: true,
      maxlength: 200,
      default: undefined,
    },
    isRead: {
      type: Boolean,
      required: true,
      default: false,
    },
    readAt: {
      type: Date,
      default: undefined,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    collection: 'notifications',
    timestamps: true,
    versionKey: false,
  },
);

// Primary index for user notification listing sorted newest first
notificationSchema.index({ recipientId: 1, createdAt: -1 });

// High-performance index for unread count and unread-only filtering
notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });

// Unique compound index for concurrency-safe idempotency per recipient
notificationSchema.index(
  { recipientId: 1, idempotencyKey: 1 },
  { unique: true, name: 'unique_recipient_notification_idempotency' },
);

export const Notification = mongoose.model<NotificationDocument>('Notification', notificationSchema);
