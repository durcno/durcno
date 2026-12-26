---
sidebar_position: 7
---

# purge

Delete migration folders that have already been squashed into an active migration.

## What it touches

- **Database:** Does not connect to or change the database.
- **Filesystem:** Deletes replaced migration folders. Active squash migrations stay.
- **With `--dry-run`:** Lists folders that would be removed without deleting anything.

## Usage

```bash npm2yarn
npm exec durcno purge [squash] [--dry-run] [--config path/to/durcno.config.ts]
```

### Arguments

- `[squash]` — Optional active squash migration to clean up. Omit it to purge every folder replaced by any active squash.

### Options

- `--config <path>` — Path to config file (defaults to `durcno.config.ts`).
- `--dry-run` — Validate and show which migration folders would be removed without deleting anything.

## What it does

- Checks that migration metadata and squash history are consistent before deleting anything.
- Selects replaced folders that are no longer active, including leftover folders from an interrupted purge.
- Deletes the selected migration folders. Active squash folders remain.
- Leaves database tracking records unchanged; old records still point to their squash.

## What stays behind

- Active squash migrations and their `up.ts`/`down.ts` files.
- Database migration history and tracking records.
- Each squash's list of the migrations it replaced, used to order it and to recognize databases that already applied them.

## Safety notes

- **Purge only after every environment has [adopted](./migrate#squashed-migrations) the squash.** This matters most for nested squashes, where a database that skipped the inner squash can no longer migrate. Older application revisions or older Durcno CLI versions may still need the deleted migration files; restore them from version control if needed.
- A database still partially on the old chain is not modified by `purge`; its next `migrate` stops before writing if a required replacement folder is missing or if unknown applied migrations remain alongside pending work. Restore purged folders from version control if needed.
- Fully adopted databases and fresh databases continue migrating normally after `purge`.
- `durcno down` cannot roll back a purged migration individually. Roll back the active squash instead.
- Interrupted purges can be retried safely: run `purge` again to remove leftovers.
- Prefer running `durcno purge --dry-run` before deploying a purge commit.

## Example

```bash npm2yarn
# Preview everything that would be removed
npm exec durcno purge --dry-run

# Purge the folders replaced by one squash
npm exec durcno purge 2026-01-15T10-30-00.000Z

# Purge all replaced folders for all active squashes
npm exec durcno purge
```

Next: verify the result with `durcno generate --check` and `durcno status`.
