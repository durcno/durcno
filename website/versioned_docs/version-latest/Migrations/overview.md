---
sidebar_position: 0
---

# Overview

Durcno's migration system helps you track, generate, apply and rollback schema changes to your PostgreSQL database.

## Commands

- `durcno generate` — create a new migration for schema changes. [See more](./generate)
- `durcno migrate` — apply pending migrations to database. [See more](./migrate)
- `durcno push` — generate and apply a migration in one step. [See more](./push)
- `durcno down <migration>` — rollback a specific migration. [See more](./down)
- `durcno squash <start> <end>` — squash a range of migrations into one. [See more](./squash)
- `durcno purge` — delete migration folders already replaced by active squashes. [See more](./purge)
- `durcno status` — view the status of migrations. [See more](./status)

## Command side effects

| Command                | Connects to database | Changes filesystem                               | Changes database                       |
| ---------------------- | -------------------- | ------------------------------------------------ | -------------------------------------- |
| `generate`             | No                   | Creates a migration folder                       | No                                     |
| `generate --check`     | No                   | No                                               | No                                     |
| `migrate`              | Yes                  | No                                               | Applies pending migrations and history |
| `push`                 | Yes                  | Creates a migration folder when schema changed   | Applies pending migrations and history |
| `down <migration>`     | Yes                  | No                                               | Runs rollback SQL and updates history  |
| `squash <start> <end>` | No                   | Creates a squash migration and marks old folders | No                                     |
| `purge [squash]`       | No                   | Deletes replaced migration folders               | No                                     |
| `status`               | Yes                  | No                                               | No                                     |

## How Migrations Work

Durcno generates migrations by comparing your current schema definition with the DDL statements from previous migrations. Each migration contains `up.ts` and `down.ts` files that export DDL statement objects.

This approach keeps your migration history clean and makes it easy to understand what changed in each migration.

### Migration lifecycle

1. Edit your schema and run `durcno generate` to create a migration.
2. Run `durcno migrate` to apply pending migrations and record them in the database.
3. Optionally run `durcno squash` to combine older migrations into one without deleting original folders.
4. After every environment has migrated, optionally run `durcno purge` to remove the replaced folders.

### ISO Timestamp Naming

Durcno uses a modified ISO timestamp format (e.g., `2025-12-20T14-30-52.123Z`) for migration folder names.

:::note
Standard ISO format uses `:` (e.g., `2025-12-20T14:30:52.123Z`), but Durcno replaces `:` with `-` to ensure compatibility with Windows file systems where `:` is not allowed in folder names.
:::

This naming convention offers significant advantages when working with git branches or remote teams:

- **No merge conflicts**: Unlike sequential numbering, timestamp-based names are unique per creation time, so migrations created on different branches won't clash
- **Easy to merge**: Team members can create migrations independently without coordinating migration numbers
- **Clear chronology**: The ISO format naturally sorts migrations by creation time, making history easy to follow
- **Self-contained migrations**: Each migration's DDL statements stand on their own, making it straightforward to merge branches with different migration histories

## Notes

- Migrations are stored in the `out` directory configured by `durcno.config.ts` (default: `migrations`).
- Each migration folder contains:
  - `up.ts` — exports DDL statement objects to apply the migration
  - `down.ts` — exports DDL statement objects to rollback the migration
  - optional `meta.json` — managed by Durcno for squashed migrations; do not edit by hand

Next: read the detailed guide for each CLI command.
