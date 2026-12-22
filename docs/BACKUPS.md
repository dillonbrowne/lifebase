# Storage, backups and recovery

Choose where attachments live, schedule backups and restore safely. A PostgreSQL dump alone omits attachments stored outside the database.

## Attachment storage

`LIFEBASE_STORAGE=local` stores new uploads by SHA-256 in `.lifebase/files` (the Compose `attachments` volume). For native runs set `LIFEBASE_FILES_DIR` to change the path. `postgres` stores bytes in the database. `s3` uses `LIFEBASE_S3_BUCKET`, `AWS_REGION` and AWS credentials, optionally `LIFEBASE_S3_ENDPOINT` for path-style compatible servers. Objects use the `lifebase/` prefix. Keep previous volumes and credentials available after switching. Uploads share one physical blob per checksum and backend while each attachment ID has independent permissions. The daily collector rechecks all workspaces before removing registered blobs older than seven days with no attachment references. Keep a dedicated file root and S3 prefix per installation. Embeddings are reused by content hash and compatible provider/model settings within a workspace.

## Back up and restore in Studio

The original instance owner can use **Settings → Backups** to test storage, schedule and create snapshots, verify them by restoring a temporary database, or **Restore copy**. This takes a pre-restore recovery point and builds a separate database. **Activate restored copy** drains the application and restarts on that database. Sign in again and use **Roll back** to return to the previous database. Each database retains its own later edits. Use a single application replica for switching. The active database selection is persisted under `.lifebase/secrets` per database host and original database name. Keep this volume and the Compose environment separately. The backup CLI follows the same selection.

Keep the staged and previous databases available until they are replaced. Attachment cleanup checks both before removing shared files or S3 objects. If either database cannot be checked, cleanup leaves the files in place. Keep a verified snapshot for longer-term recovery.

## Encrypted S3 copies

For encrypted S3 copies, select **Local + encrypted S3** and enter a dedicated bucket/prefix, endpoint (blank for AWS), region, access credentials and a separate 64-hex-character recovery key (`openssl rand -hex 32`). Keep the key independently; changing it does not re-encrypt older snapshots. Each object is authenticated with AES-256-GCM and the manifest is published last. Local snapshots are unencrypted. Storage tests require list, write, read and delete access. In Compose, `LIFEBASE_BACKUP_PROVIDER`, `LIFEBASE_BACKUP_S3_BUCKET` or `LIFEBASE_BACKUP_CRON` select server-managed configuration. See `.env.example` for credentials, encryption and newest/daily/weekly/monthly retention. These settings are independent of attachment storage.

## Scheduled and command-line backups

For operational backups, set `LIFEBASE_BACKUP_CRON="0 3 * * *"` and `TZ` to run at 03:00 daily; omit the schedule for manual backups only. `LIFEBASE_BACKUP_KEEP` retains the newest successful backups (default 7, including manual ones). Each folder contains a PostgreSQL custom dump, one verified copy of each external blob in that snapshot and a checksum manifest. A database dump alone omits external bytes. Keep a separate copy of `.env` and move completed backups off the deployment host.

```sh
docker compose exec -T lifebase node --import tsx apps/api/backup.ts create
# Set B to the printed folder name.
B=lifebase-YYYY-MM-DDTHH-MM-SS-mmmZ
docker compose exec -T lifebase node --import tsx apps/api/backup.ts verify "$B"
umask 077
dest="$HOME/lifebase-backups"
mkdir -p "$dest"
chmod 700 "$dest"
docker compose cp "lifebase:/app/.lifebase/backups/$B" "$dest/"
```

Choose a destination outside any source checkout. The entire directory is sensitive: even without `workspace.dump`, files named by their checksums can contain unencrypted attachments. Keep an encrypted off-host copy, and store `.env`, the secrets volume and any S3 recovery key separately in protected storage.

## Verify and recover

`verify` checks the manifest, restores to a temporary database, checks record, revision and file counts and file checksums, then drops the temporary database. Backup, verification and recovery take an exclusive maintenance lock for the source database, so retention cannot remove a folder during a drill. Normal record edits can continue. To recover, place the trusted folder in `/app/.lifebase/backups` on the destination, then run:

```sh
docker compose exec -T lifebase node --import tsx apps/api/backup.ts restore "$B" lifebase_recovered
# Set LIFEBASE_DATABASE=lifebase_recovered in .env, then:
docker compose up -d --wait
```

Use `verify-s3` or `restore-s3` for a remote snapshot. Restores create a **new** database, retain history and vectors, and materialize external files in the local attachment volume. They clear sessions, pending deliveries, invitations, share links, device and OAuth grants, and passwordless recovery codes. API keys are suspended and scheduled agents disabled. Reissue links, codes and connections after checking the restored instance. Native backup commands require matching `pg_dump` and `pg_restore`, a database role with `CREATEDB` for restore drills and recovery, and an optional `LIFEBASE_BACKUPS_DIR`. The image includes PostgreSQL 17 tools.
