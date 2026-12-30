---
bump: patch
---

# feat(migrations): keep checks and indexes when renaming a column

PostgreSQL updates check constraints and indexes when a column is renamed. `durcno generate` no longer drops and re-creates them, which re-checked every row and rebuilt the indexes. They are re-created only when their definition also changed.

Checks and indexes named after their table or column are now renamed with it. Indexes use the new `ddl.renameIndex()`:

```ts
ddl.renameIndex("public", "users_email_index", "users_mail_index");
```

Giving a check or an index a new name in `schema.ts` now also renames it, instead of dropping it and adding it again.

This also fixes `durcno squash` writing a migration that fails when a column used by a generated column was renamed in the squashed range.
