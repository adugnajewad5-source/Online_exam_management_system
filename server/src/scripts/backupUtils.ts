/**
 * Backup and Recovery Shared Utilities.
 * Implements cryptographic verification, credential redaction,
 * and safety policy enforcement to protect production databases.
 */
import fs from 'fs';
import crypto from 'crypto';

export interface BackupManifest {
  createdAt: string;
  archivePath: string;
  archiveName: string;
  fileSizeBytes: number;
  sha256: string;
  databaseName: string;
  collections: string[];
  isVerified: boolean;
}

export const APPLICATION_COLLECTIONS = [
  'users',
  'authsessions',
  'academicterms',
  'courses',
  'classes',
  'enrollments',
  'exams',
  'examsessions',
  'questions',
  'questionbankitems',
  'fidsequences',
  'notifications',
  'auditlogs',
  'systemsettings',
];

/**
 * Redacts username and password from MongoDB connection URIs.
 * Never leaks raw credentials to terminal output or logs.
 */
export function sanitizeMongoUri(uri: string): string {
  if (!uri) return '[empty URI]';
  return uri.replace(
    /(mongodb(?:\+srv)?:\/\/)([^:@]+)(?::([^@]+))?@/i,
    '$1[redacted_user]:***@',
  );
}

/**
 * Extracts the database name from a standard or srv MongoDB URI.
 * Handles query strings and parameters safely.
 */
export function extractDatabaseName(uri: string): string | null {
  if (!uri) return null;
  try {
    // Strip scheme and credentials to parse path safely
    const withoutScheme = uri.replace(/^mongodb(?:\+srv)?:\/\//i, '');
    const pathAndQuery = withoutScheme.split('/')[1];
    if (!pathAndQuery) return null;
    const segments = pathAndQuery.split('?');
    const firstSegment = segments[0];
    const dbName = firstSegment ? firstSegment.trim() : '';
    return dbName || null;
  } catch {
    return null;
  }
}

/**
 * Computes SHA-256 hash of a file.
 */
export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (data) => hash.update(data));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', (err) => reject(err));
  });
}

/**
 * Verifies that the file starts with the standard gzip magic numbers [0x1f, 0x8b].
 */
export async function verifyGzipHeader(filePath: string): Promise<boolean> {
  try {
    const buffer = Buffer.alloc(2);
    const fd = await fs.promises.open(filePath, 'r');
    await fd.read(buffer, 0, 2, 0);
    await fd.close();
    return buffer[0] === 0x1f && buffer[1] === 0x8b;
  } catch {
    return false;
  }
}

export interface RestoreSafetyCheckInput {
  targetDb: string;
  productionDb: string;
  confirmOverwrite: boolean;
  allowProductionRestore: boolean;
}

export interface RestoreSafetyCheckResult {
  isSafe: boolean;
  isProductionTarget: boolean;
  reason?: string;
}

/**
 * Enforces strict production database protection during restore operations.
 * Fails closed if attempting to restore over the production database without
 * BOTH the explicit CLI flag and the environment variable.
 */
export function validateRestoreSafety(
  input: RestoreSafetyCheckInput,
): RestoreSafetyCheckResult {
  const normTarget = input.targetDb.trim().toLowerCase();
  const normProd = input.productionDb.trim().toLowerCase();

  const isProductionTarget = normTarget === normProd;

  if (isProductionTarget) {
    if (!input.confirmOverwrite) {
      return {
        isSafe: false,
        isProductionTarget: true,
        reason:
          'ABORTED: Target database matches the production database name. ' +
          'Refusing to restore over production without the --confirm-production-overwrite flag.',
      };
    }

    if (!input.allowProductionRestore) {
      return {
        isSafe: false,
        isProductionTarget: true,
        reason:
          'ABORTED: Refusing to restore over the production database. ' +
          'To restore to production, you must set ALLOW_PRODUCTION_RESTORE=true in your environment ' +
          'AND pass --confirm-production-overwrite. Alternatively, restore into a test database via --target-db=<test_db>.',
      };
    }
  }

  return {
    isSafe: true,
    isProductionTarget,
  };
}
