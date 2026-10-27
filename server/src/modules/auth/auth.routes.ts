import { randomBytes, createHash } from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { JsonWebTokenError } from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { ApplicationStatus, UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { conflict, unauthorized } from '../../middleware/errorHandler';
import { authenticateToken } from './auth.middleware';
import { AuthSession } from './session.model';
import { User } from './user.model';

const router = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts' } },
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many registration attempts' } },
});
const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long');
const credentialsSchema = z.object({
  email: z.string().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(72),
}).strict();
const registrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email().max(254).transform((value) => value.toLowerCase()),
  password: passwordSchema,
}).strict();

interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentFid?: string | undefined;
}

function publicUser(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentFid?: string | undefined;
}): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.studentFid ? { studentFid: user.studentFid } : {}),
  };
}

function assertUniversityEmail(email: string): void {
  const domain = env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase();
  if (email.slice(email.lastIndexOf('@') + 1) !== domain) {
    throw conflict(`Use your university email address ending in @${domain}`);
  }
}

function durationSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) throw new Error('JWT expiration must be a number followed by s, m, h, or d');
  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400;
  return amount * multiplier;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/api/auth',
    maxAge: durationSeconds(env.JWT_REFRESH_EXPIRES) * 1000,
  };
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth',
  });
}

function issueAccessToken(
  user: { id: string; role: UserRole; tokenVersion: number },
  sessionId: string,
): string {
  return jwt.sign(
    { role: user.role, tokenVersion: user.tokenVersion, sid: sessionId },
    env.JWT_SECRET,
    { subject: user.id, expiresIn: durationSeconds(env.JWT_ACCESS_EXPIRES) },
  );
}

function registrationIsOpen(now = new Date()): boolean {
  return Boolean(
    env.STUDENT_REGISTRATION_START &&
      env.STUDENT_REGISTRATION_END &&
      now >= env.STUDENT_REGISTRATION_START &&
      now < env.STUDENT_REGISTRATION_END,
  );
}

async function createSession(user: {
  id: string;
  role: UserRole;
  tokenVersion: number;
}) {
  const refreshToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + durationSeconds(env.JWT_REFRESH_EXPIRES) * 1000);
  const session = await AuthSession.create({
    userId: user.id,
    refreshTokenHash: hashToken(refreshToken),
    expiresAt,
  });
  return {
    refreshToken,
    accessToken: issueAccessToken(user, session.id),
  };
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

router.post('/register', registrationLimiter, asyncRoute(async (req, res) => {
  if (!registrationIsOpen()) {
    res.status(403).json({
      success: false,
      error: { code: 'REGISTRATION_CLOSED', message: 'Student registration is currently closed' },
    });
    return;
  }

  const input = registrationSchema.parse(req.body);
  assertUniversityEmail(input.email);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      applicationStatus: ApplicationStatus.PENDING,
    });
    res.status(201).json({
      success: true,
      data: { id: user.id, applicationStatus: user.applicationStatus },
      message: 'Application submitted for administrator approval',
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
      throw conflict('An account already exists for this email address');
    }
    throw error;
  }
}));

router.post('/login', loginLimiter, asyncRoute(async (req, res) => {
  const input = credentialsSchema.parse(req.body);

  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw unauthorized('Email or password is incorrect');
  }
  const emailDomain = input.email.slice(input.email.lastIndexOf('@') + 1);
  const isApprovedAdminEmailException =
    user.role === UserRole.ADMIN &&
    input.email === env.INITIAL_ADMIN_EMAIL_EXCEPTION;
  if (emailDomain !== env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase() && !isApprovedAdminEmailException) {
    throw unauthorized('Email or password is incorrect');
  }
  if (
    user.status !== UserStatus.ACTIVE ||
    (user.role === UserRole.STUDENT && user.applicationStatus !== ApplicationStatus.APPROVED)
  ) {
    throw unauthorized('This account is not permitted to sign in');
  }

  const session = await createSession({
    id: user._id.toString(),
    role: user.role,
    tokenVersion: user.tokenVersion,
  });
  res.cookie('refreshToken', session.refreshToken, refreshCookieOptions());
  res.json({
    success: true,
    data: {
      accessToken: session.accessToken,
      user: publicUser({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentFid: user.studentFid,
      }),
    },
  });
}));

router.post('/refresh', asyncRoute(async (req, res) => {
  const refreshToken = req.cookies.refreshToken;
  if (typeof refreshToken !== 'string' || refreshToken.length < 32) {
    clearRefreshCookie(res);
    throw unauthorized('Refresh session is not valid');
  }

  const tokenHash = hashToken(refreshToken);
  const session = await AuthSession.findOne({
    refreshTokenHash: tokenHash,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  }).select('+refreshTokenHash');
  if (!session) {
    clearRefreshCookie(res);
    throw unauthorized('Refresh session is not valid');
  }

  const user = await User.findById(session.userId);
  if (
    !user ||
    user.status !== UserStatus.ACTIVE ||
    (user.role === UserRole.STUDENT && user.applicationStatus !== ApplicationStatus.APPROVED)
  ) {
    await AuthSession.updateOne({ _id: session.id }, { $set: { revokedAt: new Date() } });
    clearRefreshCookie(res);
    throw unauthorized('This account is not permitted to sign in');
  }

  const nextRefreshToken = randomBytes(32).toString('base64url');
  const rotated = await AuthSession.updateOne(
    { _id: session.id, refreshTokenHash: tokenHash, revokedAt: { $exists: false } },
    { $set: { refreshTokenHash: hashToken(nextRefreshToken) } },
  );
  if (rotated.modifiedCount !== 1) {
    clearRefreshCookie(res);
    throw unauthorized('Refresh session has already been used');
  }

  res.cookie('refreshToken', nextRefreshToken, refreshCookieOptions());
  res.json({
    success: true,
    data: {
      accessToken: issueAccessToken({
        id: user._id.toString(),
        role: user.role,
        tokenVersion: user.tokenVersion,
      }, session.id),
      user: publicUser({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentFid: user.studentFid,
      }),
    },
  });
}));

router.post('/logout', asyncRoute(async (req, res) => {
  const refreshToken = req.cookies.refreshToken;
  if (typeof refreshToken === 'string') {
    await AuthSession.updateOne(
      { refreshTokenHash: hashToken(refreshToken), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
  }
  const authorization = req.header('authorization');
  if (authorization?.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(authorization.slice(7), env.JWT_SECRET);
      if (
        typeof payload !== 'string' &&
        typeof payload.sid === 'string' &&
        typeof payload.sub === 'string'
      ) {
        await AuthSession.updateOne(
          { _id: payload.sid, userId: payload.sub, revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date() } },
        );
      }
    } catch (error) {
      if (!(error instanceof JsonWebTokenError)) throw error;
    }
  }
  clearRefreshCookie(res);
  res.json({ success: true, data: { loggedOut: true } });
}));

router.get('/me', authenticateToken, asyncRoute(async (req, res) => {
  const user = await User.findById(req.user?.id);
  if (!user) throw unauthorized();
  res.json({
    success: true,
    data: {
      user: publicUser({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentFid: user.studentFid,
      }),
    },
  });
}));

export default router;
