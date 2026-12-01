/**
 * Backup Verification Script.
 * Performs independent cryptographic verification of a backup archive.
 *
 * Verifies:
 * 1. File existence and non-zero byte size.
 * 2. Gzip magic header integrity.
 * 3. SHA-256 checksum calculation.
 * 4. Comparison against manifest metadata.
 *
 * Usage:
 *   npx ts-node src/scripts/verifyBackup.ts --archive=./backups/backup.gz [--manifest=./backups/backup.gz.manifest.json]
 */
import fs from 'fs';
import path from 'path';
import {
  BackupManifest,
  computeFileSha256,
  verifyGzipHeader,
} from './backupUtils';

export interface VerifyBackupOptions {
  archivePath?: string;
  manifestPath?: string;
}

export function parseVerifyArgs(args: string[]): VerifyBackupOptions {
  const options: VerifyBackupOptions = {};
  for (const arg of args) {
    if (arg.startsWith('--archive=')) {
      options.archivePath = arg.slice('--archive='.length);
    } else if (arg.startsWith('--manifest=')) {
      options.manifestPath = arg.slice('--manifest='.length);
    }
  }
  return options;
}

export interface VerificationResult {
  isValid: boolean;
  archivePath: string;
  fileSizeBytes: number;
  sha256: string;
  hasValidGzipHeader: boolean;
  manifestVerified: boolean;
  errors: string[];
}

export async function verifyBackupArchive(
  options: VerifyBackupOptions = {},
): Promise<VerificationResult> {
  const archivePath = options.archivePath;
  if (!archivePath) {
    throw new Error('Missing required argument: --archive=<path_to_backup_archive>');
  }

  const resolvedArchivePath = path.resolve(archivePath);
  const errors: string[] = [];

  if (!fs.existsSync(resolvedArchivePath)) {
    throw new Error(`Backup archive file not found: ${resolvedArchivePath}`);
  }

  const stats = fs.statSync(resolvedArchivePath);
  if (stats.size === 0) {
    errors.push('Archive file size is 0 bytes (empty file)');
  }

  const hasValidGzipHeader = await verifyGzipHeader(resolvedArchivePath);
  if (!hasValidGzipHeader) {
    errors.push('Archive file is corrupted or not a valid gzip file (invalid magic bytes)');
  }

  const sha256 = await computeFileSha256(resolvedArchivePath);

  // Check manifest
  const manifestPath =
    options.manifestPath || `${resolvedArchivePath}.manifest.json`;
  let manifestVerified = false;

  if (fs.existsSync(manifestPath)) {
    try {
      const manifest: BackupManifest = JSON.parse(
        fs.readFileSync(manifestPath, 'utf8'),
      );
      if (manifest.sha256 !== sha256) {
        errors.push(
          `SHA-256 mismatch: Calculated ${sha256} does not match manifest ${manifest.sha256}`,
        );
      } else if (manifest.fileSizeBytes !== stats.size) {
        errors.push(
          `File size mismatch: Actual ${stats.size} bytes does not match manifest ${manifest.fileSizeBytes} bytes`,
        );
      } else {
        manifestVerified = true;
      }
    } catch (err) {
      errors.push(`Failed to parse manifest at ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    console.warn(`⚠ No manifest file found at ${manifestPath}; verified archive independently.`);
  }

  const isValid = errors.length === 0;

  console.log('── Backup Verification Report ──');
  console.log(`Archive:         ${resolvedArchivePath}`);
  console.log(`Size:            ${(stats.size / 1024 / 1024).toFixed(2)} MB (${stats.size} bytes)`);
  console.log(`SHA-256 Digest:  ${sha256}`);
  console.log(`Gzip Header:     ${hasValidGzipHeader ? 'VALID' : 'INVALID'}`);
  console.log(`Manifest Check:  ${manifestVerified ? 'PASSED' : fs.existsSync(manifestPath) ? 'FAILED' : 'SKIPPED (no manifest)'}`);
  console.log(`Overall Result:  ${isValid ? 'PASSED (ARCHIVE IS VALID)' : 'FAILED'}`);

  if (errors.length > 0) {
    console.error('Validation Errors:');
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
  }

  return {
    isValid,
    archivePath: resolvedArchivePath,
    fileSizeBytes: stats.size,
    sha256,
    hasValidGzipHeader,
    manifestVerified,
    errors,
  };
}

// Direct CLI invocation
if (require.main === module) {
  const args = process.argv.slice(2);
  const options = parseVerifyArgs(args);
  verifyBackupArchive(options)
    .then((result) => {
      process.exit(result.isValid ? 0 : 1);
    })
    .catch((err) => {
      console.error('❌ Verification Error:');
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
