/**
 * MongoDB connection via Mongoose.
 * Call `connectDatabase()` once at server startup.
 * Mongoose manages the connection pool automatically.
 */
import mongoose from 'mongoose';
import { env } from './env';
import { logger } from './logger';

import { User } from '../modules/auth/user.model';
import { AuthSession } from '../modules/auth/session.model';
import { PasswordResetToken } from '../modules/auth/passwordResetToken.model';
import { AcademicTerm } from '../modules/academic/academicTerm.model';
import { Course } from '../modules/academic/course.model';
import { Class } from '../modules/academic/class.model';
import { Enrollment } from '../modules/academic/enrollment.model';
import { Exam } from '../modules/exams/exam.model';
import { ExamSession } from '../modules/exams/examSession.model';
import { Question } from '../modules/exams/question.model';
import { QuestionBankItem } from '../modules/questionBank/questionBank.model';
import { FidSequence } from '../modules/users/fidSequence.model';
import { CloudinaryCleanupJob } from '../modules/users/cloudinaryCleanup.model';
import { Notification } from '../models/notification.model';
import { SystemSetting } from '../models/systemSetting.model';

export interface AppReadinessState {
  isDbConnected: boolean;
  areIndexesReady: boolean;
  isTransactionSupported: boolean;
}

const readiness: AppReadinessState = {
  isDbConnected: false,
  areIndexesReady: false,
  isTransactionSupported: false,
};

export function getReadinessState(): AppReadinessState {
  return {
    isDbConnected: mongoose.connection.readyState === 1,
    areIndexesReady: readiness.areIndexesReady,
    isTransactionSupported: readiness.isTransactionSupported,
  };
}

export function setIndexesReady(ready: boolean): void {
  readiness.areIndexesReady = ready;
}

export function setTransactionSupported(supported: boolean): void {
  readiness.isTransactionSupported = supported;
}

export async function connectDatabase(
  uri: string = process.env.MONGODB_URI || env.MONGODB_URI,
): Promise<void> {
  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 50,
      minPoolSize: 5,
      socketTimeoutMS: 45000,
    });
    logger.info('MongoDB connected');
  } catch (error) {
    logger.error('MongoDB connection failed', { error });
    throw error;
  }
}

/**
 * Initializes and builds all Mongoose model indexes explicitly before accepting HTTP traffic.
 * Guarantees that unique constraints, TTL indexes, and partial indexes are fully ready.
 */
export async function initializeDatabaseIndexes(): Promise<void> {
  await Promise.all([
    User.init(),
    AuthSession.init(),
    PasswordResetToken.init(),
    AcademicTerm.init(),
    Course.init(),
    Class.init(),
    Enrollment.init(),
    Exam.init(),
    ExamSession.init(),
    Question.init(),
    QuestionBankItem.init(),
    FidSequence.init(),
    CloudinaryCleanupJob.init(),
    Notification.init(),
    SystemSetting.init(),
  ]);
  readiness.areIndexesReady = true;
  logger.info('Database indexes initialized across all 13 models');
}

export interface TransactionReadiness {
  isSupported: boolean;
  topology: 'ReplicaSet' | 'Sharded' | 'Standalone' | 'Unknown';
  setName?: string;
  sessionsSupported: boolean;
}

/**
 * Non-mutating verification of MongoDB cluster topology and transaction capability.
 * Inspects `hello` command and confirms logical session allocation without modifying any data.
 */
export async function verifyTransactionReadiness(): Promise<TransactionReadiness> {
  const adminDb = mongoose.connection.db?.admin();
  if (!adminDb) {
    readiness.isTransactionSupported = false;
    return { isSupported: false, topology: 'Unknown', sessionsSupported: false };
  }

  try {
    const hello = await adminDb.command({ hello: 1 });
    const sessionsSupported = typeof hello.logicalSessionTimeoutMinutes === 'number';
    const isReplicaSet = typeof hello.setName === 'string';
    const isSharded = hello.msg === 'isdbgrid';
    const wireVersion = typeof hello.maxWireVersion === 'number' ? hello.maxWireVersion : 0;

    const wireVersionSupported = isSharded ? wireVersion >= 8 : wireVersion >= 7;
    const isSupported = sessionsSupported && (isReplicaSet || isSharded) && wireVersionSupported;

    let topology: TransactionReadiness['topology'] = 'Unknown';
    if (isReplicaSet) topology = 'ReplicaSet';
    else if (isSharded) topology = 'Sharded';
    else topology = 'Standalone';

    if (isSupported) {
      try {
        const session = await mongoose.startSession();
        session.endSession();
      } catch (sessionErr) {
        logger.warn('Failed to acquire test session despite replica-set topology', { error: sessionErr });
        readiness.isTransactionSupported = false;
        return { isSupported: false, topology, setName: hello.setName, sessionsSupported: false };
      }
    }

    readiness.isTransactionSupported = isSupported;
    return {
      isSupported,
      topology,
      setName: hello.setName,
      sessionsSupported,
    };
  } catch (cmdErr) {
    logger.error('Failed to query MongoDB hello command', { error: cmdErr });
    readiness.isTransactionSupported = false;
    return { isSupported: false, topology: 'Unknown', sessionsSupported: false };
  }
}

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected');
});

mongoose.connection.on('error', (err) => {
  logger.error('MongoDB error', { error: err });
});
