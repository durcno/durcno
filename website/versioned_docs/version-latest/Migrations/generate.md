---
sidebar_position: 1
---

# generate

Generate a new migration that represents the difference between your current schema and the last recorded state. Each migration includes a forward (`up.ts`) and a rollback (`down.ts`) file, so changes can be applied and reverted reliably.

## What it touches

- **Database:** Does not connect to or change the database.
- **Filesystem:** Reads your schema and migration files; writes a new migration folder when changes are detected.
- **With `--check`:** Reads files and exits with a result without writing anything.

## Usage

```bash npm2yarn
npm exec durcno generate [--check] [--config path/to/durcno.config.ts]
```

### Options

- `--config <path>` — Path to config file (defaults to `durcno.config.ts`).
- `-y, --yes` — Treat unconfirmed potential renames as drop + create instead of prompting.
- `--rename-table <old=new>` — Declare a table rename; repeat for multiple tables. The schema defaults to `public`.
- `--rename-column <table.old=new>` — Declare a column rename; repeat for multiple columns. The schema defaults to `public`.
- `--check` — Compare active migrations with the current schema and exit `0` when consistent or `1` when a migration is needed. Does not create files or connect to the database.

## What it does

- Compares your schema definition with the changes recorded by active migrations.
- Skips folders already squashed into another migration.
- Creates a new timestamped migration folder containing `up.ts` and `down.ts` when the schema differs.
- Never modifies existing migrations.

## Renames and non-interactive runs

When a table or column is dropped while another is added in the same schema, Durcno cannot tell a rename from a delete + create. In an interactive terminal it asks you to confirm each pair.

When stdin is not a TTY (CI, scripts, AI agents), `generate` never prompts. It exits with code `1` and prints the matching `--rename-table` / `--rename-column` flags. Pass those flags to record a rename, or pass `--yes` to treat the unresolved changes as drop + create.

```bash npm2yarn
# Rename public.users to public.members and its username column to handle
npm exec durcno generate --rename-table public.users=public.members --rename-column public.members.username=handle

# Accept drop + create for anything left unconfirmed
npm exec durcno generate --yes
```

Rename flags also work in an interactive terminal; only the remaining ambiguous pairs are prompted.

A rename also [renames the default-named constraints](../Schema/constraints#constraint-naming) and indexes of the table or column. Checks and indexes that use a renamed column are kept, not re-created.

## What it produces

After running the command you should see a new folder in your configured `out` directory (commonly `migrations/`) that contains:

- `up.ts` — exports DDL statements to apply the migration
- `down.ts` — exports DDL statements to roll back the migration

If there are no schema changes, no folder is created.

## Example

1. Update your schema in `db/schema.ts` (add or change tables/columns).
2. Run:

```bash npm2yarn
npm exec durcno generate
```

3. Review the generated `up.ts` and `down.ts` in the new migration folder. Edit the generated DDL statements if you need to tweak or add data migrations.

## Changes to SQL expressions

Formatting-only edits to SQL expressions, such as whitespace, letter case of keywords or redundant parentheses, do not create a migration. Any other edit does, even when the new expression means the same.

## Changes to generated columns

Changing the expression or type of a generated column drops the column and adds it again, along with the constraints and indexes that use it. PostgreSQL then computes its values for every row.

- **Plain to generated:** the column is also dropped and added again. Its current values are lost, so `generate` prints a warning.
- **Generated to plain:** a stored column keeps its values. A virtual column has none to keep, so it is dropped and added again, with a warning.

## Checking migrations in CI

```bash npm2yarn
npm exec durcno generate --check
```

Use `--check` in CI to fail when the schema file and active migrations diverge. It works without a database connection and writes no files.

## Tips

- Review `up.ts` and `down.ts` carefully before applying to production.
- If a generated migration contains undesired changes, adjust the DDL statements or fix your schema and re-run `generate`.

Next: apply the migration with `durcno migrate`.
