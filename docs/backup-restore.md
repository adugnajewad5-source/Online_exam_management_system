# Database Backup, Disaster Recovery & Operational Readiness Runbook

## 1. Overview & Architecture

The Online Examination Management System utilizes a multi-tiered backup and recovery strategy designed to protect institutional examination records, audit trails, and student submissions.

Backup mechanisms operate at two complementary layers:
1. **Automated Infrastructure Layer:** Continuous MongoDB Atlas automated backups with Point-In-Time Recovery (PITR) and scheduled cloud snapshots.
2. **Application Utility Layer:** Command-line database tools (`mongodump` and `mongorestore`) executed through automated scripts with cryptographic SHA-256 verification and strict production overwrite protection.

---

## 2. Institutional Policy & Governance Requirements

> [!IMPORTANT]
> The following parameters govern institutional service level agreements (SLAs) and **require formal institutional approval** by the academic board and IT steering committee prior to production launch:

| Governance Parameter | Proposed Baseline | Institutional Approval Status |
|---|---|---|
| **Recovery Point Objective (RPO)** | Maximum acceptable data loss window of 1 hour (or continuous PITR) | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Recovery Time Objective (RTO)** | Restore and service availability restored within 30–60 minutes | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Snapshot Frequency** | Continuous PITR oplog + daily automated full snapshot at 02:00 UTC | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Daily Snapshot Retention** | Retain daily backups for 30 calendar days | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Weekly Snapshot Retention** | Retain weekly backups for 12 months | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Academic Term Archival** | Retain final term examination records and audit logs for 7 academic years | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Offsite Storage Location** | Dedicated, air-gapped S3/GCS bucket in secondary geographic region | `[PENDING INSTITUTIONAL APPROVAL]` |
| **Authorized DR Lead** | Designated campus system administrator or IT infrastructure owner | `[PENDING INSTITUTIONAL APPROVAL]` |

---

## 3. How to Create a Backup

### A. Application CLI Tool (Automated / Manual)
Run the automated backup script from the project root:

```bash
# Pre-flight check without modifying or writing any data
npm run backup -- --dry-run

# Standard backup into ./backups directory
npm run backup

# Specify a custom destination directory and archive name
npm run backup -- --out-dir=/var/backups/examinity --archive=examinity_pre_exam_20261130.gz
```

#### Security & Output Guarantees:
- **Zero Credential Leakage:** MongoDB usernames, passwords, and connection strings are automatically redacted from logs and console output.
- **Atomic Integrity Validation:** The script validates non-zero file size, confirms valid gzip magic bytes (`0x1f, 0x8b`), and computes a cryptographic SHA-256 digest.
- **Manifest Generation:** A paired `.manifest.json` file is generated alongside the archive containing creation timestamp, exact byte size, SHA-256 checksum, database name, and collection catalog.

### B. MongoDB Atlas Cloud Console (Infrastructure Layer)
1. Sign in to the MongoDB Atlas management console.
2. Navigate to **Database Deployments → Clusters → [Target Cluster] → Backup**.
3. Under **Snapshots**, click **Take Snapshot**.
4. Enter an institutional reference (e.g. `Pre-Final-Exams-2026-Fall`).
5. Confirm snapshot creation.

---

## 4. Secure Storage & Air-Gapped Archival

1. **Access Segregation:** The application runtime credentials (`MONGODB_URI` in `server/.env`) must **never** possess permissions to delete or manage backups.
2. **Storage Encryption:** All backup archives and object storage buckets must enforce AES-256 encryption at rest (AWS KMS or Google Cloud KMS managed keys).
3. **Transport Security:** Backups transferred across network boundaries must strictly use TLS 1.3 / HTTPS.
4. **Immutability (WORM):** In compliance with academic record retention policies, configure Object Lock / Versioning on backup storage buckets to prevent accidental deletion or ransomware modification.

---

## 5. How to Verify a Backup

Before trusting any backup archive, perform independent verification using the verification script:

```bash
# Verify archive integrity and match against its manifest
npm run verify-backup -- --archive=./backups/backup_examinity_2026-11-30.gz

# Verify using an explicit manifest path
npm run verify-backup -- --archive=./backups/backup.gz --manifest=./backups/backup.gz.manifest.json
```

### Verification Criteria:
1. **File Existence & Size:** Archive file exists and is strictly greater than 0 bytes.
2. **Gzip Header Magic:** Validates binary bytes `0x1f, 0x8b` to ensure file is not truncated or corrupted.
3. **Cryptographic Checksum:** Recomputes file SHA-256 and verifies exact match against the `.manifest.json`.
4. **Dry-Run Test:** Executes `mongorestore --dryRun` against a test cluster to ensure BSON records are decodable.

---

## 6. How to Restore into an Isolated Test Database

> [!CAUTION]
> **Never restore directly over the live production database.**
> Restores must always target an isolated test database (e.g. `examinity_restored_test`) or a separate staging cluster.

### Step 1: Pre-Flight Safety Check (Dry-Run)
Test the archive and connection without mutating any database records:

```bash
npm run restore -- --archive=./backups/backup.gz --dry-run
```

### Step 2: Execute Restore to Test Database
By default, the restore tool directs collections to `<prod_db>_restored_test` to prevent production collisions:

```bash
# Restore to safe test database
npm run restore -- --archive=./backups/backup.gz --target-db=examinity_restored_test
```

### Step 3: Production Overwrite Safeguard
If an emergency disaster recovery scenario genuinely requires restoring over production:
- The operator must pass the explicit CLI flag `--confirm-production-overwrite`.
- The operator must set `ALLOW_PRODUCTION_RESTORE=true` in the environment.
- Any attempt to target the production database without **both** requirements will immediately abort.

---

## 7. Post-Restore Verification Checklist

After restoring into the test database, verify all 12 core application collections and their indexes before certifying the database:

### 1. Document Count Verification
Connect with `mongosh` and inspect document counts against baseline records:

```javascript
use examinity_restored_test;

// Academic Structure
db.academicterms.countDocuments();
db.courses.countDocuments();
db.classes.countDocuments();
db.enrollments.countDocuments();

// Accounts & Identity
db.users.countDocuments();
db.authsessions.countDocuments();
db.fidsequences.countDocuments();

// Examinations & Proctored Sessions
db.exams.countDocuments();
db.questions.countDocuments();
db.questionbankitems.countDocuments();
db.examsessions.countDocuments();

// Auditing & Notifications
db.auditlogs.countDocuments();
db.notifications.countDocuments();
```

### 2. Index Verification
Verify that model indexes are intact or explicitly rebuilt:
```javascript
// Check unique constraints
db.users.getIndexes();
db.enrollments.getIndexes();
db.notifications.getIndexes(); // Verifies unique { recipientId: 1, idempotencyKey: 1 }
```
Re-initialize indexes via the server application startup routine (`initializeDatabaseIndexes()`).

### 3. Application Smoke Test
Configure a staging backend server pointing to the restored database:
1. `GET /api/health` -> verify `{ status: "ok", database: "connected", indexes: "ready" }`.
2. `GET /api/health/readiness` -> verify `{ status: "ok", transactions: "supported" }`.
3. Sign in with administrator credentials.
4. Verify student exam session results and recent audit logs are queryable.

---

## 8. Incident Response & Failure Handling Runbook

```
                         [Backup / Restore Failure Alert]
                                       │
                                       ▼
                     Is the failure during BACKUP creation?
                      ├── YES ──► 1. Check disk space on destination volume.
                      │           2. Verify MongoDB credentials / network egress.
                      │           3. Inspect stderr for mongodump exit codes.
                      │           4. Check MongoDB Atlas Cloud Console for snapshot health.
                      │           5. Re-run backup with --dry-run to isolate syntax/network.
                      │           6. Escalate to IT Infrastructure Lead if unresolved < 2 hrs.
                      │
                      └── NO (Restore Failure)
                                  │
                                  ▼
                     1. HALT: Do not retry without investigating.
                     2. Confirm target is NOT production database.
                     3. Run `npm run verify-backup` to detect archive corruption.
                     4. Check mongorestore error logs for BSON format mismatches.
                     5. If archive is corrupt, fall back to Atlas PITR automated snapshot.
                     6. Re-provision an isolated staging cluster and retry.
```

### Escalation Matrix:
- **Level 1 (On-Duty Operator):** Verify disk, network egress, and retry pre-flight dry-run.
- **Level 2 (Lead Developer / DevOps):** Verify Atlas oplog availability, inspect WiredTiger storage metrics.
- **Level 3 (Academic IT Director / Dean):** Declare DR event if live exam sessions are impacted; execute academic contingency protocol.
