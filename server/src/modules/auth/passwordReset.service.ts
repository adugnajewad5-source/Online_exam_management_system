import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import mongoose from 'mongoose';
import {
  ApplicationStatus,
  AuditAction,
  AuditCategory,
  NotificationType,
  UserRole,
  UserStatus,
} from '@exam-system/shared';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditEvent } from '../audit/audit.service';
import { sendCriticalNotification } from '../notifications/notifications.service';
import {
  buildPasswordResetLink,
  isEmailServiceConfigured,
  sendPasswordChangedNotificationEmail,
  sendPasswordResetEmail,
} from '../../services/email.service';
import { PasswordResetToken, PasswordResetInitiator } from './passwordResetToken.model';
import { AuthSession } from './session.model';
import { User, UserDocument } from './user.model';

export function hashResetToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function maskEmailAddress(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] ?? '*'}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export async function issueAndSendPasswordReset(params: {
  targetUser: Pick<UserDocument, '_id' | 'id' | 'name' | 'email' | 'role'>;
  initiatedBy: PasswordResetInitiator;
  adminId?: string;
  verificationMethod?: string;
}): Promise<{ expiresAt: Date }> {
  if (!isEmailServiceConfigured()) {
    throw new AppError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery service is not configured. Configure RESEND_API_KEY (or SMTP credentials) and EMAIL_FROM on the server.',
    );
  }

  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashResetToken(rawToken);
  const expiresMinutes = env.PASSWORD_RESET_EXPIRES_MINUTES;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresMinutes * 60 * 1000);

  const session = await mongoose.startSession();
  let createdTokenId: mongoose.Types.ObjectId | undefined;
  try {
    await session.withTransaction(async () => {
      await PasswordResetToken.updateMany(
        {
          userId: params.targetUser._id,
          usedAt: { $exists: false },
          invalidatedAt: { $exists: false },
        },
        { $set: { invalidatedAt: now } },
        { session },
      );

      const [created] = await PasswordResetToken.create(
        [
          {
            userId: params.targetUser._id,
            tokenHash,
            initiatedBy: params.initiatedBy,
            ...(params.adminId && mongoose.isValidObjectId(params.adminId)
              ? { initiatedByAdminId: new mongoose.Types.ObjectId(params.adminId) }
              : {}),
            ...(params.verificationMethod ? { verificationMethod: params.verificationMethod } : {}),
            expiresAt,
          },
        ],
        { session },
      );
      if (!created) {
        throw new Error('Failed to create password reset token');
      }
      createdTokenId = created._id as mongoose.Types.ObjectId;
    });
  } finally {
    await session.endSession();
  }

  const resetUrl = buildPasswordResetLink(rawToken);

  try {
    await sendPasswordResetEmail({
      to: params.targetUser.email,
      name: params.targetUser.name,
      role: params.targetUser.role,
      resetUrl,
      expiresMinutes,
      initiatedBy: params.initiatedBy,
    });
  } catch (emailErr) {
    if (createdTokenId) {
      await PasswordResetToken.updateOne(
        { _id: createdTokenId },
        { $set: { invalidatedAt: new Date() } },
      ).catch(() => {});
    }
    throw emailErr;
  }

  await recordAuditEvent({
    action: AuditAction.PASSWORD_RESET_REQUESTED,
    category: AuditCategory.AUTH,
    actor:
      params.initiatedBy === 'admin' && params.adminId
        ? { type: 'AUTHENTICATED', id: params.adminId, role: UserRole.ADMIN }
        : { type: 'ANONYMOUS', role: params.targetUser.role },
    target: { type: 'User', id: params.targetUser.id },
    details: {
      targetUserId: params.targetUser.id,
      targetRole: params.targetUser.role,
      initiatedBy: params.initiatedBy,
      ...(params.adminId ? { adminId: params.adminId } : {}),
    },
    critical: true,
  });

  return { expiresAt };
}

export async function validatePasswordResetToken(rawToken: string): Promise<{
  valid: true;
  expiresAt: string;
  role: UserRole;
  maskedEmail: string;
}> {
  const trimmed = rawToken.trim();
  if (trimmed.length < 20 || trimmed.length > 256) {
    throw new AppError(
      400,
      'RESET_TOKEN_INVALID',
      'This password reset link is invalid or malformed.',
    );
  }

  const tokenHash = hashResetToken(trimmed);
  const tokenDoc = await PasswordResetToken.findOne({ tokenHash }).select(
    '_id userId expiresAt usedAt invalidatedAt',
  );

  if (!tokenDoc) {
    throw new AppError(
      400,
      'RESET_TOKEN_INVALID',
      'This password reset link is invalid or does not exist.',
    );
  }
  if (tokenDoc.usedAt) {
    throw new AppError(
      410,
      'RESET_TOKEN_USED',
      'This password reset link has already been used. Please request a new reset link.',
    );
  }
  if (tokenDoc.invalidatedAt) {
    throw new AppError(
      410,
      'RESET_TOKEN_INVALID',
      'This password reset link is no longer active because a newer link was issued.',
    );
  }
  if (tokenDoc.expiresAt <= new Date()) {
    throw new AppError(
      410,
      'RESET_TOKEN_EXPIRED',
      'This password reset link has expired. Please request a new reset link.',
    );
  }

  const user = await User.findById(tokenDoc.userId).select(
    '_id email role status applicationStatus',
  );
  if (
    !user ||
    user.status !== UserStatus.ACTIVE ||
    (user.role === UserRole.STUDENT && user.applicationStatus !== ApplicationStatus.APPROVED)
  ) {
    throw new AppError(
      400,
      'RESET_TOKEN_INVALID',
      'This account is not eligible for password reset.',
    );
  }

  return {
    valid: true,
    expiresAt: tokenDoc.expiresAt.toISOString(),
    role: user.role,
    maskedEmail: maskEmailAddress(user.email),
  };
}

export async function completePasswordReset(
  rawToken: string,
  newPassword: string,
): Promise<{ userId: string; role: UserRole }> {
  const trimmed = rawToken.trim();
  if (trimmed.length < 20 || trimmed.length > 256) {
    throw new AppError(
      400,
      'RESET_TOKEN_INVALID',
      'This password reset link is invalid or malformed.',
    );
  }

  const tokenHash = hashResetToken(trimmed);
  const now = new Date();
  let updatedUser: { id: string; name: string; email: string; role: UserRole } | null = null;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const consumedToken = await PasswordResetToken.findOneAndUpdate(
        {
          tokenHash,
          usedAt: { $exists: false },
          invalidatedAt: { $exists: false },
          expiresAt: { $gt: now },
        },
        { $set: { usedAt: now } },
        { new: true, session },
      );

      if (!consumedToken) {
        const existingToken = await PasswordResetToken.findOne({ tokenHash })
          .select('usedAt invalidatedAt expiresAt')
          .session(session);

        if (!existingToken) {
          throw new AppError(
            400,
            'RESET_TOKEN_INVALID',
            'This password reset link is invalid or does not exist.',
          );
        }
        if (existingToken.usedAt) {
          throw new AppError(
            410,
            'RESET_TOKEN_USED',
            'This password reset link has already been used. Please request a new reset link.',
          );
        }
        if (existingToken.invalidatedAt) {
          throw new AppError(
            410,
            'RESET_TOKEN_INVALID',
            'This password reset link is no longer active because a newer link was issued.',
          );
        }
        throw new AppError(
          410,
          'RESET_TOKEN_EXPIRED',
          'This password reset link has expired. Please request a new reset link.',
        );
      }

      await PasswordResetToken.updateMany(
        {
          userId: consumedToken.userId,
          _id: { $ne: consumedToken._id },
          usedAt: { $exists: false },
          invalidatedAt: { $exists: false },
        },
        { $set: { invalidatedAt: now } },
        { session },
      );

      const user = await User.findById(consumedToken.userId)
        .select('+passwordHash')
        .session(session);
      if (
        !user ||
        user.status !== UserStatus.ACTIVE ||
        (user.role === UserRole.STUDENT && user.applicationStatus !== ApplicationStatus.APPROVED)
      ) {
        throw new AppError(
          400,
          'RESET_TOKEN_INVALID',
          'This account is not eligible for password reset.',
        );
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);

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
        { $set: { revokedAt: now } },
        { session },
      );

      await recordAuditEvent({
        action: AuditAction.PASSWORD_RESET_COMPLETED,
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
          initiatedBy: consumedToken.initiatedBy,
        },
        session,
        critical: true,
      });

      const dashboardLink =
        user.role === UserRole.ADMIN
          ? '/admin'
          : user.role === UserRole.TEACHER
            ? '/teacher'
            : '/student';

      await sendCriticalNotification(
        {
          recipientId: user._id as mongoose.Types.ObjectId,
          type: NotificationType.PASSWORD_CHANGED,
          title: 'Password changed',
          message:
            'Your password was changed via a secure reset link and all prior active sessions were revoked.',
          link: dashboardLink,
          idempotencyKey: `password_reset_${consumedToken.id}`,
        },
        session,
      );

      updatedUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!updatedUser) {
    throw new Error('Password reset transaction failed unexpectedly');
  }

  const confirmedUser: { id: string; name: string; email: string; role: UserRole } = updatedUser;

  if (isEmailServiceConfigured()) {
    try {
      await sendPasswordChangedNotificationEmail({
        to: confirmedUser.email,
        name: confirmedUser.name,
      });
    } catch (emailErr) {
      logger.error('Failed to send password changed confirmation email', {
        errorName: emailErr instanceof Error ? emailErr.name : 'UnknownError',
        userId: confirmedUser.id,
      });
    }
  }

  return {
    userId: confirmedUser.id,
    role: confirmedUser.role,
  };
}
