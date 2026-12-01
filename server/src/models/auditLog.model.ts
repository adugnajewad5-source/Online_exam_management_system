/**
 * AuditLog Mongoose Model.
 * Application-level append-only audit logging; database-level immutability is not guaranteed.
 * Enforces zero-collection of IP addresses, user agents, and raw credentials.
 */
import mongoose, { Document, Schema } from 'mongoose';
import { AuditAction, AuditCategory } from '@exam-system/shared';

export interface AuditActorDocument {
  type: 'AUTHENTICATED' | 'ANONYMOUS' | 'SYSTEM';
  id?: string | undefined;
  role: string;
}

export interface AuditTargetDocument {
  type: string;
  id: string;
}

export interface AuditLogDocument extends Document {
  _id: mongoose.Types.ObjectId;
  action: AuditAction;
  category: AuditCategory;
  actor: AuditActorDocument;
  target?: AuditTargetDocument | undefined;
  details: Record<string, unknown>;
  createdAt: Date;
}

const actorSchema = new Schema<AuditActorDocument>(
  {
    type: {
      type: String,
      enum: ['AUTHENTICATED', 'ANONYMOUS', 'SYSTEM'],
      required: true,
    },
    id: { type: String, required: false },
    role: { type: String, required: true },
  },
  { _id: false },
);

const targetSchema = new Schema<AuditTargetDocument>(
  {
    type: { type: String, required: true },
    id: { type: String, required: true },
  },
  { _id: false },
);

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    action: {
      type: String,
      required: true,
      index: true,
    },
    category: {
      type: String,
      required: true,
      index: true,
    },
    actor: {
      type: actorSchema,
      required: true,
    },
    target: {
      type: targetSchema,
      required: false,
    },
    details: {
      type: Schema.Types.Mixed,
      required: true,
    },
  },
  {
    collection: 'audit_logs',
    timestamps: { createdAt: true, updatedAt: false }, // Immutable append-only: createdAt only
    versionKey: false,                                 // Disabled __v: append-only through application API
  },
);

// Compound indexes for performant query pagination and filtering
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ category: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ 'actor.id': 1, createdAt: -1 });

export const AuditLog = mongoose.model<AuditLogDocument>('AuditLog', auditLogSchema);
