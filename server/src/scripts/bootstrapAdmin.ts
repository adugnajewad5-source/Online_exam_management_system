import mongoose, { Schema } from 'mongoose';
import bcrypt from 'bcryptjs';
import { UserRole, UserStatus } from '@exam-system/shared';
import { connectDatabase } from '../config/database';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { User } from '../modules/auth/user.model';

const setupStateSchema = new Schema(
  { _id: { type: String, required: true } },
  { versionKey: false },
);
const SetupState = mongoose.model('InitialAdminSetup', setupStateSchema);

function sanitizeErrorMessage(message: string): string {
  let sanitized = message;
  for (const secret of [
    process.env.MONGODB_URI,
    process.env.JWT_SECRET,
    process.env.INITIAL_ADMIN_PASSWORD,
  ]) {
    if (secret) sanitized = sanitized.split(secret).join('[redacted]');
  }
  return sanitized
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[redacted MongoDB URI]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]');
}

function safeErrorDetails(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError', message: 'A non-Error value was thrown during setup' };
  }

  const details: Record<string, unknown> = {
    name: error.name,
    message: sanitizeErrorMessage(error.message),
  };
  if ('code' in error && (typeof error.code === 'string' || typeof error.code === 'number')) {
    details.code = error.code;
  }

  const cause = 'cause' in error ? error.cause : undefined;
  if (cause instanceof Error) {
    details.cause = {
      name: cause.name,
      message: sanitizeErrorMessage(cause.message),
      ...('code' in cause &&
      (typeof cause.code === 'string' || typeof cause.code === 'number')
        ? { code: cause.code }
        : {}),
    };
  }
  return details;
}

async function createInitialAdmin(): Promise<void> {
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!email || !password || !zodEmailIsValid(email) || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(
      'Set INITIAL_ADMIN_EMAIL to a university email and INITIAL_ADMIN_PASSWORD to 12-72 UTF-8 bytes before running setup.',
    );
  }
  if (!isAllowedInitialAdminEmail(email)) {
    throw new Error(
      `INITIAL_ADMIN_EMAIL must end in @${env.UNIVERSITY_EMAIL_DOMAIN} or match the configured initial-admin email exception.`,
    );
  }

  await connectDatabase();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const adminExists = await User.exists({ role: UserRole.ADMIN }).session(session);
      if (adminExists) throw new Error('An administrator already exists; initial setup is one-time only.');

      await SetupState.create([{ _id: 'initial-admin-created' }], { session });
      const passwordHash = await bcrypt.hash(password, 12);
      await User.create(
        [{
          name: 'System Administrator',
          email,
          passwordHash,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
        }],
        { session },
      );
    });
    logger.info('Initial administrator created');
  } finally {
    await session.endSession();
    await mongoose.disconnect();
  }
}

function zodEmailIsValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isAllowedInitialAdminEmail(email: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  return (
    normalizedEmail.slice(normalizedEmail.lastIndexOf('@') + 1) ===
      env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase() ||
    normalizedEmail === env.INITIAL_ADMIN_EMAIL_EXCEPTION
  );
}

if (require.main === module) {
  createInitialAdmin().catch((error: unknown) => {
    logger.error('Initial administrator setup failed', { error: safeErrorDetails(error) });
    process.exitCode = 1;
  });
}
