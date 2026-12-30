---
bump: patch
---

# feat(migrations): detect changes to generated columns

`durcno generate` ignored a changed generated column expression. It now drops the column and adds it again, along with the constraints, indexes and foreign keys that use it. The next `generate` can therefore create a migration for a change that was missed before.

- A plain column that becomes a generated one is also dropped and added again. Its current values are lost, so `generate` prints a warning.
- A stored generated column that becomes a plain one keeps its values, using the new `dropExpression()`:

```ts
ddl.alterTable("public", "orders").dropExpression("total");
```

This also fixes migrations that failed when a column used by a generated column was dropped along with it, or changed its type.
