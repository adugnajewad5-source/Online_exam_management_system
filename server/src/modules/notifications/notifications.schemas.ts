/**
 * Notification Zod Validation Schemas.
 * Enforces strict runtime validation for query parameters, path parameters,
 * and outbound public notification DTOs.
 */
import { z } from 'zod';
import { NotificationType } from '@exam-system/shared';

export const objectIdRegex = /^[a-fA-F0-9]{24}$/;
export const linkRegex = /^\/(admin|teacher|student)(\/[a-zA-Z0-9_-]+)*$/;

export const notificationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(15),
  unreadOnly: z
    .preprocess((val) => {
      if (typeof val === 'string') {
        return val.toLowerCase() === 'true';
      }
      return Boolean(val);
    }, z.boolean())
    .optional()
    .default(false),
});

export const notificationIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid notification ID format'),
});

const allNotificationTypes = Object.values(NotificationType) as [string, ...string[]];

export const publicNotificationDtoSchema = z
  .object({
    id: z.string().regex(objectIdRegex, 'Invalid notification ID format'),
    recipientId: z.string().regex(objectIdRegex, 'Invalid recipient ID format'),
    type: z.enum(allNotificationTypes),
    title: z.string().min(1).max(120),
    message: z.string().min(1).max(500),
    link: z.string().regex(linkRegex, 'Invalid internal link format').optional(),
    isRead: z.boolean(),
    readAt: z.string().datetime().optional().nullable(),
    idempotencyKey: z.string().min(1).max(256),
    createdAt: z.string().datetime(),
  })
  .strict();
