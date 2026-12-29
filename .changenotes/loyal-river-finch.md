---
bump: patch
---

# fix(migrations): keep foreign keys when renaming the table or column they reference

Renaming a table or column in `durcno generate` no longer drops and re-adds the foreign keys that point to it. PostgreSQL updates them on its own, so the migration now contains only the rename:

```ts
// Before, when renaming `users` to `accounts`
ddl.renameTable("public", "users", "accounts"),
ddl.alterTable("public", "posts")
  .dropForeignKey("posts_user_id_fkey", "user_id")
  .addForeignKey("posts_user_id_fkey", "user_id", col("public", "accounts", "id")),

// After
ddl.renameTable("public", "users", "accounts"),
```

Re-adding a foreign key checks every row and blocks writes to both tables, which can take long on a large table.

A foreign key that also changes, such as its `onDelete` action, is still re-created. Existing migrations keep working and need no changes.
