import { randomBytes, createHash } from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { JsonWebTokenError } from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApplicationStatus, AuditAction, AuditCategory, NotificationType, ProfilePhotoDto, UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, conflict, unauthorized, unprocessable } from '../../middleware/errorHandler';
import {
  authIpLimiter,
  authAccountLimiter,
  registrationLimiter,
  passwordResetRequestIpLimiter,
  passwordResetRequestAccountLimiter,
  passwordResetTokenLimiter,
} from '../../middleware/rateLimiter';
import { recordAuditEvent } from '../audit/audit.service';
import { sendCriticalBulkNotifications } from '../notifications/notifications.service';
import { isEmailServiceConfigured } from '../../services/email.service';
import { authenticateToken } from './auth.middleware';
import {
  completePasswordReset,
  issueAndSendPasswordReset,
  validatePasswordResetToken,
} from './passwordReset.service';
import { AuthSession } from './session.model';
import { User, type UserProfilePhoto } from './user.model';
import { updateUserProfilePhoto, removeUserProfilePhoto } from '../users/profilePhoto.service';
import { getRegistrationPortalStatus } from './registrationPortal.service';

const router = Router();
const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long');
const normalizedEmailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const credentialsSchema = z.object({
  email: normalizedEmailSchema,
  password: z
    .string()
    .min(1, 'Password is required')
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long'),
}).strict();
const registrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: normalizedEmailSchema,
  password: passwordSchema,
}).strict();
const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(72),
    newPassword: passwordSchema,
  })
  .strict();
const forgotPasswordSchema = z
  .object({
    email: normalizedEmailSchema,
  })
  .strict();
const resetPasswordTokenQuerySchema = z.object({
  token: z.string().trim().min(20, 'Invalid reset token').max(256, 'Invalid reset token'),
});
const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(20, 'Invalid reset token').max(256, 'Invalid reset token'),
    newPassword: passwordSchema,
  })
  .strict();
const uploadProfilePhotoSchema = z
  .object({
    dataUri: z.string().min(1, 'Profile photo data is required'),
    filename: z.string().trim().max(255).optional(),
  })
  .strict();

interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status?: UserStatus | undefined;
  applicationStatus?: ApplicationStatus | undefined;
  studentFid?: string | undefined;
  profilePhoto?: ProfilePhotoDto | undefined;
  createdAt?: string | undefined;
}

function publicUser(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status?: UserStatus | undefined;
  applicationStatus?: ApplicationStatus | undefined;
  studentFid?: string | undefined;
  profilePhoto?: UserProfilePhoto | undefined;
  createdAt?: Date | string | undefined;
}): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.status ? { status: user.status } : {}),
    ...(user.applicationStatus ? { applicationStatus: user.applicationStatus } : {}),
    ...(user.studentFid ? { studentFid: user.studentFid } : {}),
    ...(user.profilePhoto
      ? {
          profilePhoto: {
            url: user.profilePhoto.url,
            publicId: user.profilePhoto.publicId,
            format: user.profilePhoto.format,
            sizeBytes: user.profilePhoto.sizeBytes,
            width: user.profilePhoto.width,
            height: user.profilePhoto.height,
            uploadedAt:
              typeof user.profilePhoto.uploadedAt === 'string'
                ? user.profilePhoto.uploadedAt
                : user.profilePhoto.uploadedAt.toISOString(),
          },
        }
      : {}),
    ...(user.createdAt
      ? {
          createdAt:
            typeof user.createdAt === 'string'
              ? user.createdAt
              : user.createdAt.toISOString(),
        }
      : {}),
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

export function getRefreshCookieSecurityOptions(
  nodeEnv: string = env.NODE_ENV,
): {
  httpOnly: true;
  secure: boolean;
  sameSite: 'none' | 'strict';
  path: string;
} {
  const isProduction = nodeEnv === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'strict',
    path: '/api/auth',
  };
}

function refreshCookieOptions() {
  return {
    ...getRefreshCookieSecurityOptions(),
    maxAge: durationSeconds(env.JWT_REFRESH_EXPIRES) * 1000,
  };
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie('refreshToken', getRefreshCookieSecurityOptions());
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
    sessionId: session.id,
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

router.get('/registration-portal', asyncRoute(async (_req, res) => {
  const portalStatus = await getRegistrationPortalStatus();
  res.json({
    success: true,
    data: portalStatus,
  });
}));

router.post('/register', registrationLimiter, asyncRoute(async (req, res) => {
  const portalStatus = await getRegistrationPortalStatus();
  if (!portalStatus.isOpen) {
    res.status(403).json({
      success: false,
      error: { code: 'REGISTRATION_CLOSED', message: 'Student registration is currently closed' },
    });
    return;
  }

  const input = registrationSchema.parse(req.body);
  assertUniversityEmail(input.email);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const session = await mongoose.startSession();
  try {
    let createdUser: { id: string; applicationStatus: ApplicationStatus } | undefined;
    await session.withTransaction(async () => {
      const [user] = await User.create(
        [
          {
            name: input.name,
            email: input.email,
            passwordHash,
            role: UserRole.STUDENT,
            status: UserStatus.ACTIVE,
            applicationStatus: ApplicationStatus.PENDING,
          },
        ],
        { session },
      );
      if (!user) {
        throw new Error('User creation returned empty document');
      }
      createdUser = { id: user.id, applicationStatus: user.applicationStatus ?? ApplicationStatus.PENDING };

      await recordAuditEvent({
        action: AuditAction.STUDENT_REGISTER,
        category: AuditCategory.AUTH,
        actor: { type: 'ANONYMOUS', role: 'guest' },
        target: { type: 'User', id: user.id },
        details: { userId: user.id },
        session,
        critical: true,
      });

      const activeAdmins = await User.find({
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      })
        .select('_id')
        .session(session);

      if (activeAdmins.length > 0) {
        await sendCriticalBulkNotifications(
          activeAdmins.map((admin) => ({
            recipientId: admin._id,
            type: NotificationType.ADMIN_NEW_APPLICATION,
            title: 'New Student Application',
            message: `A new student application has been submitted by ${input.name} and is awaiting review.`,
            link: '/admin/students',
            idempotencyKey: `ADMIN_NEW_APPLICATION:${user.id}`,
          })),
          session,
        );
      }
    });

    res.status(201).json({
      success: true,
      data: createdUser,
      message: 'Application submitted for administrator approval',
    });
  } catch (error) {
    void recordAuditEvent({
      action: AuditAction.STUDENT_REGISTER_FAILED,
      category: AuditCategory.AUTH,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: {
        reason:
          error instanceof Error &&
          error.name === 'MongoServerError' &&
          'code' in error &&
          (error as { code?: number }).code === 11000
            ? 'EMAIL_ALREADY_EXISTS'
            : 'REGISTRATION_FAILED',
      },
    }).catch(() => {});

    if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
      throw conflict('An account already exists for this email address');
    }
    throw error;
  } finally {
    await session.endSession();
  }
}));

router.post('/login', authIpLimiter, authAccountLimiter, asyncRoute(async (req, res) => {
  const input = credentialsSchema.parse(req.body);

  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    void recordAuditEvent({
      action: AuditAction.LOGIN_FAILURE,
      category: AuditCategory.AUTH,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { reason: 'INVALID_CREDENTIALS' },
    }).catch(() => {});
    throw unauthorized('Email or password is incorrect');
  }
  const emailDomain = input.email.slice(input.email.lastIndexOf('@') + 1);
  const isApprovedAdminEmailException =
    user.role === UserRole.ADMIN &&
    input.email === env.INITIAL_ADMIN_EMAIL_EXCEPTION;
  if (emailDomain !== env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase() && !isApprovedAdminEmailException) {
    void recordAuditEvent({
      action: AuditAction.LOGIN_FAILURE,
      category: AuditCategory.AUTH,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { reason: 'INVALID_EMAIL_DOMAIN' },
    }).catch(() => {});
    throw unauthorized('Email or password is incorrect');
  }
  if (
    user.status !== UserStatus.ACTIVE ||
    (user.role === UserRole.STUDENT && user.applicationStatus !== ApplicationStatus.APPROVED)
  ) {
    void recordAuditEvent({
      action: AuditAction.LOGIN_FAILURE,
      category: AuditCategory.AUTH,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { reason: 'ACCOUNT_NOT_PERMITTED' },
    }).catch(() => {});
    throw unauthorized('This account is not permitted to sign in');
  }

  const session = await createSession({
    id: user._id.toString(),
    role: user.role,
    tokenVersion: user.tokenVersion,
  });

  void recordAuditEvent({
    action: AuditAction.LOGIN_SUCCESS,
    category: AuditCategory.AUTH,
    actor: { type: 'AUTHENTICATED', id: user.id, role: user.role },
    target: { type: 'User', id: user.id },
    details: {
      userId: user.id,
      role: user.role,
      sessionTokenId: session.sessionId,
    },
  }).catch(() => {});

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
        status: user.status,
        applicationStatus: user.applicationStatus,
        studentFid: user.studentFid,
        profilePhoto: user.profilePhoto,
        createdAt: user.createdAt,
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

  void recordAuditEvent({
    action: AuditAction.TOKEN_REFRESH,
    category: AuditCategory.AUTH,
    actor: { type: 'AUTHENTICATED', id: user.id, role: user.role },
    target: { type: 'User', id: user.id },
    details: { userId: user.id },
  }).catch(() => {});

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
        status: user.status,
        applicationStatus: user.applicationStatus,
        studentFid: user.studentFid,
        profilePhoto: user.profilePhoto,
        createdAt: user.createdAt,
      }),
    },
  });
}));

router.post('/logout', asyncRoute(async (req, res) => {
  let loggedOutUserId: string | undefined;
  const refreshToken = req.cookies.refreshToken;
  if (typeof refreshToken === 'string') {
    const session = await AuthSession.findOneAndUpdate(
      { refreshTokenHash: hashToken(refreshToken), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
    if (session) {
      loggedOutUserId = session.userId.toString();
    }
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
        loggedOutUserId = payload.sub;
        await AuthSession.updateOne(
          { _id: payload.sid, userId: payload.sub, revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date() } },
        );
      }
    } catch (error) {
      if (!(error instanceof JsonWebTokenError)) throw error;
    }
  }
  if (loggedOutUserId) {
    void recordAuditEvent({
      action: AuditAction.LOGOUT,
      category: AuditCategory.AUTH,
      actor: { type: 'AUTHENTICATED', id: loggedOutUserId, role: 'user' },
      target: { type: 'User', id: loggedOutUserId },
      details: { userId: loggedOutUserId },
    }).catch(() => {});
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
        status: user.status,
        applicationStatus: user.applicationStatus,
        studentFid: user.studentFid,
        profilePhoto: user.profilePhoto,
        createdAt: user.createdAt,
      }),
    },
  });
}));

router.patch('/change-password', authenticateToken, asyncRoute(async (req, res) => {
  if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
    throw unauthorized('Authentication required');
  }

  const input = changePasswordSchema.parse(req.body);

  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!user || user.status !== UserStatus.ACTIVE) {
    throw unauthorized('User account not found or inactive');
  }

  const isCurrentValid = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    throw unauthorized('Current password is incorrect');
  }

  if (input.currentPassword === input.newPassword) {
    throw unprocessable('New password must be different from current password');
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await User.updateOne(
        { _id: user._id },
        {
          $set: { passwordHash },
          $inc: { tokenVersion: 1 },
        },
        { session },
      );

      await AuthSession.updateMany(
        { userId: user._id, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } },
        { session },
      );

      await recordAuditEvent({
        action: AuditAction.PASSWORD_CHANGED,
        category: AuditCategory.AUTH,
        actor: {
          type: 'AUTHENTICATED',
          id: user.id,
          role: user.role,
        },
        target: {
          type: 'User',
          id: user.id,
        },
        details: {
          userId: user.id,
          role: user.role,
        },
        session,
        critical: true,
      });
    });
  } finally {
    await session.endSession();
  }

  clearRefreshCookie(res);

  res.json({
    success: true,
    data: {
      message: 'Password changed successfully. Please sign in with your new password.',
    },
  });
}));

router.post(
  '/forgot-password',
  passwordResetRequestIpLimiter,
  passwordResetRequestAccountLimiter,
  asyncRoute(async (req, res) => {
    const input = forgotPasswordSchema.parse(req.body);

    if (!isEmailServiceConfigured()) {
      throw new AppError(
        503,
        'EMAIL_NOT_CONFIGURED',
        'Email delivery service is not configured on the backend server. Contact your system administrator.',
      );
    }

    const user = await User.findOne({ email: input.email }).select('_id name email role status');
    if (user && user.role === UserRole.ADMIN && user.status === UserStatus.ACTIVE) {
      try {
        await issueAndSendPasswordReset({
          targetUser: user,
          initiatedBy: 'self',
        });
      } catch (err) {
        if (err instanceof AppError && err.code === 'EMAIL_NOT_CONFIGURED') {
          throw err;
        }
        logger.error('Admin self-service password reset email delivery failed', {
          errorName: err instanceof Error ? err.name : 'UnknownError',
          userId: user.id,
        });
      }
    }

    res.json({
      success: true,
      data: {
        message:
          'If an eligible administrator account exists for that email address, a password reset link has been sent.',
      },
    });
  }),
);

router.get(
  '/reset-password/validate',
  passwordResetTokenLimiter,
  asyncRoute(async (req, res) => {
    const query = resetPasswordTokenQuerySchema.parse(req.query);
    const validation = await validatePasswordResetToken(query.token);

    res.json({
      success: true,
      data: validation,
    });
  }),
);

router.post(
  '/reset-password',
  passwordResetTokenLimiter,
  asyncRoute(async (req, res) => {
    const input = resetPasswordSchema.parse(req.body);
    await completePasswordReset(input.token, input.newPassword);

    clearRefreshCookie(res);

    res.json({
      success: true,
      data: {
        message: 'Your password has been reset successfully. You can now sign in with your new password.',
      },
    });
  }),
);

router.post('/profile-photo', authenticateToken, asyncRoute(async (req, res) => {
  if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
    throw unauthorized('Authentication required');
  }

  const input = uploadProfilePhotoSchema.parse(req.body);
  const profilePhoto = await updateUserProfilePhoto(req.user.id, input);

  void recordAuditEvent({
    action: AuditAction.PROFILE_PHOTO_UPDATED,
    category: AuditCategory.USER,
    actor: {
      type: 'AUTHENTICATED',
      id: req.user.id,
      role: req.user.role,
    },
    target: {
      type: 'User',
      id: req.user.id,
    },
    details: {
      userId: req.user.id,
      publicId: profilePhoto.publicId,
      format: profilePhoto.format,
      sizeBytes: profilePhoto.sizeBytes,
    },
  }).catch(() => {});

  res.json({
    success: true,
    data: { profilePhoto },
    message: 'Profile photo updated successfully',
  });
}));

router.delete('/profile-photo', authenticateToken, asyncRoute(async (req, res) => {
  if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
    throw unauthorized('Authentication required');
  }

  const removed = await removeUserProfilePhoto(req.user.id);

  if (removed) {
    void recordAuditEvent({
      action: AuditAction.PROFILE_PHOTO_REMOVED,
      category: AuditCategory.USER,
      actor: {
        type: 'AUTHENTICATED',
        id: req.user.id,
        role: req.user.role,
      },
      target: {
        type: 'User',
        id: req.user.id,
      },
      details: {
        userId: req.user.id,
      },
    }).catch(() => {});
  }

  res.json({
    success: true,
    data: { removed },
    message: removed ? 'Profile photo removed successfully' : 'No profile photo found to remove',
  });
}));

export default router;
