---
bump: patch
---

# feat(columns): add `.stored()` and `.virtual()` for generated columns

**Breaking:** `.as()` with an expression must now be followed by `.stored()` or `.virtual()` (PostgreSQL 18 or later). The expression no longer contains the outer parentheses or the keyword:

```ts
// Before
fullName: text({}).generatedAlways().as(sql`(first_name || ' ' || last_name) STORED`),

// After
fullName: text({}).generatedAlways().as(sql`first_name || ' ' || last_name`).stored(),
```

This does not create a migration when the expression and storage stay the same. Identity columns are not affected.
