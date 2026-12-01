/**
 * Notification Controller.
 * Handles authenticated user endpoints for fetching notifications,
 * retrieving unread counts, and marking notifications as read.
 */
import { Request, Response } from 'express';
import { unauthorized, notFound } from '../../middleware/errorHandler';
import {
  notificationQuerySchema,
  notificationIdParamSchema,
} from './notifications.schemas';
import * as notificationsService from './notifications.service';

export async function handleGetNotifications(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw unauthorized();
  }

  const query = notificationQuerySchema.parse(req.query);
  const result = await notificationsService.listUserNotifications(
    req.user.id,
    query,
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function handleGetUnreadCount(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw unauthorized();
  }

  const unreadCount = await notificationsService.getUnreadCount(req.user.id);

  res.status(200).json({
    success: true,
    data: { unreadCount, count: unreadCount },
  });
}

export async function handleMarkAsRead(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw unauthorized();
  }

  const { id } = notificationIdParamSchema.parse(req.params);
  const updated = await notificationsService.markAsRead(req.user.id, id);

  if (!updated) {
    throw notFound('Notification');
  }

  res.status(200).json({
    success: true,
    data: updated,
  });
}

export async function handleMarkAllAsRead(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw unauthorized();
  }

  const result = await notificationsService.markAllAsRead(req.user.id);

  res.status(200).json({
    success: true,
    data: result,
  });
}
