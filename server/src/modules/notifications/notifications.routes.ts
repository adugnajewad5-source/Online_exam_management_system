/**
 * Notification Routes.
 * Restricted to authenticated users across all roles (Admin, Teacher, Student).
 * Scoped strictly to the authenticated user's own notifications.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticateToken } from '../auth/auth.middleware';
import {
  handleGetNotifications,
  handleGetUnreadCount,
  handleMarkAsRead,
  handleMarkAllAsRead,
} from './notifications.controller';

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

const router = Router();

// All notification endpoints require authenticated session
router.use(authenticateToken);

router.get('/', asyncRoute(handleGetNotifications));
router.get('/unread-count', asyncRoute(handleGetUnreadCount));
router.patch('/read-all', asyncRoute(handleMarkAllAsRead));
router.patch('/:id/read', asyncRoute(handleMarkAsRead));

export { router as notificationsRouter };
