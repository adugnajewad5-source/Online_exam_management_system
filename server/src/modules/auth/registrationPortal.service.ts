import mongoose from 'mongoose';
import {
  AuditAction,
  AuditCategory,
  UserRole,
  type RegistrationPortalStatusDto,
} from '@exam-system/shared';
import { env } from '../../config/env';
import { unauthorized } from '../../middleware/errorHandler';
import {
  STUDENT_REGISTRATION_PORTAL_KEY,
  SystemSetting,
} from '../../models/systemSetting.model';
import { recordAuditEvent } from '../audit/audit.service';

export function isEnvRegistrationWindowOpen(now = new Date()): boolean {
  return Boolean(
    env.STUDENT_REGISTRATION_START &&
      env.STUDENT_REGISTRATION_END &&
      now >= env.STUDENT_REGISTRATION_START &&
      now < env.STUDENT_REGISTRATION_END,
  );
}

function toPortalStatusDto(
  isOpen: boolean,
  updatedAt?: Date,
): RegistrationPortalStatusDto {
  return {
    isOpen,
    status: isOpen ? 'OPEN' : 'CLOSED',
    ...(updatedAt ? { updatedAt: updatedAt.toISOString() } : {}),
  };
}

/**
 * Returns the persisted student registration portal status from MongoDB.
 * Falls back to the legacy environment registration window only when no
 * persisted setting document has been saved yet (defaulting to CLOSED).
 */
export async function getRegistrationPortalStatus(
  now = new Date(),
): Promise<RegistrationPortalStatusDto> {
  const setting = await SystemSetting.findById(
    STUDENT_REGISTRATION_PORTAL_KEY,
  ).lean();

  if (setting) {
    return toPortalStatusDto(Boolean(setting.registrationOpen), setting.updatedAt);
  }

  return toPortalStatusDto(isEnvRegistrationWindowOpen(now));
}

/**
 * Persists the student registration portal status in MongoDB inside a
 * transaction and records a compliance audit event.
 */
export async function updateRegistrationPortalStatus(
  isOpen: boolean,
  adminUserId: string,
): Promise<RegistrationPortalStatusDto> {
  if (!mongoose.isValidObjectId(adminUserId)) {
    throw unauthorized('Administrator session is invalid');
  }

  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const existing = await SystemSetting.findById(
        STUDENT_REGISTRATION_PORTAL_KEY,
      ).session(session);
      const previousIsOpen = existing
        ? Boolean(existing.registrationOpen)
        : isEnvRegistrationWindowOpen();

      const updated = await SystemSetting.findOneAndUpdate(
        { _id: STUDENT_REGISTRATION_PORTAL_KEY },
        {
          $set: {
            registrationOpen: isOpen,
            updatedBy: new mongoose.Types.ObjectId(adminUserId),
          },
        },
        { upsert: true, new: true, session },
      );

      if (!updated) {
        throw new Error('Failed to persist student registration portal setting');
      }

      await recordAuditEvent({
        action: AuditAction.STUDENT_REGISTRATION_PORTAL_UPDATED,
        category: AuditCategory.SYSTEM,
        actor: {
          type: 'AUTHENTICATED',
          id: adminUserId,
          role: UserRole.ADMIN,
        },
        details: {
          isOpen,
          previousIsOpen,
          adminId: adminUserId,
        },
        session,
        critical: true,
      });

      return toPortalStatusDto(Boolean(updated.registrationOpen), updated.updatedAt);
    });
  } finally {
    await session.endSession();
  }
}
