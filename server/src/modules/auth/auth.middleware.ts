import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { unauthorized, forbidden } from '../../middleware/errorHandler';
import { AuthSession } from './session.model';
import { User } from './user.model';

interface AccessTokenPayload extends JwtPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  sid: string;
}

export async function authenticateToken(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) throw unauthorized();

    const payload = jwt.verify(header.slice(7), env.JWT_SECRET) as AccessTokenPayload;
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      !Object.values(UserRole).includes(payload.role) ||
      typeof payload.tokenVersion !== 'number'
    ) {
      throw unauthorized('Invalid access token');
    }

    const [user, session] = await Promise.all([
      User.findById(payload.sub).select('_id role status tokenVersion applicationStatus'),
      AuthSession.findOne({
        _id: payload.sid,
        userId: payload.sub,
        revokedAt: { $exists: false },
        expiresAt: { $gt: new Date() },
      }).select('_id'),
    ]);

    if (
      !user ||
      !session ||
      user.status !== UserStatus.ACTIVE ||
      user.tokenVersion !== payload.tokenVersion ||
      (user.role === UserRole.STUDENT && user.applicationStatus !== 'approved')
    ) {
      throw unauthorized('Session is no longer valid');
    }

    req.user = {
      id: user.id,
      role: user.role,
      tokenVersion: user.tokenVersion,
      sessionId: session.id,
    };
    next();
  } catch (error) {
    if (error instanceof Error && error.name === 'JsonWebTokenError') {
      next(unauthorized('Invalid access token'));
      return;
    }
    if (error instanceof Error && error.name === 'TokenExpiredError') {
      next(unauthorized('Access token expired'));
      return;
    }
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(forbidden());
      return;
    }
    next();
  };
}
