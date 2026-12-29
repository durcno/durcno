---
bump: patch
---

# feat(migrations): rename constraints with their table or column

PostgreSQL keeps a constraint's name when its table or column is renamed, so names drifted away from the schema. `durcno generate` now also renames the column-level `unique` and foreign key constraints, with the new `.renameConstraint()`:

```ts
ddl
  .alterTable("public", "users")
  .renameColumn("email", "mail")
  .renameConstraint("users_email_key", "users_mail_key");
```

`down.ts` restores the old names. Names left behind by earlier renames are corrected the next time their table or column is renamed. Custom names are kept, unless they end in `_key` or `_fkey` like a default name.

Giving a table-level unique constraint a new name in `schema.ts` now also renames it, instead of dropping it and adding it again.

**Upgrading:** update code that uses constraint names, such as `ON CONFLICT ON CONSTRAINT` or checks on the name in a database error, together with the rename.
