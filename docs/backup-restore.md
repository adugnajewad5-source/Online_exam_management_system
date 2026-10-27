# Backup and Restore Procedure

## Backup Configuration

- **Provider:** MongoDB Atlas continuous backup
- **Point-in-time recovery (PITR):** 7-day window minimum
- **Daily snapshots:** retained 30 days
- **Weekly snapshots:** retained 12 months
- **Backup storage:** Separate Atlas project / storage bucket with restricted credentials.
  The application runtime credentials do NOT have access to the backup bucket.

## Triggering a Restore

1. Log in to the MongoDB Atlas console with backup-admin credentials.
2. Navigate to **Clusters → Backup → Restore**.
3. Select the snapshot or PITR timestamp to restore from.
4. Choose **Restore to a new cluster** (never overwrite production directly).
5. Confirm the restore. Atlas will provision the restored cluster.

## Estimated Recovery Time Objective (RTO)

- Snapshot restore to a new cluster: ~15–30 minutes depending on database size.
- PITR restore: ~20–45 minutes.

## Post-Restore Integrity Verification

Run the following checks against the restored cluster before promoting it to production:

1. **Document count verification**
   Compare collection counts in the restored cluster against the last recorded pre-restore baseline:
   ```
   db.users.countDocuments()
   db.exams.countDocuments()
   db.submissions.countDocuments()
   db.audit_logs.countDocuments()
   ```

2. **Index verification**
   Confirm all required indexes exist:
   ```
   db.users.getIndexes()
   db.submissions.getIndexes()
   ```

3. **Spot-check data integrity**
   Verify a sample of user accounts, active exams, and recent submissions are intact.

4. **Application smoke test**
   Point a staging instance of the backend at the restored cluster and run:
   - Health check: `GET /api/health` → `{ status: "ok", database: "connected" }`
   - Login with a known test account.
   - Verify exam list and at least one submission are retrievable.

## Quarterly Restoration Test

- Frequency: once per calendar quarter.
- Environment: isolated (never production).
- Tester: infrastructure owner or delegate.
- Document results in: `docs/restore-test-log.md` (create after first test).
- Pass criterion: document counts match baseline ± 0%; smoke tests pass.
