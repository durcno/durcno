---
sidebar_position: 6
---

# squash

Squash a range of migrations into a single new migration without deleting the original history.

## What it touches

- **Database:** Does not connect to or change the database.
- **Filesystem:** Creates a new migration folder and adds metadata to each replaced folder. Original `up.ts` and `down.ts` files stay untouched.
- **With `--dry-run`:** Reads and validates files only; writes nothing.

## Why squash migrations

- Reduce clutter when many small migrations accumulate over time.
- Combine related schema changes into one clean migration for easier review and maintenance.
- Simplify migration history without losing the original folders or database records.

## Before you squash

:::caution
When upgrading an existing project, run `durcno generate`, then run `durcno migrate` on **every database** before you create or deploy a squash. This adds a column that squashes need to the migration tracking table. If the squash arrives first, `migrate` refuses to run, and you have to go back to the unsquashed migrations to apply that column.
:::

## Usage

```bash npm2yarn
npm exec durcno squash <start> <end> [--force] [--dry-run] [--config path/to/durcno.config.ts]
```

### Arguments

- `<start>` — the folder name of the first active migration in the range. Use `durcno status` to list them.
- `<end>` — the folder name of the last active migration in the range.

### Options

- `--config <path>` — Path to config file (defaults to `durcno.config.ts`).
- `--force` — Squash even if the range contains custom statements (`ddl.custom(...)`), which are [left out of the new migration](#what-is-not-preserved).
- `--dry-run` — Validate and show what would be created without writing files.

## What it does

- Combines the schema changes from the range into one new timestamped migration folder with `up.ts` and `down.ts`.
- Keeps every replaced folder on disk with its original `up.ts` and `down.ts`, marked as replaced by the new migration.
- Names the new folder just after the last squashed migration so it takes the right place in migration order.

## Example

Suppose you have three migrations:

```
migrations/
├── 2025-10-01T10-00-00.000Z/   # created users table
├── 2025-10-02T12-30-00.000Z/   # added bio column
└── 2025-10-03T09-15-00.000Z/   # added age column
```

Squash them into one:

```bash npm2yarn
npm exec durcno squash 2025-10-01T10-00-00.000Z 2025-10-03T09-15-00.000Z
```

Result:

```
migrations/
├── 2025-10-01T10-00-00.000Z/   # kept on disk; marked as replaced
├── 2025-10-02T12-30-00.000Z/   # kept on disk; marked as replaced
├── 2025-10-03T09-15-00.000Z/   # kept on disk; marked as replaced
└── 2025-10-03T09-15-01.000Z/   # new squashed migration
    ├── up.ts                   # creates users with bio and age
    ├── down.ts
    └── meta.json               # managed by Durcno
```

## What is not preserved

The new migration is regenerated from the resulting schema, not copied from the original files:

- **Custom statements** (`ddl.custom(...)`) are left out. Squash stops when it finds one unless you pass `--force`. Fresh databases run only the squashed migration, so add any custom SQL they need to its `up.ts` and `down.ts` before committing.
- **Concurrent indexes** become regular `CREATE INDEX` statements.
- **Migration options** such as `transaction: false` reset to the connector's defaults.

## After squashing

`generate` and `migrate` ignore replaced folders. On the next `durcno migrate`, fresh databases run the squashed migration, and databases that already applied the range adopt it without running its SQL. See [how `migrate` handles squashed migrations](./migrate#squashed-migrations) for partially applied and purged ranges.

You can squash a squash. `durcno down` rolls back the active squash as a whole and refuses migrations inside it.

The original folders remain as history, and let partially migrated databases finish. Once every environment has adopted the squash, remove them with [`durcno purge`](./purge).

## Working with VCS and CI

- **Do not edit applied migrations or squash files after they are committed.** `durcno generate --check` compares active migrations with `schema.ts`; schema mismatches fail the check, and `status`/`migrate` warn about them. Schema-neutral custom SQL edits still need normal review.
- **Do not hand-merge Durcno metadata conflicts.** Keep one squash, restore the other branch's migration folders to their original state, and regenerate the squash once.
- **Do not create overlapping squashes on separate branches.** Overlapping squashes are rejected instead of applying duplicate changes.
- **Do not add a migration inside an already squashed range.** Regenerate the squash so the new migration is included, or clearly after the range.
- **Upgrade all runners and containers before deploying squash commits.** Older Durcno versions do not understand squash metadata and would replay both originals and the squash. The same applies when rolling back an application image.
- Run `durcno generate --check` in CI on every pull request and before deployment.
- Run `durcno migrate` from a single deploy step or rely on its database lock to serialize concurrent migration jobs.

Next: verify the result with `durcno status`.
