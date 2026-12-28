---
bump: patch
---

# fix(migrations): drop constraints before columns in generated migrations

Dropping a column together with a table-level check, unique or primary key constraint that uses it produced a migration that failed with `constraint "..." of relation "..." does not exist`. PostgreSQL drops such constraints with the column, and the migration then tried to drop them again.

`durcno generate` now drops constraints first, in both `up.ts` and `down.ts`.

**Upgrading:** existing migration files are not rewritten. If a migration that failed this way has not been applied, delete it and run `durcno generate` again.
