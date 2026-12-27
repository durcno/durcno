---
bump: patch
---

# impr(cli): use `col()` for foreign keys in generated migrations

`durcno generate` and `durcno squash` now write foreign key targets with the new `col()` builder from `durcno/migration` instead of an object literal:

```ts
// Before
references: {"schema":"public","table":"users","column":"id","onDelete":"CASCADE"}

// After
references: col("public", "users", "id").onDelete("CASCADE")
```

`.addForeignKey()` accepts `col()` as well. Existing migrations that use the object form keep working and need no changes.
