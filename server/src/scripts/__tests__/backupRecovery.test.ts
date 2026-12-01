/**
 * Backup and Recovery Script Test Suite.
 * Validates:
 * - Credential sanitization (zero password/username leakage).
 * - Target database safety guards (prevention of accidental production overwrite).
 * - Cryptographic SHA-256 hashing and gzip magic header verification.
 * - Manifest generation and tamper detection.
 * - Dry-run and simulation workflows.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  sanitizeMongoUri,
  extractDatabaseName,
  validateRestoreSafety,
  computeFileSha256,
  verifyGzipHeader,
} from '../backupUtils';
import { executeBackup } from '../backupDatabase';
import { executeRestore } from '../restoreDatabase';
import { verifyBackupArchive } from '../verifyBackup';

describe('Backup and Recovery Tooling & Safety Verification', () => {
  describe('URI Redaction & Database Extraction', () => {
    it('redacts credentials from mongodb+srv URIs', () => {
      const raw = 'mongodb+srv://adminUser:SuperSecret123@cluster0.mongodb.net/examinity?retryWrites=true';
      const sanitized = sanitizeMongoUri(raw);
      expect(sanitized).not.toContain('adminUser');
      expect(sanitized).not.toContain('SuperSecret123');
      expect(sanitized).toContain('mongodb+srv://[redacted_user]:***@cluster0.mongodb.net/examinity');
    });

    it('redacts credentials from standard mongodb URIs with ports', () => {
      const raw = 'mongodb://app_db_user:my_secret_pass@127.0.0.1:27017/prod_exam_db';
      const sanitized = sanitizeMongoUri(raw);
      expect(sanitized).not.toContain('app_db_user');
      expect(sanitized).not.toContain('my_secret_pass');
      expect(sanitized).toBe('mongodb://[redacted_user]:***@127.0.0.1:27017/prod_exam_db');
    });

    it('extracts database name cleanly from URIs with query parameters', () => {
      const uriWithQuery = 'mongodb+srv://u:p@cluster.net/production_db?w=majority&appName=exam';
      expect(extractDatabaseName(uriWithQuery)).toBe('production_db');

      const standardUri = 'mongodb://127.0.0.1:27017/staging_db';
      expect(extractDatabaseName(standardUri)).toBe('staging_db');

      expect(extractDatabaseName('')).toBeNull();
    });
  });

  describe('Restore Safety Policy & Production Overwrite Prevention', () => {
    it('blocks restore when target matches production and no flags are passed', () => {
      const check = validateRestoreSafety({
        targetDb: 'examinity',
        productionDb: 'examinity',
        confirmOverwrite: false,
        allowProductionRestore: false,
      });

      expect(check.isSafe).toBe(false);
      expect(check.isProductionTarget).toBe(true);
      expect(check.reason).toContain('Refusing to restore over production without the --confirm-production-overwrite flag');
    });

    it('blocks restore when CLI flag is passed but environment variable ALLOW_PRODUCTION_RESTORE is false', () => {
      const check = validateRestoreSafety({
        targetDb: 'examinity',
        productionDb: 'examinity',
        confirmOverwrite: true,
        allowProductionRestore: false,
      });

      expect(check.isSafe).toBe(false);
      expect(check.isProductionTarget).toBe(true);
      expect(check.reason).toContain('ALLOW_PRODUCTION_RESTORE=true');
    });

    it('permits restore over production ONLY when BOTH flag AND environment variable are present', () => {
      const check = validateRestoreSafety({
        targetDb: 'examinity',
        productionDb: 'examinity',
        confirmOverwrite: true,
        allowProductionRestore: true,
      });

      expect(check.isSafe).toBe(true);
      expect(check.isProductionTarget).toBe(true);
      expect(check.reason).toBeUndefined();
    });

    it('permits restore into a non-production test database by default', () => {
      const check = validateRestoreSafety({
        targetDb: 'examinity_restored_test',
        productionDb: 'examinity',
        confirmOverwrite: false,
        allowProductionRestore: false,
      });

      expect(check.isSafe).toBe(true);
      expect(check.isProductionTarget).toBe(false);
    });
  });

  describe('Cryptographic Verification & Gzip Validation', () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-test-'));
    });

    afterEach(() => {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('identifies valid gzip magic header [0x1f, 0x8b]', async () => {
      const validGzipFile = path.join(tempDir, 'valid.gz');
      const validHeader = Buffer.from([0x1f, 0x8b, 0x08, 0x00]);
      fs.writeFileSync(validGzipFile, validHeader);

      const isValid = await verifyGzipHeader(validGzipFile);
      expect(isValid).toBe(true);

      const invalidFile = path.join(tempDir, 'plain.txt');
      fs.writeFileSync(invalidFile, Buffer.from('NOT_GZIP_FILE_DATA'));

      const isInvalid = await verifyGzipHeader(invalidFile);
      expect(isInvalid).toBe(false);
    });

    it('computes consistent SHA-256 hashes for files', async () => {
      const testFile = path.join(tempDir, 'test.dat');
      fs.writeFileSync(testFile, 'HELLO_MONGODB_BACKUP_TEST');

      const hash1 = await computeFileSha256(testFile);
      const hash2 = await computeFileSha256(testFile);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64); // 64 hex chars
    });

    it('executes backup in simulate mode and generates verified manifest', async () => {
      const backupDir = path.join(tempDir, 'backups');
      const manifest = await executeBackup({
        uri: 'mongodb://localhost:27017/examinity_prod',
        outDir: backupDir,
        archiveName: 'sim_test.gz',
        simulate: true,
      });

      expect(manifest).not.toBeNull();
      expect(manifest?.archiveName).toBe('sim_test.gz');
      expect(manifest?.isVerified).toBe(true);
      expect(manifest?.fileSizeBytes).toBeGreaterThan(0);
      expect(manifest?.sha256).toHaveLength(64);

      const manifestOnDisk = path.join(backupDir, 'sim_test.gz.manifest.json');
      expect(fs.existsSync(manifestOnDisk)).toBe(true);

      // Verify the generated archive using verifyBackupArchive
      const verifyResult = await verifyBackupArchive({
        archivePath: path.join(backupDir, 'sim_test.gz'),
      });

      expect(verifyResult.isValid).toBe(true);
      expect(verifyResult.hasValidGzipHeader).toBe(true);
      expect(verifyResult.manifestVerified).toBe(true);
      expect(verifyResult.errors).toHaveLength(0);
    });

    it('detects corrupted or tampered archive when SHA-256 does not match manifest', async () => {
      const backupDir = path.join(tempDir, 'backups');
      await executeBackup({
        uri: 'mongodb://localhost:27017/examinity_prod',
        outDir: backupDir,
        archiveName: 'tamper_test.gz',
        simulate: true,
      });

      const archiveFile = path.join(backupDir, 'tamper_test.gz');

      // Tamper with the archive file by appending corrupt bytes
      fs.appendFileSync(archiveFile, Buffer.from('CORRUPTED_EXTRA_BYTES'));

      const verifyResult = await verifyBackupArchive({
        archivePath: archiveFile,
      });

      expect(verifyResult.isValid).toBe(false);
      expect(verifyResult.manifestVerified).toBe(false);
      expect(verifyResult.errors.some((e) => e.includes('SHA-256 mismatch'))).toBe(true);
    });

    it('safely simulates restore to isolated test database', async () => {
      const backupDir = path.join(tempDir, 'backups');
      await executeBackup({
        uri: 'mongodb://localhost:27017/examinity_prod',
        outDir: backupDir,
        archiveName: 'restore_test.gz',
        simulate: true,
      });

      const archiveFile = path.join(backupDir, 'restore_test.gz');

      // Restoring to safe test DB should succeed in simulate mode
      await expect(
        executeRestore({
          archivePath: archiveFile,
          targetUri: 'mongodb://localhost:27017/examinity_prod',
          targetDb: 'examinity_restored_test',
          simulate: true,
        }),
      ).resolves.not.toThrow();

      // Restoring over production DB without authorization should be rejected
      await expect(
        executeRestore({
          archivePath: archiveFile,
          targetUri: 'mongodb://localhost:27017/examinity_prod',
          targetDb: 'examinity_prod',
          productionDb: 'examinity_prod',
          simulate: true,
        }),
      ).rejects.toThrow('Refusing to restore over production without the --confirm-production-overwrite flag');
    });

    it('runs dry-run backup without writing any files to disk', async () => {
      const backupDir = path.join(tempDir, 'backups_dry');
      const manifest = await executeBackup({
        uri: 'mongodb://localhost:27017/examinity_prod',
        outDir: backupDir,
        archiveName: 'dry.gz',
        dryRun: true,
      });

      expect(manifest).toBeNull();
      expect(fs.existsSync(backupDir)).toBe(false);
    });
  });
});
