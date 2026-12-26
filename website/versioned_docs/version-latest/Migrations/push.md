---
sidebar_position: 3
---

# push

Generate and migrate in a single step.

`push` is a convenience command that combines [`generate`](./generate) and [`migrate`](./migrate) into one call. It diffs your schema, creates a new migration, and immediately applies it to the database.

## What it touches

- **Database:** Connects to the database, applies pending migrations, and updates migration history. Does not connect when the schema is unchanged.
- **Filesystem:** Creates a new migration folder when the schema changed. Does not modify existing migration files.

## Usage

```bash npm2yarn
npm exec durcno push [--config path/to/durcno.config.ts]
```

### Options

- `--config <path>` — Path to config file (defaults to `durcno.config.ts`).
- `-y, --yes` — Treat unconfirmed potential renames as drop + create instead of prompting.
- `--rename-table <old=new>` — Declare a table rename; repeat for multiple tables. The schema defaults to `public`.
- `--rename-column <table.old=new>` — Declare a column rename; repeat for multiple columns. The schema defaults to `public`.

`push` forwards these options to `generate`. See [generate](./generate) for how renames are resolved in non-interactive environments.

## What it does

1. Runs `generate` to compare your current schema with active migrations and create a migration folder when needed.
2. If a migration was created, runs `migrate` to apply it along with any other pending migrations.

If the schema has not changed, `push` stops after the first step. Run [`durcno migrate`](./migrate) to apply migrations that already exist but are still pending.

## Example

```bash npm2yarn
npm exec durcno push
```

When there are schema changes:

```
[CREATED] 2026-02-26T10-15-30.456Z at migrations/
[APPLIED] Migration 2026-02-26T10-15-30.456Z.
```

When the schema has not changed:

```
No changes detected. Skipping migration creation.
```

## Tips

- Use `push` during **local development** for a fast generate-and-apply workflow.
- For **production**, prefer running `generate` and `migrate` separately so you can review the generated `up.ts` and `down.ts` before applying.

Next: roll back a migration with `durcno down`.
