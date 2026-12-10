# Restore the database

**Drill done:** 2026-12-06, locally. The exact commands below (dump → encrypt → decrypt → `pg_restore` into a fresh database) restored the dev database in 2 s. Row counts matched the source for users, requests, bookings, audit logs and migrations, and PostGIS 3.5 came back with the dump. Repeat the drill on staging once it exists, and record the date here.

## Option A: provider restore (fastest, recent incidents)

- **Neon:** Console → Branches → *Restore* to a point in time within the plan's history window. Restore into a **new branch** first, check it, then point `DATABASE_URL` at it, or promote it.
- **Cloud SQL:** Backups → *Restore*, or point-in-time recovery into a **new instance**. Then update the `DATABASE_URL` secret.

## Option B: nightly dump from R2

```zsh
# 1. Download the dump you want (R2 dashboard → roadside-backups → db/YYYY/MM/DD/…), then decrypt it:
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in roadside-<stamp>.dump.enc -out roadside.dump -pass env:BACKUP_PASSPHRASE
# 2. Create an EMPTY target database with PostGIS (Neon: new branch/database; run CREATE EXTENSION postgis;)
# 3. Restore (client must be Postgres 17):
docker run --rm -i -v "$PWD:/b" postgres:17-alpine pg_restore --no-owner --no-privileges -d "$TARGET_URL" /b/roadside.dump
# 4. Bring the schema up to date (a no-op if the dump is current):
DATABASE_URL="$TARGET_URL" pnpm db:migrate
```

## After any restore

1. Point the `<env>-database-url` secret at the restored database, then deploy a new revision (re-run the last Deploy or Promote job).
2. `curl https://api.DOMAIN/readyz` should report `database: up`.
3. Any work after the backup time is lost. Check the audit log and bookings for the gap, and call affected customers and mechanics.
4. Write up the incident: when, why, how much data was lost, and how long the restore took.

Never restore over the live database. Always restore into a new one and switch.
