/**
 * Audit Management Routes.
 * Restricted to Administrator role.
 * Strictly GET-only endpoints (application-level append-only).
 */
import { Router, Request, Response, NextFunction } from 'express';
import { UserRole } from '@exam-system/shared';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import { handleGetAuditLogs, handleGetAuditLogById } from './audit.controller';

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

const router = Router();

// Strictly require authenticated Admin access for all audit queries
router.use(authenticateToken, requireRole(UserRole.ADMIN));

router.get('/', asyncRoute(handleGetAuditLogs));
router.get('/:id', asyncRoute(handleGetAuditLogById));

export { router as auditRouter };
