/**
 * Audit Query Controller.
 * Handles admin query requests with:
 * - Strict pagination ceiling: page * limit <= 10,000.
 * - Complete outbound DTO validation (drops malformed/tampered records safely).
 * - Zero PII / network leakage (selects only approved schema fields).
 */
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AuditAction,
  AuditCategory,
  PublicAuditLogDto,
  actionCategoryMap,
} from '@exam-system/shared';
import { AuditLog } from '../../models/auditLog.model';
import { auditActionSchemas, publicAuditLogDtoSchema } from './audit.schemas';
import { notFound, unprocessable } from '../../middleware/errorHandler';

const queryFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.nativeEnum(AuditCategory).optional(),
  action: z.nativeEnum(AuditAction).optional(),
  actorId: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid actorId format').optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
});

/**
 * Validates and serializes a raw Mongoose audit document into an action-discriminated PublicAuditLogDto.
 * Returns null if the document or its details are malformed or fail strict schema checks.
 */
export function serializeAuditLog(doc: unknown): PublicAuditLogDto | null {
  if (typeof doc !== 'object' || doc === null) {
    return null;
  }

  const raw = doc as Record<string, unknown>;
  const rawId =
    typeof raw._id === 'object' && raw._id !== null
      ? String(raw._id)
      : typeof raw.id === 'string'
        ? raw.id
        : '';
  const rawCreatedAt =
    raw.createdAt instanceof Date
      ? raw.createdAt.toISOString()
      : typeof raw.createdAt === 'string'
        ? raw.createdAt
        : '';

  const candidate = {
    id: rawId,
    action: raw.action,
    category: raw.category,
    actor: raw.actor,
    target: raw.target,
    details: raw.details,
    createdAt: rawCreatedAt,
  };

  // 1. Top-level DTO structural validation
  const topLevelParsed = publicAuditLogDtoSchema.safeParse(candidate);
  if (!topLevelParsed.success) {
    return null; // Malformed top-level fields or mismatched action/category
  }

  // 2. Action-specific details validation
  const action = topLevelParsed.data.action as AuditAction;
  const detailsSchema = auditActionSchemas[action];
  if (!detailsSchema) {
    return null; // Unknown action schema
  }

  const detailsParsed = detailsSchema.safeParse(topLevelParsed.data.details);
  if (!detailsParsed.success) {
    return null; // Malformed details, unknown keys, or corrupted payload
  }

  return {
    id: topLevelParsed.data.id,
    action,
    category: topLevelParsed.data.category as AuditCategory,
    actor: topLevelParsed.data.actor,
    target: topLevelParsed.data.target,
    details: detailsParsed.data,
    createdAt: topLevelParsed.data.createdAt,
  } as PublicAuditLogDto;
}

export async function handleGetAuditLogs(req: Request, res: Response): Promise<void> {
  const query = queryFilterSchema.parse(req.query);

  // Strict pagination boundary check: page * limit <= 10,000
  const maxRequestedIndex = query.page * query.limit;
  if (maxRequestedIndex > 10_000) {
    throw unprocessable(
      `Requested page and limit (${query.page} * ${query.limit} = ${maxRequestedIndex}) exceeds the maximum query ceiling of 10,000 documents. Please narrow your date range or filters.`,
    );
  }

  // Build MongoDB query filter
  const filter: Record<string, unknown> = {};

  if (query.category) {
    filter.category = query.category;
  }
  if (query.action) {
    filter.action = query.action;
  }
  if (query.actorId) {
    filter['actor.id'] = query.actorId;
  }
  if (query.startDate || query.endDate) {
    const dateFilter: Record<string, Date> = {};
    if (query.startDate) {
      dateFilter.$gte = new Date(query.startDate);
    }
    if (query.endDate) {
      dateFilter.$lte = new Date(query.endDate);
    }
    filter.createdAt = dateFilter;
  }

  const skip = (query.page - 1) * query.limit;

  const [rawDocs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .select('_id action category actor target details createdAt')
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  // Serialize and filter out any malformed documents safely
  const items: PublicAuditLogDto[] = [];
  for (const doc of rawDocs) {
    const serialized = serializeAuditLog(doc);
    if (serialized) {
      items.push(serialized);
    }
  }

  res.json({
    success: true,
    data: {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    },
  });
}

export async function handleGetAuditLogById(req: Request, res: Response): Promise<void> {
  if (!mongoose.isValidObjectId(req.params.id)) {
    throw notFound('Audit log record');
  }

  const doc = await AuditLog.findById(req.params.id)
    .select('_id action category actor target details createdAt')
    .lean();

  if (!doc) {
    throw notFound('Audit log record');
  }

  const serialized = serializeAuditLog(doc);
  if (!serialized) {
    throw unprocessable('The requested audit record contains invalid or corrupted metadata.');
  }

  res.json({
    success: true,
    data: serialized,
  });
}
