---
sidebar_position: 4
---

# down

Roll back a specific migration.

## What it touches

- **Database:** Connects to the database, executes rollback SQL for the target migration and newer applied migrations, updates migration history, and takes the migration lock.
- **Filesystem:** Reads migration files only. Does not change files or folders.

## Usage

```bash npm2yarn
npm exec durcno down <migration-name> [--config path/to/durcno.config.ts]
```

## Arguments

- `<migration-name>` — the folder name of the migration to roll back. Use `durcno status` to find it.

## What it does

- Checks migration metadata and database history before rolling back.
- Executes the rollback statements exported by each migration's `down.ts`, starting from the newest applied migration through the target migration.
- Removes each rolled-back migration from the database history, in the same transaction as its SQL unless the migration sets `transaction: false`.
- Waits on the same database lock used by `migrate`, so rollbacks and deployments do not overlap. Prints a message while waiting.

## Important notes

- **Squash boundaries:** Once a database has applied or [adopted](./migrate#squashed-migrations) a squash, the migrations it replaced cannot be rolled back individually, even if their folders still exist or are restored. Roll back the active squashed migration instead; its `down.ts` reverses the whole range.
- Only roll back migrations when you understand the consequences for data. Rolling back schema changes that drop columns or tables can permanently remove data.
- For production, prefer writing compensating migrations instead of rolling back if data loss is possible.

## Example

```bash npm2yarn
# Roll back 2025-10-01T10-00-00.000Z and every newer applied migration
npm exec durcno down 2025-10-01T10-00-00.000Z
```

## If `down.ts` is missing or incomplete

- You may need to write a manual rollback DDL or a new migration that safely reverses the previous change.

Next: verify the result with `durcno status`.
