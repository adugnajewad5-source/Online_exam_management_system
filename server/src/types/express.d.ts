/**
 * Augment Express's Request type so `req.user` is available after
 * the `authenticateToken` middleware runs.
 * This file is picked up automatically by TypeScript via tsconfig include.
 */
import { UserRole } from '@exam-system/shared';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: UserRole;
        tokenVersion: number;
        sessionId: string;
      };
    }
  }
}
