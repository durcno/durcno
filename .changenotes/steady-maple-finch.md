---
bump: patch
---

# fix(migrations): use real constraint names

PostgreSQL keeps a constraint's name when its table or column is renamed, but `durcno generate` built the name from the current table and column. Dropping `unique`, or dropping or changing a foreign key, after a rename produced a migration that failed with `constraint "users_mail_key" of relation "users" does not exist`.

Migrations now use the name the constraint has in the database, also in `down.ts` and after `durcno squash`. This includes projects that have already run a rename. Also fixed:

- Names that PostgreSQL shortens to 63 bytes, or numbers because the default is taken.
- Names that need quotes, such as `order-items_sku_key`.
- Dropping `unique` from a column with `_key` inside its name, such as `api_key_id`. The next `durcno generate` wrote a second drop that failed.

The DDL API is unchanged. Generated migrations name a column's `unique` or foreign key constraint only when it does not have its default name.

**Breaking:** in the `Snapshot` types from `durcno/migration`, `SnapshotColumn` no longer has `unique` and `references`. Column-level constraints are now in `uniqueConstraints` and the new `foreignKeys` of `SnapshotTable`, keyed by name.

**Upgrading:** existing migration files are not rewritten and keep working. If a migration that failed this way has not been applied, delete it and run `durcno generate` again.
