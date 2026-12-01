/**
 * Notification Service.
 * Implements transaction-bound notification publishing, strict exact-pair deduplication,
 * and scoped user queries/updates.
 */
import mongoose, { ClientSession } from 'mongoose';
import {
  NotificationType,
  NotificationDto,
  NotificationListResponseDto,
} from '@exam-system/shared';
import { Notification, NotificationDocument } from '../../models/notification.model';
import { logger } from '../../config/logger';
import { publicNotificationDtoSchema } from './notifications.schemas';

export interface CreateNotificationInput {
  recipientId: string | mongoose.Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  idempotencyKey: string;
}

/**
 * Validates and serializes a raw Mongoose notification document into a public NotificationDto.
 * Safely drops malformed or tampered records that fail runtime Zod validation.
 */
export function serializeNotification(doc: unknown): NotificationDto | null {
  if (!doc || typeof doc !== 'object') {
    return null;
  }

  const raw = doc as Record<string, unknown>;
  const rawId = raw._id ? String(raw._id) : raw.id ? String(raw.id) : '';
  const rawRecipientId = raw.recipientId ? String(raw.recipientId) : '';
  const rawCreatedAt =
    raw.createdAt instanceof Date
      ? raw.createdAt.toISOString()
      : typeof raw.createdAt === 'string'
        ? raw.createdAt
        : '';
  const rawReadAt =
    raw.readAt instanceof Date
      ? raw.readAt.toISOString()
      : typeof raw.readAt === 'string'
        ? raw.readAt
        : null;

  const candidate: Record<string, unknown> = {
    id: rawId,
    recipientId: rawRecipientId,
    type: raw.type,
    title: raw.title,
    message: raw.message,
    isRead: Boolean(raw.isRead),
    readAt: rawReadAt,
    idempotencyKey: raw.idempotencyKey,
    createdAt: rawCreatedAt,
  };

  if (raw.link) {
    candidate.link = raw.link;
  }

  const parsed = publicNotificationDtoSchema.safeParse(candidate);
  if (!parsed.success) {
    logger.warn('Failed to serialize notification document', {
      id: rawId,
      errors: parsed.error.format(),
    });
    return null;
  }

  return parsed.data as NotificationDto;
}

/**
 * Publishes a critical single-recipient notification within an active MongoDB transaction.
 * Strictly verifies active transaction status and performs session-bound pre-query deduplication.
 * Does NOT swallow write errors; any collision propagates to ensure atomic transaction abort.
 */
export async function sendCriticalNotification(
  item: CreateNotificationInput,
  session: ClientSession,
): Promise<NotificationDocument | null> {
  if (!session || typeof session.inTransaction !== 'function' || !session.inTransaction()) {
    throw new Error('sendCriticalNotification requires an active MongoDB transaction session');
  }

  const recipientObjectId =
    typeof item.recipientId === 'string'
      ? new mongoose.Types.ObjectId(item.recipientId)
      : item.recipientId;

  // 1. Session-bound pre-query deduplication
  const existing = await Notification.findOne({
    recipientId: recipientObjectId,
    idempotencyKey: item.idempotencyKey,
  }).session(session);

  if (existing) {
    logger.info('Notification with identical idempotencyKey already exists in session, skipping insert', {
      recipientId: recipientObjectId.toString(),
      idempotencyKey: item.idempotencyKey,
    });
    return existing;
  }

  // 2. Insert inside the transaction session
  const [created] = await Notification.create(
    [
      {
        recipientId: recipientObjectId,
        type: item.type,
        title: item.title,
        message: item.message,
        link: item.link,
        idempotencyKey: item.idempotencyKey,
        isRead: false,
      },
    ],
    { session },
  );

  return created ?? null;
}

/**
 * Publishes critical notifications for multiple recipients within an active MongoDB transaction.
 * Performs:
 * 1. In-memory self-deduplication by exact pair (recipientId, idempotencyKey).
 * 2. Session-bound pre-query deduplication via $or pair matching.
 * 3. Atomic insertMany of only missing items.
 */
export async function sendCriticalBulkNotifications(
  items: CreateNotificationInput[],
  session: ClientSession,
): Promise<NotificationDocument[]> {
  if (!session || typeof session.inTransaction !== 'function' || !session.inTransaction()) {
    throw new Error('sendCriticalBulkNotifications requires an active MongoDB transaction session');
  }

  if (items.length === 0) {
    return [];
  }

  // 1. In-memory self-deduplication by exact pair (recipientId, idempotencyKey)
  const seenPairs = new Set<string>();
  const normalizedItems: Array<CreateNotificationInput & { recipientObjectId: mongoose.Types.ObjectId }> = [];

  for (const item of items) {
    const recipientObjectId =
      typeof item.recipientId === 'string'
        ? new mongoose.Types.ObjectId(item.recipientId)
        : item.recipientId;
    const pairKey = `${recipientObjectId.toString()}:${item.idempotencyKey}`;
    if (!seenPairs.has(pairKey)) {
      seenPairs.add(pairKey);
      normalizedItems.push({
        ...item,
        recipientObjectId,
      });
    }
  }

  // 2. Pre-query DB inside the active transaction using $or exact-pair matching
  const pairFilters = normalizedItems.map((item) => ({
    recipientId: item.recipientObjectId,
    idempotencyKey: item.idempotencyKey,
  }));

  const existingDocs = await Notification.find(
    { $or: pairFilters },
    { recipientId: 1, idempotencyKey: 1 },
  ).session(session);

  const existingSet = new Set(
    existingDocs.map((doc) => `${doc.recipientId.toString()}:${doc.idempotencyKey}`),
  );

  const pendingItems = normalizedItems.filter(
    (item) => !existingSet.has(`${item.recipientObjectId.toString()}:${item.idempotencyKey}`),
  );

  if (pendingItems.length === 0) {
    logger.info('All bulk notifications already exist, skipping insert', {
      count: normalizedItems.length,
    });
    return [];
  }

  // 3. Insert only missing items inside the active transaction
  const docsToInsert = pendingItems.map((item) => ({
    recipientId: item.recipientObjectId,
    type: item.type,
    title: item.title,
    message: item.message,
    link: item.link,
    idempotencyKey: item.idempotencyKey,
    isRead: false,
  }));

  const inserted = await Notification.insertMany(docsToInsert, { session, ordered: true });
  return inserted as unknown as NotificationDocument[];
}

/**
 * Returns a paginated list of notifications for the authenticated user.
 */
export async function listUserNotifications(
  userId: string,
  query: { page: number; limit: number; unreadOnly?: boolean },
): Promise<NotificationListResponseDto> {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const filter: mongoose.FilterQuery<NotificationDocument> = { recipientId: userObjectId };
  if (query.unreadOnly) {
    filter.isRead = false;
  }

  const skip = (query.page - 1) * query.limit;

  const [rawDocs, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipientId: userObjectId, isRead: false }),
  ]);

  const items: NotificationDto[] = [];
  for (const doc of rawDocs) {
    const serialized = serializeNotification(doc);
    if (serialized) {
      items.push(serialized);
    }
  }

  const totalPages = Math.ceil(total / query.limit) || 1;

  return {
    items,
    total,
    unreadCount,
    page: query.page,
    limit: query.limit,
    totalPages,
  };
}

/**
 * Returns the unread notification count for the authenticated user.
 */
export async function getUnreadCount(userId: string): Promise<number> {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  return Notification.countDocuments({ recipientId: userObjectId, isRead: false });
}

/**
 * Marks a single notification as read, scoped strictly to the authenticated user.
 */
export async function markAsRead(
  userId: string,
  notificationId: string,
): Promise<NotificationDto | null> {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const notifObjectId = new mongoose.Types.ObjectId(notificationId);

  const doc = await Notification.findOneAndUpdate(
    { _id: notifObjectId, recipientId: userObjectId },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true },
  ).lean();

  if (!doc) {
    return null;
  }

  return serializeNotification(doc);
}

/**
 * Marks all unread notifications as read for the authenticated user.
 */
export async function markAllAsRead(
  userId: string,
): Promise<{ modifiedCount: number }> {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const result = await Notification.updateMany(
    { recipientId: userObjectId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );

  return { modifiedCount: result.modifiedCount };
}
