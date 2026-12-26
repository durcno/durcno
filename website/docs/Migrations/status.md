---
sidebar_position: 5
---

# status

List migrations and show which ones have been applied.

## What it touches

- **Database:** Connects to read migration history. Does not change the database.
- **Filesystem:** Reads config, schema, and migration files. Does not change files or folders.

## Usage

```bash npm2yarn
npm exec durcno status [--all] [--config path/to/durcno.config.ts]
```

### Options

- `--config <path>` — Path to config file (defaults to `durcno.config.ts`).
- `-a, --all` — Also list migrations that were squashed or purged.

## What it shows

- One line per active migration, in the order `migrate` applies them: its status, its folder name, and when it was applied.
- A summary that counts each status and tells you when to run `durcno migrate`.
- `[WARN]` lines at the end, for any of these problems:
  - Active migrations do not match the current schema file. Run `durcno generate` to capture the difference.
  - The database has applied migrations with no matching folder, such as after a branch switch or accidental deletion.
  - The database still needs migrations whose folders were purged.

## Status types

| Status        | Meaning                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `✔ applied`   | Recorded as applied in migration history.                                                                                                               |
| `○ pending`   | Not applied yet; `migrate` will run it.                                                                                                                 |
| `◆ adoptable` | A squash whose original migrations are all applied; `migrate` [adopts](./migrate#squashed-migrations) it without running its SQL.                       |
| `◐ partial`   | A squash with only some originals applied; `migrate` runs the remaining originals, then adopts the squash.                                              |
| `✖ blocked`   | A partially applied squash that still needs an original whose folder was [purged](./purge); `migrate` stops with an error until the folder is restored. |

With `--all`, the migrations each squash replaced are listed under it:

| Label      | Meaning                                                 |
| ---------- | ------------------------------------------------------- |
| `squashed` | Replaced by the squash above it; the folder is kept.    |
| `purged`   | Replaced by the squash above it; the folder is deleted. |

## When to use

- After generating, squashing, or applying migrations to confirm the current state.
- Before rolling back to locate the migration identifier you want to target.

## Example

```bash npm2yarn
npm exec durcno status --all
```

```
✔ applied    2025-10-01T10-00-00.000Z  2025-10-01 16:00:12
◐ partial    2025-10-03T09-15-01.000Z  1 of 2 originals applied
  ├ squashed 2025-10-02T12-30-00.000Z  applied
  └ squashed 2025-10-03T09-15-00.000Z  not applied
○ pending    2025-10-05T08-00-00.000Z

1 applied, 1 partial, 1 pending. Run durcno migrate to update this database.
```

## Troubleshooting

- If a migration appears applied but you don't find a corresponding record, verify your `durcno.config.ts` database settings and check for multiple environments or databases.
- If a squash is `adoptable` or `partial`, run `durcno migrate`.
- If a squash is `blocked`, restore the folders named in the warning from version control, run `durcno migrate`, and purge again afterward.

Next: apply or roll back migrations using `durcno migrate` or `durcno down`.
