---
sidebar_position: 2
---

# migrate

Apply pending migrations to your configured database.

## What it touches

- **Database:** Connects to the database, executes pending migration SQL, updates migration history, and takes a database lock for the run.
- **Filesystem:** Reads the config, schema, and migration files. Does not change any files or folders.

## Usage

```bash npm2yarn
npm exec durcno migrate [--config path/to/durcno.config.ts]
```

## What it does

- Applies pending migrations in order. Each migration and its history record are committed together, unless the migration sets `transaction: false`.
- If a migration fails, tries to roll back the migrations already applied in the same run using their `down.ts`.
- Takes a database lock so concurrent `migrate` runs wait instead of racing, and prints a message while waiting.
- Ignores folders that were squashed into another migration, unless an older database still needs them to finish a partially applied range.
- Warns when the database has applied migrations that no longer match the migration directory, or when active migrations do not match the current schema file.
- Stops before making changes when pending migrations need files that were purged, when an unknown migration state exists alongside pending work, or when the tracking table needs an upgrade before squashed migrations can be adopted.

## Squashed migrations

For each active squashed migration, Durcno checks what the database already has:

- **Not applied** — runs the squashed migration once. Replaced folders are ignored.
- **Already applied** — _adopts_ the squash: records it as applied without running its SQL.
- **Partially applied** — applies the remaining original migrations from their preserved folders, then adopts the squash.
- **Needs purged files** — stops before changing anything and lists every missing migration folder to restore from version control.

You do not need to choose a mode: `migrate` decides from the database's current migration history.

Adoption still works after [`durcno purge`](./purge) removes the old folders, with one exception: if a squash was itself squashed and then purged, a database that never adopted the inner squash cannot adopt the outer one. Restore the purged folders and run `migrate` again.

## Before you run

- Make sure the generated `up.ts` files (which export arrays of DDL statement objects) are reviewed and safe for your target environment.
- Back up your database if applying to production.
- After upgrading Durcno on an existing project, update the tracking table in every database [before using squashes](./squash#before-you-squash).

## Example

```bash npm2yarn
npm exec durcno migrate
```

## Troubleshooting

- If a migration fails, its own changes are rolled back, and `migrate` tries to revert the earlier migrations from that run. Fix the SQL and re-run. Any error printed while reverting means some of those migrations may still be applied; check with `durcno status`.
- If a migration with `transaction: false` fails, statements that already ran stay in place. Undo them manually before re-running.
- If a migration was applied outside Durcno or manually altered, `status` can help diagnose mismatches.
- If an adopted squash is logged, no SQL was run for it; the database already had the equivalent migrations applied.
- If a squashed range is reported as needing purged migrations, restore the listed folders from version control, run `migrate`, and purge again afterward.

Next: check migration status with `durcno status` or roll back with `durcno down`.
